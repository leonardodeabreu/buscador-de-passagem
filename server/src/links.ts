import type { BuyLink, Fare } from '../../shared/types';

const ymd = (iso: string) => iso.slice(0, 10);
const yymmdd = (iso: string) => ymd(iso).slice(2).replaceAll('-', '');

/** Links para comprar/conferir o bilhete em sites diferentes. */
export function buyLinks(f: Fare, currency: string): BuyLink[] {
  const o = f.originAirport || f.origin;
  const d = f.destinationAirport || f.destination;
  const dep = ymd(f.departAt);
  const ret = f.returnAt ? ymd(f.returnAt) : undefined;
  const links: BuyLink[] = [];

  const q = `Flights from ${o} to ${d} on ${dep}${ret ? ` through ${ret}` : ' one way'}`;
  links.push({
    label: 'Google Flights',
    url: `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}&curr=${currency}&hl=pt-BR`,
  });
  links.push({
    label: 'Skyscanner',
    url: `https://www.skyscanner.com.br/transporte/passagens-aereas/${f.origin.toLowerCase()}/${f.destination.toLowerCase()}/${yymmdd(f.departAt)}/${f.returnAt ? `${yymmdd(f.returnAt)}/` : ''}`,
  });
  links.push({
    label: 'Kayak',
    url: `https://www.kayak.com.br/flights/${f.origin}-${f.destination}/${dep}${ret ? `/${ret}` : ''}?sort=price_a`,
  });
  if (f.link) links.push({ label: 'Aviasales', url: f.link });
  return links;
}
