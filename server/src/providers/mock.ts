import { HUB_BY_CODE } from '../../../shared/hubs';
import type { Fare } from '../../../shared/types';
import { config } from '../config';
import type { FareQuery } from '../engine';

/** Dados de demonstração, determinísticos, usados quando não há token de API. NÃO são preços reais. */

const EXTRA: Record<string, [number, number]> = {
  MGF: [-23.48, -52.01],
  HEL: [60.32, 24.96],
  LDB: [-23.33, -51.13],
  GRU: [-23.43, -46.47],
  CGH: [-23.63, -46.66],
  VCP: [-23.01, -47.13],
};
const AIRLINES_LONG = ['TP', 'LA', 'IB', 'AF', 'KL', 'LH', 'TK', 'UX'];
const AIRLINES_SHORT_BR = ['AD', 'G3', 'LA'];
const AIRLINES_SHORT_EU = ['FR', 'U2', 'W6', 'AY', 'VY', 'TP'];
const MAIN_AIRPORT: Record<string, string[]> = {
  SAO: ['GRU', 'GRU', 'CGH', 'VCP'],
  RIO: ['GIG', 'SDU'],
  LON: ['LHR', 'STN', 'LGW'],
  PAR: ['CDG', 'ORY'],
  ROM: ['FCO'],
  MIL: ['MXP', 'BGY'],
  NYC: ['JFK', 'EWR'],
  BUE: ['EZE', 'AEP'],
  BHZ: ['CNF'],
  ORL: ['MCO'],
  YTO: ['YYZ'],
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function coords(code: string): [number, number] | null {
  const h = HUB_BY_CODE[code];
  if (h) return [h.lat, h.lon];
  return EXTRA[code] ?? null;
}

function distanceKm(a: string, b: string): number {
  const ca = coords(a);
  const cb = coords(b);
  if (!ca || !cb) return 800 + hash([a, b].sort().join()) * 8000;
  const rad = Math.PI / 180;
  const dLat = (cb[0] - ca[0]) * rad;
  const dLon = (cb[1] - ca[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(ca[0] * rad) * Math.cos(cb[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

const pick = <T,>(arr: T[], seed: string) => arr[Math.floor(hash(seed) * arr.length) % arr.length];
const airport = (code: string, seed: string) => (MAIN_AIRPORT[code] ? pick(MAIN_AIRPORT[code], seed) : code);
const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, '0');

export async function mockFares(q: FareQuery): Promise<Fare[]> {
  const km = distanceKm(q.origin, q.destination);
  const long = km > 3500;
  const route = `${q.origin}-${q.destination}`;
  // rotas regionais pequenas nem sempre existem
  if (!long && !coords(q.origin) && !coords(q.destination) && hash(route) < 0.3) return [];
  // aeroporto pequeno sem voo de longo curso direto: mais caro e com mais escalas
  const smallEnd = !HUB_BY_CODE[q.origin] || !HUB_BY_CODE[q.destination];
  const base = long ? (700 + km * 0.27) * (smallEnd ? 1.45 : 1) : 110 + km * 0.42;
  const flightMin = Math.round((km / 820) * 60 + 45);
  const out: Fare[] = [];

  const oneWay = (date: string, tag: string) => {
    const seed = `${route}|${date}|${tag}`;
    const f = 0.72 + hash(seed) * 0.9;
    const transfers = long ? (smallEnd ? 2 : hash(seed + 't') < 0.45 ? 0 : 1) : hash(seed + 't') < 0.8 ? 0 : 1;
    const hour = 5 + Math.floor(hash(seed + 'h') * 17);
    const duration = flightMin + transfers * (90 + Math.floor(hash(seed + 'l') * 240));
    const br = HUB_BY_CODE[q.origin]?.region === 'brasil' || HUB_BY_CODE[q.destination]?.region === 'brasil' || q.origin === 'MGF' || q.destination === 'MGF';
    const airline = long ? pick(AIRLINES_LONG, seed + 'a') : pick(br ? AIRLINES_SHORT_BR : AIRLINES_SHORT_EU, seed + 'a');
    const departAt = `${date}T${pad(hour)}:${pad(Math.floor(hash(seed + 'm') * 12) * 5)}:00+00:00`;
    return { f, transfers, duration, airline, departAt };
  };

  for (let d = 1; d <= daysIn(q.departMonth); d++) {
    const date = `${q.departMonth}-${pad(d)}`;
    if (hash(`${route}|${date}|exists`) < (long ? 0.15 : 0.1)) continue;
    const o = oneWay(date, 'o');
    const common = {
      provider: 'demo',
      origin: q.origin,
      destination: q.destination,
      originAirport: airport(q.origin, route + date + 'oa'),
      destinationAirport: airport(q.destination, route + date + 'da'),
      departAt: o.departAt,
      arriveAt: new Date(new Date(o.departAt).getTime() + o.duration * 60_000).toISOString(),
      durationMin: o.duration,
      transfers: o.transfers,
      airline: o.airline,
      flightNumber: `${o.airline}${100 + Math.floor(hash(route + date) * 8900)}`,
      currency: config.currency,
    };
    if (!q.returnMonth) {
      out.push({ ...common, price: Math.round(base * o.f) });
      continue;
    }
    for (let r = 1; r <= daysIn(q.returnMonth); r++) {
      const rdate = `${q.returnMonth}-${pad(r)}`;
      if (rdate < date) continue;
      if (hash(`${route}|${date}|${rdate}|rt`) < 0.35) continue;
      const b = oneWay(rdate, 'r' + date);
      out.push({
        ...common,
        price: Math.round(base * 0.82 * (o.f + b.f)),
        returnAt: b.departAt,
        returnArriveAt: new Date(new Date(b.departAt).getTime() + b.duration * 60_000).toISOString(),
        returnDurationMin: b.duration,
        returnTransfers: b.transfers,
      });
    }
  }
  return out;
}
