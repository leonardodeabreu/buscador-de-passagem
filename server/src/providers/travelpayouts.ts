import type { Fare } from '../../../shared/types';
import { config } from '../config';
import type { FareQuery } from '../engine';

interface TpTicket {
  origin: string;
  destination: string;
  origin_airport: string;
  destination_airport: string;
  price: number;
  airline: string;
  flight_number?: string;
  departure_at: string;
  return_at?: string;
  transfers: number;
  return_transfers?: number;
  duration: number;
  duration_to?: number;
  duration_back?: number;
  link?: string;
}

const plusMinutes = (iso: string, min: number) => new Date(new Date(iso).getTime() + min * 60_000).toISOString();

/**
 * Aviasales Data API (Travelpayouts): tarifas mais baratas encontradas por usuários
 * nas últimas 48h. É cache, não busca ao vivo.
 * https://support.travelpayouts.com/hc/en-us/articles/203956163
 */
export async function travelpayoutsFares(q: FareQuery): Promise<Fare[]> {
  const url = new URL('https://api.travelpayouts.com/aviasales/v3/prices_for_dates');
  const p = url.searchParams;
  p.set('origin', q.origin);
  p.set('destination', q.destination);
  p.set('departure_at', q.departMonth);
  if (q.returnMonth) p.set('return_at', q.returnMonth);
  p.set('one_way', q.returnMonth ? 'false' : 'true');
  p.set('direct', 'false');
  p.set('unique', 'false');
  p.set('sorting', 'price');
  p.set('limit', '1000');
  p.set('page', '1');
  p.set('currency', config.currency.toLowerCase());
  if (config.travelpayouts.market) p.set('market', config.travelpayouts.market);

  const res = await fetch(url, {
    headers: { 'X-Access-Token': config.travelpayouts.token, 'Accept-Encoding': 'gzip, deflate' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Travelpayouts ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { success: boolean; data?: TpTicket[]; error?: string };
  if (!body.success) throw new Error(`Travelpayouts: ${body.error ?? 'resposta sem sucesso'}`);

  return (body.data ?? []).map((t): Fare => {
    const durTo = t.duration_to || t.duration || 0;
    const fare: Fare = {
      provider: 'travelpayouts',
      origin: t.origin,
      destination: t.destination,
      originAirport: t.origin_airport || t.origin,
      destinationAirport: t.destination_airport || t.destination,
      departAt: t.departure_at,
      arriveAt: plusMinutes(t.departure_at, durTo),
      durationMin: durTo,
      transfers: t.transfers ?? 0,
      airline: t.airline,
      flightNumber: t.flight_number ? `${t.airline}${t.flight_number}` : undefined,
      price: t.price,
      currency: config.currency,
      link: t.link ? `https://www.aviasales.com${t.link}` : undefined,
    };
    if (q.returnMonth && t.return_at) {
      const durBack = t.duration_back || Math.max(0, (t.duration || 0) - durTo) || durTo;
      fare.returnAt = t.return_at;
      fare.returnArriveAt = plusMinutes(t.return_at, durBack);
      fare.returnDurationMin = durBack;
      fare.returnTransfers = t.return_transfers ?? 0;
    }
    return fare;
  });
}
