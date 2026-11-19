import type { Hub, Region } from './types';

export const REGION_LABEL: Record<Region, string> = {
  brasil: 'Brasil',
  europa: 'Europa',
  america_norte: 'América do Norte',
  america_sul: 'América do Sul',
  oriente_medio: 'Oriente Médio',
};

/** Cidades usadas como ponto de quebra da viagem. Códigos IATA de cidade. */
export const HUBS: Hub[] = [
  { code: 'SAO', city: 'São Paulo', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -23.43, lon: -46.47 },
  { code: 'RIO', city: 'Rio de Janeiro', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -22.81, lon: -43.25 },
  { code: 'CWB', city: 'Curitiba', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -25.53, lon: -49.17 },
  { code: 'BSB', city: 'Brasília', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -15.87, lon: -47.92 },
  { code: 'BHZ', city: 'Belo Horizonte', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -19.63, lon: -43.97 },
  { code: 'POA', city: 'Porto Alegre', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -29.99, lon: -51.17 },
  { code: 'REC', city: 'Recife', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -8.13, lon: -34.92 },
  { code: 'FOR', city: 'Fortaleza', country: 'Brasil', countryCode: 'BR', region: 'brasil', lat: -3.78, lon: -38.53 },

  { code: 'LIS', city: 'Lisboa', country: 'Portugal', countryCode: 'PT', region: 'europa', lat: 38.77, lon: -9.13 },
  { code: 'OPO', city: 'Porto', country: 'Portugal', countryCode: 'PT', region: 'europa', lat: 41.24, lon: -8.68 },
  { code: 'MAD', city: 'Madri', country: 'Espanha', countryCode: 'ES', region: 'europa', lat: 40.47, lon: -3.56 },
  { code: 'BCN', city: 'Barcelona', country: 'Espanha', countryCode: 'ES', region: 'europa', lat: 41.3, lon: 2.08 },
  { code: 'PAR', city: 'Paris', country: 'França', countryCode: 'FR', region: 'europa', lat: 49.01, lon: 2.55 },
  { code: 'LON', city: 'Londres', country: 'Reino Unido', countryCode: 'GB', region: 'europa', lat: 51.47, lon: -0.45 },
  { code: 'AMS', city: 'Amsterdã', country: 'Países Baixos', countryCode: 'NL', region: 'europa', lat: 52.31, lon: 4.76 },
  { code: 'FRA', city: 'Frankfurt', country: 'Alemanha', countryCode: 'DE', region: 'europa', lat: 50.03, lon: 8.56 },
  { code: 'MUC', city: 'Munique', country: 'Alemanha', countryCode: 'DE', region: 'europa', lat: 48.35, lon: 11.79 },
  { code: 'ROM', city: 'Roma', country: 'Itália', countryCode: 'IT', region: 'europa', lat: 41.8, lon: 12.25 },
  { code: 'MIL', city: 'Milão', country: 'Itália', countryCode: 'IT', region: 'europa', lat: 45.63, lon: 8.72 },
  { code: 'ZRH', city: 'Zurique', country: 'Suíça', countryCode: 'CH', region: 'europa', lat: 47.46, lon: 8.55 },
  { code: 'IST', city: 'Istambul', country: 'Turquia', countryCode: 'TR', region: 'europa', lat: 41.26, lon: 28.74 },

  { code: 'MIA', city: 'Miami', country: 'Estados Unidos', countryCode: 'US', region: 'america_norte', lat: 25.79, lon: -80.29 },
  { code: 'ORL', city: 'Orlando', country: 'Estados Unidos', countryCode: 'US', region: 'america_norte', lat: 28.43, lon: -81.31 },
  { code: 'NYC', city: 'Nova York', country: 'Estados Unidos', countryCode: 'US', region: 'america_norte', lat: 40.64, lon: -73.78 },
  { code: 'YTO', city: 'Toronto', country: 'Canadá', countryCode: 'CA', region: 'america_norte', lat: 43.68, lon: -79.63 },
  { code: 'MEX', city: 'Cidade do México', country: 'México', countryCode: 'MX', region: 'america_norte', lat: 19.44, lon: -99.07 },

  { code: 'BUE', city: 'Buenos Aires', country: 'Argentina', countryCode: 'AR', region: 'america_sul', lat: -34.82, lon: -58.54 },
  { code: 'SCL', city: 'Santiago', country: 'Chile', countryCode: 'CL', region: 'america_sul', lat: -33.39, lon: -70.79 },
  { code: 'LIM', city: 'Lima', country: 'Peru', countryCode: 'PE', region: 'america_sul', lat: -12.02, lon: -77.11 },
  { code: 'BOG', city: 'Bogotá', country: 'Colômbia', countryCode: 'CO', region: 'america_sul', lat: 4.7, lon: -74.15 },
  { code: 'PTY', city: 'Cidade do Panamá', country: 'Panamá', countryCode: 'PA', region: 'america_sul', lat: 9.07, lon: -79.38 },

  { code: 'DXB', city: 'Dubai', country: 'Emirados Árabes', countryCode: 'AE', region: 'oriente_medio', lat: 25.25, lon: 55.36 },
  { code: 'DOH', city: 'Doha', country: 'Catar', countryCode: 'QA', region: 'oriente_medio', lat: 25.27, lon: 51.61 },
];

export const HUB_BY_CODE: Record<string, Hub> = Object.fromEntries(HUBS.map((h) => [h.code, h]));

const EUROPE = 'PT ES FR DE IT NL BE GB IE CH AT FI SE NO DK PL CZ GR HU RO HR IS EE LV LT LU MT CY BG SK SI TR RS UA AL BA ME MK MD'.split(' ');
const NORTH_AMERICA = 'US CA MX CU DO BS JM CR'.split(' ');
const SOUTH_AMERICA = 'AR CL CO PE UY PY BO EC VE PA'.split(' ');

export function regionForCountry(countryCode: string | undefined): Region | null {
  if (!countryCode) return null;
  const c = countryCode.toUpperCase();
  if (c === 'BR') return 'brasil';
  if (EUROPE.includes(c)) return 'europa';
  if (NORTH_AMERICA.includes(c)) return 'america_norte';
  if (SOUTH_AMERICA.includes(c)) return 'america_sul';
  return 'oriente_medio';
}

/** Sugestão inicial de pontos de quebra para um par origem/destino. */
export function suggestBreakpoints(originCountry?: string, destCountry?: string): { gateways: string[]; hubs: string[] } {
  const o = regionForCountry(originCountry);
  const d = regionForCountry(destCountry);
  const gateways = o === 'brasil' ? ['SAO', 'RIO', 'CWB'] : [];
  let hubs: string[] = [];
  if (d === 'brasil') hubs = ['SAO', 'RIO'];
  else if (d) hubs = HUBS.filter((h) => h.region === d).map((h) => h.code);
  if (o && o === d) return { gateways: [], hubs: o === 'brasil' ? ['SAO'] : [] };
  return { gateways, hubs };
}
