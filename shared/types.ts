/** Um voo dentro de um bilhete (entre duas escalas). Horários locais, sem fuso. */
export interface Segment {
  from: string;
  to: string;
  fromName?: string;
  toName?: string;
  departLocal: string;
  arriveLocal: string;
  durationMin: number;
  airline: string;
  flightNumber?: string;
  /** espera no aeroporto de chegada antes do próximo voo do mesmo bilhete */
  layoverAfterMin?: number;
}

export type Region = 'brasil' | 'europa' | 'america_norte' | 'america_sul' | 'oriente_medio';

export interface Place {
  code: string;
  name: string;
  countryCode: string;
  countryName?: string;
  type: 'city' | 'airport';
}

export interface Hub {
  code: string;
  city: string;
  country: string;
  countryCode: string;
  region: Region;
  lat: number;
  lon: number;
}

/** Uma tarifa vinda de uma fonte. Ida simples, ou ida e volta quando returnAt existe. */
export interface Fare {
  provider: string;
  origin: string;
  destination: string;
  originAirport: string;
  destinationAirport: string;
  /** ISO com o fuso local do aeroporto de partida */
  departAt: string;
  /** ISO em UTC (partida + duração) */
  arriveAt: string;
  durationMin: number;
  transfers: number;
  airline: string;
  flightNumber?: string;
  price: number;
  currency: string;
  link?: string;
  returnAt?: string;
  returnArriveAt?: string;
  returnDurationMin?: number;
  returnTransfers?: number;
  /** Voos que compõem a ida (só quando a fonte detalha, hoje o Google Flights) */
  segments?: Segment[];
  returnSegments?: Segment[];
  /** Voos da volta são um exemplo da data (consulta só de ida), não necessariamente os do bilhete */
  returnApprox?: boolean;
  /** Trecho sem dado de preço na fonte: só data sugerida, o resto é para conferir */
  unpriced?: boolean;
  /** Horário da volta desconhecido (preço ao vivo de ida e volta só detalha a ida) */
  returnTimeUnknown?: boolean;
}

export type TripType = 'oneway' | 'roundtrip';
export type StopoverOn = 'outbound' | 'return' | 'both';

export interface SearchParams {
  origin: string;
  destination: string;
  tripType: TripType;
  /** Janela de datas de partida (YYYY-MM-DD). Datas fixas: from === to */
  departFrom: string;
  departTo: string;
  returnFrom?: string;
  returnTo?: string;
  /** Cidades de saída alternativas perto da origem (ex.: SAO, RIO) */
  gateways: string[];
  /** Cidades de parada perto do destino (ex.: LIS, MAD) */
  hubs: string[];
  stopMinDays: number;
  stopMaxDays: number;
  stopoverOn: StopoverOn;
  /** Folga mínima entre bilhetes separados */
  minConnectionHours: number;
  currency: string;
}

export interface Leg {
  direction: 'outbound' | 'return';
  role: 'positioning' | 'trunk' | 'onward';
  from: string;
  to: string;
  fromAirport: string;
  toAirport: string;
  departAt: string;
  arriveAt: string;
  durationMin: number;
  transfers: number;
  airline: string;
  flightNumber?: string;
  unpriced?: boolean;
  timeUnknown?: boolean;
  segments?: Segment[];
  /** os voos listados são um exemplo da data, não necessariamente os do bilhete */
  segmentsApprox?: boolean;
  /** índice do bilhete (tickets[]) ao qual o trecho pertence */
  ticket: number;
}

export interface BuyLink {
  label: string;
  url: string;
}

export interface Ticket {
  kind: TripType;
  provider: string;
  origin: string;
  destination: string;
  originAirport: string;
  destinationAirport: string;
  departDate: string;
  returnDate?: string;
  airline: string;
  /** null = sem preço na fonte, conferir nos links */
  price: number | null;
  /** preço consultado agora no Google Flights */
  live?: boolean;
  links: BuyLink[];
}

export interface Stopover {
  /** índice (em legs[]) do trecho que sai depois desta parada */
  beforeLeg: number;
  direction: 'outbound' | 'return';
  city: string;
  hours: number;
  airportChange: boolean;
}

export type ItineraryType = 'direct' | 'via_gateway' | 'via_hub' | 'via_both';

export interface Itinerary {
  id: string;
  type: ItineraryType;
  totalPrice: number;
  currency: string;
  tickets: Ticket[];
  legs: Leg[];
  stopovers: Stopover[];
  airlines: string[];
  via: string[];
  /** Tempo porta a porta da ida, incluindo paradas */
  outboundElapsedMin: number;
  /** Soma do tempo de voo (com escalas dos próprios bilhetes) */
  flightDurationMin: number;
  totalTransfers: number;
  /** bilhetes sem preço: totalPrice é parcial quando > 0 */
  unpricedTickets: number;
  warnings: string[];
}

export interface SearchResult {
  itineraries: Itinerary[];
  meta: {
    provider: string;
    demo: boolean;
    routesQueried: number;
    failures: number;
    liveLookups: number;
    /** o cache não tinha nada para a janela; o resultado é só do primeiro dia, consultado ao vivo */
    liveFallback: boolean;
    tookMs: number;
  };
}

export interface Monitor {
  id: number;
  name: string;
  params: SearchParams;
  targetPrice: number | null;
  dropPct: number;
  active: boolean;
  createdAt: string;
  lastRunAt: string | null;
  lastPrice: number | null;
  lastSummary: string | null;
}

export interface PricePoint {
  checkedAt: string;
  price: number | null;
  summary: string | null;
}

export interface LiveOption {
  price: number;
  airlines: string[];
  durationMin: number;
  stops: number;
  departTime: string;
  arriveTime: string;
  segments: Segment[];
  /** voos da volta (só para a opção mais barata de um bilhete de ida e volta) */
  returnSegments?: Segment[];
  returnApprox?: boolean;
}

/** Voo consultado ao vivo, com horários locais sem fuso (YYYY-MM-DDTHH:mm:00) */
export interface LiveLeg {
  price: number;
  airline: string;
  flightNumber?: string;
  originAirport: string;
  destinationAirport: string;
  departLocal: string;
  arriveLocal: string;
  durationMin: number;
  transfers: number;
  segments: Segment[];
  /** volta de um bilhete de ida e volta, quando consultada */
  returnDepartLocal?: string;
  returnDurationMin?: number;
  returnSegments?: Segment[];
  returnApprox?: boolean;
}

export interface LiveResult {
  options: LiveOption[];
  url?: string;
  used: number;
  limit: number;
}

export interface Status {
  provider: string;
  demo: boolean;
  serpapi: { configured: boolean; used: number; limit: number };
  whatsapp: { configured: boolean };
  monitorIntervalHours: number;
}
