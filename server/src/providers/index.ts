import type { Fare } from '../../../shared/types';
import { config } from '../config';
import { cacheGet, cacheSet } from '../db';
import type { FareQuery, FareSource } from '../engine';
import { mockFares } from './mock';
import { travelpayoutsFares } from './travelpayouts';

export const providerName = config.travelpayouts.token ? 'travelpayouts' : 'demo';
export const isDemo = providerName === 'demo';

const fetcher: FareSource = isDemo ? mockFares : travelpayoutsFares;

// Limita requisições simultâneas à API
const MAX_CONCURRENT = 6;
let running = 0;
const queue: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

/** Fonte de tarifas com cache em SQLite. maxAgeMin controla quão velho o cache pode ser. */
export function makeSource(maxAgeMin = config.cacheTtlMin): FareSource {
  return async (q: FareQuery): Promise<Fare[]> => {
    const key = [providerName, config.currency, q.origin, q.destination, q.departMonth, q.returnMonth ?? '-'].join('|');
    const hit = cacheGet<Fare[]>(key, maxAgeMin * 60_000);
    if (hit) return hit;
    const fares = await limited(() => fetcher(q));
    cacheSet(key, fares);
    return fares;
  };
}
