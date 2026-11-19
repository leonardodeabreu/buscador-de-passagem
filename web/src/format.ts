import { HUB_BY_CODE } from '../../shared/hubs';

export const money = (v: number, currency = 'BRL') =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency, maximumFractionDigits: 0 }).format(v);

export function duration(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

export function stay(hours: number): string {
  if (hours < 24) return duration(hours * 60);
  const d = Math.floor(hours / 24);
  const h = Math.round(hours % 24);
  return h ? `${d} dia${d > 1 ? 's' : ''} e ${h}h` : `${d} dia${d > 1 ? 's' : ''}`;
}

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
/** Data local do aeroporto de partida, a partir do ISO com fuso */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}
export const timeLabel = (iso: string) => iso.slice(11, 16);

export const cityName = (code: string) => HUB_BY_CODE[code]?.city ?? code;

const AIRLINES: Record<string, string> = {
  AD: 'Azul', G3: 'Gol', LA: 'LATAM', JJ: 'LATAM', TP: 'TAP', IB: 'Iberia', AF: 'Air France', KL: 'KLM',
  LH: 'Lufthansa', TK: 'Turkish', UX: 'Air Europa', FR: 'Ryanair', U2: 'easyJet', W6: 'Wizz Air', AY: 'Finnair',
  VY: 'Vueling', BA: 'British Airways', LX: 'Swiss', AZ: 'ITA Airways', SK: 'SAS', DY: 'Norwegian', AA: 'American',
  UA: 'United', DL: 'Delta', AC: 'Air Canada', CM: 'Copa', AV: 'Avianca', AR: 'Aerolíneas Argentinas', EK: 'Emirates',
  QR: 'Qatar', ET: 'Ethiopian', AT: 'Royal Air Maroc', H2: 'Sky Airline', JA: 'JetSMART', BT: 'airBaltic', EW: 'Eurowings',
};
export const airlineName = (code: string) => AIRLINES[code] ?? code;

export const todayPlus = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
