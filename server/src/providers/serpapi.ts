import type { LiveLeg, LiveOption, LiveResult, Segment } from '../../../shared/types';
import { config } from '../config';
import { cacheGet, cacheSet, usageBump, usageGet } from '../db';
import type { LiveResolver } from '../engine';

interface SerpFlight {
  departure_airport: { id: string; name?: string; time: string };
  arrival_airport: { id: string; name?: string; time: string };
  duration?: number;
  airline: string;
  flight_number?: string;
}
interface SerpOption {
  flights: SerpFlight[];
  layovers?: { duration: number; id: string }[];
  total_duration: number;
  price?: number;
  /** identifica esta ida para consultar os voos de volta */
  departure_token?: string;
}
interface SerpData {
  options: SerpOption[];
  url?: string;
}
type Query = { origin: string; destination: string; date: string; returnDate?: string; departureToken?: string };

/** Preço ao vivo vale por 24h no cache, para caber na cota gratuita. */
const LIVE_TTL_MS = 24 * 3_600_000;

export const serpapiAvailable = () => Boolean(config.serpapi.key) && usageGet('serpapi') < config.serpapi.monthlyLimit;

/**
 * O Google Flights não aceita código de cidade (SAO, LON...), só de aeroporto.
 * Sem essa tradução a consulta volta vazia.
 */
const CITY_AIRPORTS: Record<string, string> = {
  SAO: 'GRU,CGH,VCP', RIO: 'GIG,SDU', BHZ: 'CNF,PLU', ORL: 'MCO', BUE: 'EZE,AEP',
  NYC: 'JFK,EWR,LGA', YTO: 'YYZ,YTZ', CHI: 'ORD,MDW', WAS: 'IAD,DCA,BWI', YMQ: 'YUL',
  LON: 'LHR,LGW,STN,LCY,LTN', PAR: 'CDG,ORY', ROM: 'FCO,CIA', MIL: 'MXP,LIN,BGY',
  STO: 'ARN,BMA', MOW: 'SVO,DME,VKO', TYO: 'HND,NRT', OSA: 'KIX,ITM', SEL: 'ICN,GMP',
  BJS: 'PEK,PKX', SHA: 'PVG,SHA', JKT: 'CGK',
};
const airportsOf = (code: string) => CITY_AIRPORTS[code] ?? code;

/** Uma busca no Google Flights via SerpApi. Cada chamada fora do cache consome 1 busca da cota mensal. */
async function serpSearch(q: Query, useCache: boolean): Promise<SerpData> {
  const key = ['serpapi', config.currency, airportsOf(q.origin), airportsOf(q.destination), q.date, q.returnDate ?? '-', q.departureToken ? hash(q.departureToken) : '-'].join('|');
  if (useCache) {
    const hit = cacheGet<SerpData>(key, LIVE_TTL_MS);
    if (hit) return hit;
  }
  const limit = config.serpapi.monthlyLimit;
  if (!config.serpapi.key) throw new Error('SERPAPI_KEY não configurada');
  if (usageGet('serpapi') >= limit) throw new Error(`Cota mensal da SerpApi atingida (${limit})`);

  const url = new URL('https://serpapi.com/search.json');
  const p = url.searchParams;
  p.set('engine', 'google_flights');
  p.set('departure_id', airportsOf(q.origin));
  p.set('arrival_id', airportsOf(q.destination));
  p.set('outbound_date', q.date);
  if (q.returnDate) p.set('return_date', q.returnDate);
  p.set('type', q.returnDate ? '1' : '2');
  if (q.departureToken) p.set('departure_token', q.departureToken);
  p.set('currency', config.currency);
  p.set('hl', 'pt-br');
  p.set('gl', 'br');
  p.set('api_key', config.serpapi.key);

  const res = await fetch(url, { signal: AbortSignal.timeout(40_000) });
  usageBump('serpapi');
  const body = (await res.json()) as {
    error?: string;
    best_flights?: SerpOption[];
    other_flights?: SerpOption[];
    search_metadata?: { google_flights_url?: string };
  };
  // "sem resultados" vem como erro; trata como lista vazia para não repetir a consulta
  const empty = Boolean(body.error && /hasn't returned any results|no results/i.test(body.error));
  if ((!res.ok || body.error) && !empty) throw new Error(`SerpApi: ${body.error ?? res.status}`);

  const data: SerpData = {
    options: [...(body.best_flights ?? []), ...(body.other_flights ?? [])]
      .filter((o) => typeof o.price === 'number' && o.flights?.length)
      .sort((a, b) => (a.price as number) - (b.price as number)),
    url: body.search_metadata?.google_flights_url,
  };
  cacheSet(key, data);
  return data;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

const local = (s: string) => `${s.replace(' ', 'T')}:00`;
const airlineCode = (f: SerpFlight) => {
  const code = f.flight_number?.split(' ')[0];
  return code && /^[A-Z0-9]{2}$/.test(code) ? code : f.airline;
};

/** Cada voo da opção, com a espera até o voo seguinte. */
function toSegments(o: SerpOption): Segment[] {
  return o.flights.map((f, i) => ({
    from: f.departure_airport.id,
    to: f.arrival_airport.id,
    fromName: f.departure_airport.name,
    toName: f.arrival_airport.name,
    departLocal: local(f.departure_airport.time),
    arriveLocal: local(f.arrival_airport.time),
    durationMin: f.duration ?? 0,
    airline: airlineCode(f),
    flightNumber: f.flight_number?.replace(' ', ''),
    layoverAfterMin: o.layovers?.[i]?.duration,
  }));
}

/**
 * Voos de volta da ida escolhida (mais 1 busca na cota, com cache de 24h).
 * Quando o Google não devolve a volta do bilhete, cai para uma consulta só de ida na data da volta
 * (mais 1 busca) e marca o resultado como aproximado.
 */
async function returnOption(q: Query, outbound: SerpOption): Promise<{ option: SerpOption; approx: boolean } | null> {
  if (!q.returnDate) return null;
  try {
    if (outbound.departure_token) {
      const exact = (await serpSearch({ ...q, departureToken: outbound.departure_token }, true)).options[0];
      if (exact) return { option: exact, approx: false };
    }
    const example = (await serpSearch({ origin: q.destination, destination: q.origin, date: q.returnDate }, true)).options[0];
    return example ? { option: example, approx: true } : null;
  } catch {
    return null;
  }
}

/** Botão "Detalhar voos ao vivo": sempre consulta de novo. Em ida e volta, detalha também a volta da opção mais barata. */
export async function liveCheck(q: Query): Promise<LiveResult> {
  const data = await serpSearch(q, false);
  const options: LiveOption[] = data.options.slice(0, 8).map((o) => ({
    price: o.price as number,
    airlines: [...new Set(o.flights.map((f) => f.airline))],
    durationMin: o.total_duration,
    stops: o.flights.length - 1,
    departTime: o.flights[0].departure_airport.time,
    arriveTime: o.flights[o.flights.length - 1].arrival_airport.time,
    segments: toSegments(o),
  }));
  const back = data.options[0] && (await returnOption(q, data.options[0]));
  if (back) {
    options[0].returnSegments = toSegments(back.option);
    options[0].returnApprox = back.approx;
  }
  return { options, url: data.url, used: usageGet('serpapi'), limit: config.serpapi.monthlyLimit };
}

async function liveLegs(q: Query): Promise<LiveLeg[]> {
  const data = await serpSearch(q, true);
  const legs = data.options.map((o): LiveLeg => {
    const first = o.flights[0];
    const last = o.flights[o.flights.length - 1];
    return {
      price: o.price as number,
      airline: airlineCode(first),
      flightNumber: first.flight_number?.replace(' ', ''),
      originAirport: first.departure_airport.id,
      destinationAirport: last.arrival_airport.id,
      departLocal: local(first.departure_airport.time),
      arriveLocal: local(last.arrival_airport.time),
      durationMin: o.total_duration,
      transfers: o.flights.length - 1,
      segments: toSegments(o),
    };
  });
  // ida e volta: detalha a volta da opção mais barata
  const back = data.options[0] && (await returnOption(q, data.options[0]));
  if (back) {
    legs[0].returnDepartLocal = local(back.option.flights[0].departure_airport.time);
    legs[0].returnDurationMin = back.option.total_duration;
    legs[0].returnSegments = toSegments(back.option);
    legs[0].returnApprox = back.approx;
  }
  return legs;
}

/** Resolver para o motor preencher trechos sem preço; undefined sem chave ou sem cota. */
export function makeLive(max: number): LiveResolver | undefined {
  return serpapiAvailable() ? { max, lookup: liveLegs } : undefined;
}
