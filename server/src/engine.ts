import type { Fare, Itinerary, ItineraryType, Leg, LiveLeg, SearchParams, Stopover, Ticket } from '../../shared/types';
import { buyLinks } from './links';

export interface FareQuery {
  origin: string;
  destination: string;
  /** YYYY-MM */
  departMonth: string;
  /** YYYY-MM; quando presente, pede tarifas de ida e volta */
  returnMonth?: string;
}
export type FareSource = (q: FareQuery) => Promise<Fare[]>;

/** Consulta ao vivo de um trecho em uma data, usada para preencher o que a fonte principal não tem. */
export interface LiveResolver {
  /** máximo de consultas distintas por busca */
  max: number;
  lookup: (q: { origin: string; destination: string; date: string; returnDate?: string }) => Promise<LiveLeg[]>;
}

const H = 3_600_000;
/** Janela máxima entre o voo de posicionamento (ex.: MGF→SAO) e o voo principal */
const GATEWAY_MAX_HOURS = 30;
const PER_ROUTE = 3;
const MAX_RESULTS = 200;

const t = (iso: string) => new Date(iso).getTime();
const day = (iso: string) => iso.slice(0, 10);
const offsetOf = (iso: string) => /([+-]\d{2}:\d{2}|Z)$/.exec(iso)?.[1] ?? 'Z';
const offsetMs = (off: string) =>
  off === 'Z' ? 0 : (off[0] === '-' ? -1 : 1) * (Number(off.slice(1, 3)) * 60 + Number(off.slice(4, 6))) * 60_000;

/** Trecho sem preço: só rota e data sugerida. */
function placeholder(origin: string, destination: string, originAirport: string, destinationAirport: string, date: string, offset: string, currency: string): Fare {
  const departAt = `${date}T00:00:00${offset === 'Z' ? '+00:00' : offset}`;
  return {
    provider: 'none', origin, destination, originAirport, destinationAirport, departAt,
    arriveAt: new Date(departAt).toISOString(), durationMin: 0, transfers: 0, airline: '', price: 0, currency, unpriced: true,
  };
}

/**
 * Converte um voo ao vivo (horários locais sem fuso) em tarifa. `offset` é o fuso da cidade X
 * (a ponta que conecta com o voo principal): exato na chegada do posicionamento de ida e na partida do de volta.
 */
function liveToFare(l: LiveLeg, origin: string, destination: string, offset: string, anchor: 'arrival' | 'departure', currency: string): Fare {
  const off = offset === 'Z' ? '+00:00' : offset;
  const departAt = `${l.departLocal}${off}`;
  return {
    provider: 'google', origin, destination, originAirport: l.originAirport, destinationAirport: l.destinationAirport, departAt,
    arriveAt: anchor === 'arrival' ? new Date(`${l.arriveLocal}${off}`).toISOString() : new Date(t(departAt) + l.durationMin * 60_000).toISOString(),
    durationMin: l.durationMin, transfers: l.transfers, airline: l.airline, flightNumber: l.flightNumber, price: l.price, currency,
    segments: l.segments,
  };
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  for (let i = 0; i < 24; i++) {
    const cur = `${y}-${String(m).padStart(2, '0')}`;
    if (cur > end) break;
    out.push(cur);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

function cheapest(fares: Fare[], ok: (f: Fare) => boolean): Fare | null {
  let best: Fare | null = null;
  for (const f of fares) if (ok(f) && (!best || f.price < best.price)) best = f;
  return best;
}

interface Combo {
  x: string;
  y: string;
  trunk: Fare;
  /** volta do trecho principal como bilhete separado (quando a ida também é só de ida) */
  trunkBack?: Fare;
  pre?: Fare;
  post?: Fare;
  retPre?: Fare;
  retPost?: Fare;
  price: number;
}

/**
 * Monta itinerários origem→destino combinando bilhetes separados.
 *
 * Para cada par (X, Y), com X = origem ou uma cidade de saída alternativa e
 * Y = destino ou uma cidade de parada, usa o voo X→Y como trecho principal
 * (ida e volta num bilhete só, quando for viagem de ida e volta) e completa com
 * os voos avulsos mais baratos que respeitam as janelas de conexão/parada.
 */
export async function searchItineraries(
  p: SearchParams,
  source: FareSource,
  live?: LiveResolver,
): Promise<{ itineraries: Itinerary[]; routesQueried: number; failures: number; liveLookups: number; liveFallback: boolean }> {
  const O = p.origin.toUpperCase();
  const D = p.destination.toUpperCase();
  if (O === D) throw new Error('Origem e destino iguais');
  const rt = p.tripType === 'roundtrip';
  if (rt && (!p.returnFrom || !p.returnTo)) throw new Error('Informe as datas de volta');
  if (p.departTo < p.departFrom || (rt && p.returnTo! < p.returnFrom!)) throw new Error('Janela de datas invertida');

  const gateways = [...new Set(p.gateways.map((g) => g.toUpperCase()))].filter((g) => g !== O && g !== D);
  const hubs = [...new Set(p.hubs.map((h) => h.toUpperCase()))].filter((h) => h !== O && h !== D && !gateways.includes(h));
  const Xs = [O, ...gateways];
  const Ys = [D, ...hubs];

  const minConn = p.minConnectionHours * H;
  const stopWin = (on: boolean): [number, number] =>
    on ? [Math.max(minConn, p.stopMinDays * 24 * H), (p.stopMaxDays + 1) * 24 * H] : [minConn, 24 * H];
  const [hubMinOut, hubMaxOut] = stopWin(p.stopoverOn !== 'return');
  const [hubMinRet, hubMaxRet] = stopWin(p.stopoverOn !== 'outbound');
  const gwMax = GATEWAY_MAX_HOURS * H;

  const outMonths = monthsBetween(p.departFrom, addDays(p.departTo, p.stopMaxDays + 4));
  const retMonths = rt ? monthsBetween(p.returnFrom!, addDays(p.returnTo!, p.stopMaxDays + 4)) : [];

  // ---- busca das tarifas (deduplicada por rota) ----
  let routesQueried = 0;
  let failures = 0;
  let firstError: unknown;
  const pending = new Map<string, Promise<Fare[]>>();
  const load = (origin: string, destination: string, months: string[], returnMonths?: string[]): Promise<Fare[]> => {
    const key = `${origin}>${destination}|${months}|${returnMonths ?? ''}`;
    let job = pending.get(key);
    if (!job) {
      const queries: FareQuery[] = [];
      for (const m of months) {
        if (!returnMonths) queries.push({ origin, destination, departMonth: m });
        else for (const r of returnMonths) if (r >= m) queries.push({ origin, destination, departMonth: m, returnMonth: r });
      }
      routesQueried += queries.length;
      job = Promise.all(
        queries.map((q) =>
          source(q).catch((e) => {
            failures++;
            firstError ??= e;
            return [] as Fare[];
          }),
        ),
      ).then((r) => r.flat());
      pending.set(key, job);
    }
    return job;
  };

  const [pre, post, retPre, retPost, trunks, owOut, owBack] = await Promise.all([
    Promise.all(gateways.map((x) => load(O, x, outMonths))),
    Promise.all(hubs.map((y) => load(y, D, outMonths))),
    Promise.all(rt ? hubs.map((y) => load(D, y, retMonths)) : []),
    Promise.all(rt ? gateways.map((x) => load(x, O, retMonths)) : []),
    Promise.all(Xs.flatMap((x) => Ys.map((y) => load(x, y, outMonths, rt ? retMonths : undefined)))),
    // ida e volta também pode ser montada com dois bilhetes só de ida no trecho principal
    Promise.all(rt ? Xs.flatMap((x) => Ys.map((y) => load(x, y, outMonths))) : []),
    Promise.all(rt ? Xs.flatMap((x) => Ys.map((y) => load(y, x, retMonths))) : []),
  ]);
  if (routesQueried > 0 && failures === routesQueried) throw firstError instanceof Error ? firstError : new Error('Falha nas fontes');

  // ---- consultas ao vivo (deduplicadas, com teto por busca) ----
  const liveJobs = new Map<string, Promise<LiveLeg[]>>();
  const liveLookup = (origin: string, destination: string, date: string, returnDate?: string): Promise<LiveLeg[]> | null => {
    if (!live) return null;
    const key = `${origin}|${destination}|${date}|${returnDate ?? ''}`;
    let job = liveJobs.get(key);
    if (!job) {
      if (liveJobs.size >= live.max) return null;
      job = live.lookup({ origin, destination, date, returnDate }).catch(() => [] as LiveLeg[]);
      liveJobs.set(key, job);
    }
    return job;
  };

  /** Bilhete O→D consultado ao vivo para um par de datas (até 3 opções; a volta só é detalhada na mais barata). */
  const liveDirect = async (): Promise<Fare[]> => {
    const legs = (await liveLookup(O, D, p.departFrom, rt ? p.returnFrom : undefined)) ?? [];
    return legs.slice(0, 3).map((l) => {
      const f = liveToFare(l, O, D, 'Z', 'departure', p.currency);
      if (rt && l.returnDepartLocal && l.returnSegments) {
        f.returnAt = `${l.returnDepartLocal}+00:00`;
        f.returnDurationMin = l.returnDurationMin ?? 0;
        f.returnArriveAt = new Date(t(f.returnAt) + f.returnDurationMin * 60_000).toISOString();
        f.returnTransfers = l.returnSegments.length - 1;
        f.returnSegments = l.returnSegments;
        f.returnApprox = l.returnApprox;
      } else if (rt) {
        f.returnAt = `${p.returnFrom}T00:00:00+00:00`;
        f.returnArriveAt = new Date(f.returnAt).toISOString();
        f.returnDurationMin = 0;
        f.returnTransfers = 0;
        f.returnTimeUnknown = true;
      }
      return f;
    });
  };

  // Sem tarifa de bilhete único na fonte e datas fixas: consulta O→D ao vivo para ter a referência
  const fixedDates = p.departFrom === p.departTo && (!rt || p.returnFrom === p.returnTo);
  if (trunks[0].length === 0 && !owOut[0]?.length && fixedDates) trunks[0] = await liveDirect();

  const inDepart = (iso: string) => day(iso) >= p.departFrom && day(iso) <= p.departTo;
  const inReturn = (iso: string) => day(iso) >= p.returnFrom! && day(iso) <= p.returnTo!;

  // ---- combinação ----
  // A ida e a volta são montadas em metades independentes, ligadas só pelo voo principal.
  interface Out { trunk: Fare; pre?: Fare; post?: Fare; arriveD: number }
  interface Ret { retPre?: Fare; retPost?: Fare; departD: number }

  const outHalf = (x: string, xi: number, y: string, yi: number, trunk: Fare): Out | null => {
    const dep = t(trunk.departAt);
    const h: Out = { trunk, arriveD: t(trunk.arriveAt) };
    if (x === O) {
      if (!inDepart(trunk.departAt)) return null;
    } else {
      const f = cheapest(pre[xi - 1], (f) => inDepart(f.departAt) && t(f.arriveAt) <= dep - minConn && t(f.arriveAt) >= dep - gwMax);
      if (f) h.pre = f;
      else {
        // sem tarifa para chegar em X: sugere o mesmo dia se o voo principal sai tarde o bastante, senão a véspera
        const sameDay = Number(trunk.departAt.slice(11, 13)) >= p.minConnectionHours + 5;
        const date = sameDay ? day(trunk.departAt) : addDays(day(trunk.departAt), -1);
        if (date < p.departFrom || date > p.departTo) return null;
        h.pre = placeholder(O, x, O, trunk.originAirport, date, offsetOf(trunk.departAt), p.currency);
      }
    }
    if (y !== D) {
      const f = cheapest(post[yi - 1], (f) => t(f.departAt) >= h.arriveD + hubMinOut && t(f.departAt) <= h.arriveD + hubMaxOut);
      if (!f) return null;
      h.post = f;
      h.arriveD = t(f.arriveAt);
    }
    return h;
  };

  /** backAt/backArrAt: partida de Y e chegada em X do voo principal de volta. minDepartD: não sair do destino antes de chegar nele. */
  const retHalf = (x: string, xi: number, y: string, yi: number, backAt: string, backArrAt: string, xAirport: string, xOff: string, minDepartD: number): Ret | null => {
    const back = t(backAt);
    const backArr = t(backArrAt);
    const h: Ret = { departD: back };
    if (y === D) {
      if (!inReturn(backAt)) return null;
    } else {
      const f = cheapest(
        retPre[yi - 1],
        (f) => inReturn(f.departAt) && t(f.departAt) >= minDepartD && t(f.arriveAt) <= back - hubMinRet && t(f.arriveAt) >= back - hubMaxRet,
      );
      if (!f) return null;
      h.retPre = f;
      h.departD = t(f.departAt);
    }
    if (h.departD < minDepartD) return null;
    if (x !== O) {
      const f = cheapest(retPost[xi - 1], (f) => t(f.departAt) >= backArr + minConn && t(f.departAt) <= backArr + gwMax);
      if (f) h.retPost = f;
      else {
        const date = new Date(backArr + minConn + offsetMs(xOff)).toISOString().slice(0, 10);
        h.retPost = placeholder(x, O, xAirport, O, date, xOff, p.currency);
      }
    }
    return h;
  };

  const priced = (f?: Fare) => (f && !f.unpriced ? f.price : 0);
  const combos: Combo[] = [];
  Xs.forEach((x, xi) => {
    Ys.forEach((y, yi) => {
      const idx = xi * Ys.length + yi;
      const found: Combo[] = [];
      const push = (out: Out, ret?: Ret, trunkBack?: Fare) => {
        const c: Combo = { x, y, trunk: out.trunk, trunkBack, pre: out.pre, post: out.post, retPre: ret?.retPre, retPost: ret?.retPost, price: 0 };
        c.price = comboPrice(c);
        found.push(c);
      };

      // voo principal num bilhete só (ida, ou ida e volta)
      for (const trunk of trunks[idx]) {
        if (rt && (!trunk.returnAt || !trunk.returnArriveAt)) continue;
        const out = outHalf(x, xi, y, yi, trunk);
        if (!out) continue;
        if (!rt) push(out);
        else {
          const ret = retHalf(x, xi, y, yi, trunk.returnAt!, trunk.returnArriveAt!, trunk.originAirport, offsetOf(trunk.departAt), out.arriveD);
          if (ret) push(out, ret);
        }
      }

      // ida e volta com dois bilhetes só de ida no voo principal
      if (rt) {
        const xOff = offsetOf(owOut[idx][0]?.departAt ?? 'Z');
        const outs = owOut[idx].map((a) => outHalf(x, xi, y, yi, a)).filter((o): o is Out => o !== null);
        const rets = owBack[idx]
          .map((b) => {
            const ret = retHalf(x, xi, y, yi, b.departAt, b.arriveAt, b.destinationAirport, xOff, 0);
            return ret ? { ret, b, cost: b.price + priced(ret.retPre) + priced(ret.retPost) } : null;
          })
          .filter((r): r is { ret: Ret; b: Fare; cost: number } => r !== null)
          .sort((a, b) => a.cost - b.cost);
        for (const out of outs) {
          const best = rets.find((r) => r.ret.departD >= out.arriveD);
          if (best) push(out, best.ret, best.b);
        }
      }
      // por rota, mantém as mais baratas em datas diferentes
      found.sort((a, b) => a.price - b.price);
      const seen = new Set<string>();
      for (const c of found) {
        const backAt = c.trunkBack?.departAt ?? c.trunk.returnAt;
        const k = `${day((c.pre ?? c.trunk).departAt)}|${backAt ? day(backAt) : ''}`;
        if (seen.has(k)) continue;
        seen.add(k);
        combos.push(c);
        if (seen.size >= PER_ROUTE) break;
      }
    });
  });

  // Nada no cache para a janela inteira (comum em datas distantes): consulta ao vivo o primeiro dia de ida e de volta
  let liveFallback = false;
  if (combos.length === 0 && live && !fixedDates) {
    for (const trunk of await liveDirect()) combos.push({ x: O, y: D, trunk, price: trunk.price });
    liveFallback = combos.length > 0;
  }

  combos.sort((a, b) => a.price - b.price);

  // ---- preenche ao vivo os trechos sem preço das melhores combinações ----
  if (live) {
    const wanted: { c: Combo; side: 'pre' | 'retPost'; job: Promise<LiveLeg[]> }[] = [];
    for (const c of combos) {
      for (const side of ['pre', 'retPost'] as const) {
        const f = c[side];
        if (!f?.unpriced) continue;
        const job = liveLookup(f.originAirport, f.destinationAirport, day(f.departAt));
        if (job) wanted.push({ c, side, job });
      }
    }
    await Promise.all(
      wanted.map(async ({ c, side, job }) => {
        const ph = c[side]!;
        const off = offsetOf(c.trunk.departAt);
        const fares = (await job).map((l) => liveToFare(l, ph.origin, ph.destination, off, side === 'pre' ? 'arrival' : 'departure', p.currency));
        const ok =
          side === 'pre'
            ? (f: Fare) => t(f.arriveAt) <= t(c.trunk.departAt) - minConn
            : (f: Fare) => t(f.departAt) >= t((c.trunkBack?.arriveAt ?? c.trunk.returnArriveAt)!) + minConn;
        const best = cheapest(fares, ok);
        if (best) {
          c[side] = best;
          c.price = comboPrice(c);
        }
      }),
    );
    combos.sort((a, b) => a.price - b.price);
  }

  return {
    itineraries: combos.slice(0, MAX_RESULTS).map((c) => toItinerary(c, O, D, p.currency)),
    routesQueried,
    failures,
    liveLookups: liveJobs.size,
    liveFallback,
  };
}

const comboPrice = (c: Combo) =>
  [c.pre, c.trunk, c.post, c.retPre, c.trunkBack, c.retPost].reduce((s, f) => s + (f && !f.unpriced ? f.price : 0), 0);

function toItinerary(c: Combo, O: string, D: string, currency: string): Itinerary {
  const tickets: Ticket[] = [];
  const legs: Leg[] = [];

  const addTicket = (f: Fare): number => {
    tickets.push({
      kind: f.returnAt ? 'roundtrip' : 'oneway',
      provider: f.provider,
      origin: f.origin,
      destination: f.destination,
      originAirport: f.originAirport,
      destinationAirport: f.destinationAirport,
      departDate: day(f.departAt),
      returnDate: f.returnAt ? day(f.returnAt) : undefined,
      airline: f.airline,
      price: f.unpriced ? null : f.price,
      live: f.provider === 'google' || undefined,
      links: buyLinks(f, currency),
    });
    return tickets.length - 1;
  };
  const outLeg = (f: Fare, ticket: number, direction: Leg['direction'], role: Leg['role']): Leg => ({
    direction,
    role,
    from: f.origin,
    to: f.destination,
    fromAirport: f.originAirport,
    toAirport: f.destinationAirport,
    departAt: f.departAt,
    arriveAt: f.arriveAt,
    durationMin: f.durationMin,
    transfers: f.transfers,
    airline: f.airline,
    flightNumber: f.flightNumber,
    unpriced: f.unpriced,
    timeUnknown: f.unpriced,
    segments: f.segments,
    ticket,
  });

  if (c.pre) legs.push(outLeg(c.pre, addTicket(c.pre), 'outbound', 'positioning'));
  const trunkTicket = addTicket(c.trunk);
  legs.push(outLeg(c.trunk, trunkTicket, 'outbound', 'trunk'));
  if (c.post) legs.push(outLeg(c.post, addTicket(c.post), 'outbound', 'onward'));
  if (c.retPre) legs.push(outLeg(c.retPre, addTicket(c.retPre), 'return', 'onward'));
  if (c.trunk.returnAt) {
    legs.push({
      direction: 'return',
      role: 'trunk',
      from: c.trunk.destination,
      to: c.trunk.origin,
      fromAirport: c.trunk.destinationAirport,
      toAirport: c.trunk.originAirport,
      departAt: c.trunk.returnAt,
      arriveAt: c.trunk.returnArriveAt!,
      durationMin: c.trunk.returnDurationMin ?? 0,
      transfers: c.trunk.returnTransfers ?? 0,
      airline: c.trunk.airline,
      timeUnknown: c.trunk.returnTimeUnknown,
      segments: c.trunk.returnSegments,
      segmentsApprox: c.trunk.returnApprox,
      ticket: trunkTicket,
    });
  }
  if (c.trunkBack) legs.push(outLeg(c.trunkBack, addTicket(c.trunkBack), 'return', 'trunk'));
  if (c.retPost) legs.push(outLeg(c.retPost, addTicket(c.retPost), 'return', 'positioning'));

  const stopovers: Stopover[] = [];
  for (let i = 1; i < legs.length; i++) {
    const a = legs[i - 1];
    const b = legs[i];
    if (a.direction !== b.direction || a.timeUnknown || b.timeUnknown) continue;
    stopovers.push({
      beforeLeg: i,
      direction: b.direction,
      city: b.from,
      hours: Math.round(((t(b.departAt) - t(a.arriveAt)) / H) * 10) / 10,
      airportChange: a.toAirport !== b.fromAirport,
    });
  }

  const outbound = legs.filter((l) => l.direction === 'outbound');
  const timed = outbound.filter((l) => !l.timeUnknown);
  const unpriced = tickets.filter((tk) => tk.price === null).length;
  const type: ItineraryType =
    c.x === O && c.y === D ? 'direct' : c.x !== O && c.y !== D ? 'via_both' : c.x !== O ? 'via_gateway' : 'via_hub';
  const warnings: string[] = [];
  if (tickets.length > 1) {
    warnings.push('Bilhetes separados: se um voo atrasar, a conexão não é protegida, e a bagagem precisa ser retirada e despachada de novo.');
  }
  for (const l of legs) {
    if (l.unpriced) warnings.push(`Preço parcial: falta o trecho ${l.fromAirport} → ${l.toAirport} (data sugerida ${day(l.departAt)}). Confira o preço nos links do bilhete.`);
  }
  for (const s of stopovers) {
    if (s.airportChange) warnings.push(`Troca de aeroporto em ${s.city}: confira o deslocamento entre os aeroportos.`);
  }

  return {
    id: legs.map((l) => `${l.fromAirport}${l.toAirport}${l.departAt}`).join('~'),
    type,
    totalPrice: Math.round(c.price),
    currency,
    tickets,
    legs,
    stopovers,
    airlines: [...new Set(legs.map((l) => l.airline).filter(Boolean))],
    via: [...new Set([c.x, c.y].filter((v) => v !== O && v !== D))],
    outboundElapsedMin: timed.length ? Math.round((t(timed[timed.length - 1].arriveAt) - t(timed[0].departAt)) / 60_000) : 0,
    flightDurationMin: legs.reduce((s, l) => s + l.durationMin, 0),
    totalTransfers: legs.reduce((s, l) => s + l.transfers, 0),
    unpricedTickets: unpriced,
    warnings,
  };
}
