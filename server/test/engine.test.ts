import { describe, expect, it } from 'vitest';
import type { Fare, SearchParams } from '../../shared/types';
import { type FareQuery, monthsBetween, searchItineraries } from '../src/engine';

function fare(origin: string, destination: string, departAt: string, hours: number, price: number, ret?: { at: string; hours: number }): Fare {
  const plus = (iso: string, h: number) => new Date(new Date(iso).getTime() + h * 3_600_000).toISOString();
  return {
    provider: 'test',
    origin,
    destination,
    originAirport: origin,
    destinationAirport: destination,
    departAt,
    arriveAt: plus(departAt, hours),
    durationMin: hours * 60,
    transfers: 0,
    airline: 'XX',
    price,
    currency: 'BRL',
    ...(ret ? { returnAt: ret.at, returnArriveAt: plus(ret.at, ret.hours), returnDurationMin: ret.hours * 60, returnTransfers: 0 } : {}),
  };
}

function sourceOf(fares: Fare[]) {
  return async (q: FareQuery) =>
    fares.filter(
      (f) =>
        f.origin === q.origin &&
        f.destination === q.destination &&
        f.departAt.startsWith(q.departMonth) &&
        (q.returnMonth ? f.returnAt?.startsWith(q.returnMonth) : !f.returnAt),
    );
}

const base: SearchParams = {
  origin: 'MGF',
  destination: 'HEL',
  tripType: 'oneway',
  departFrom: '2027-03-10',
  departTo: '2027-03-10',
  gateways: ['SAO'],
  hubs: ['LIS'],
  stopMinDays: 0,
  stopMaxDays: 2,
  stopoverOn: 'both',
  minConnectionHours: 4,
  currency: 'BRL',
};

describe('monthsBetween', () => {
  it('atravessa a virada de ano', () => {
    expect(monthsBetween('2026-12-20', '2027-02-03')).toEqual(['2026-12', '2027-01', '2027-02']);
  });
});

describe('searchItineraries (só ida)', () => {
  const fares = [
    fare('MGF', 'HEL', '2027-03-10T10:00:00Z', 22, 9000),
    fare('MGF', 'SAO', '2027-03-10T06:00:00Z', 1, 300),
    fare('MGF', 'SAO', '2027-03-10T20:00:00Z', 1, 100), // chega depois do voo principal
    fare('SAO', 'LIS', '2027-03-10T15:00:00Z', 10, 2500),
    fare('LIS', 'HEL', '2027-03-11T02:00:00Z', 4, 50), // só 1h depois do pouso: folga insuficiente
    fare('LIS', 'HEL', '2027-03-12T09:00:00Z', 4, 400),
    fare('LIS', 'HEL', '2027-03-20T09:00:00Z', 4, 10), // parada longa demais
    fare('MGF', 'LIS', '2027-03-10T08:00:00Z', 16, 6000),
    fare('SAO', 'HEL', '2027-03-10T16:00:00Z', 16, 5000),
  ];

  it('encontra a combinação mais barata respeitando as janelas', async () => {
    const { itineraries } = await searchItineraries(base, sourceOf(fares));
    const best = itineraries[0];
    expect(best.type).toBe('via_both');
    expect(best.totalPrice).toBe(300 + 2500 + 400);
    expect(best.legs.map((l) => `${l.from}-${l.to}`)).toEqual(['MGF-SAO', 'SAO-LIS', 'LIS-HEL']);
    expect(best.tickets).toHaveLength(3);
    expect(best.via).toEqual(['SAO', 'LIS']);
    expect(best.warnings.length).toBeGreaterThan(0);
  });

  it('retorna os quatro tipos, ordenados por preço', async () => {
    const { itineraries } = await searchItineraries(base, sourceOf(fares));
    expect(itineraries.map((i) => [i.type, i.totalPrice])).toEqual([
      ['via_both', 3200],
      ['via_gateway', 5300],
      ['via_hub', 6400],
      ['direct', 9000],
    ]);
  });

  it('exige parada mínima em dias quando pedida', async () => {
    const { itineraries } = await searchItineraries({ ...base, stopMinDays: 5, stopMaxDays: 10 }, sourceOf(fares));
    const viaBoth = itineraries.find((i) => i.type === 'via_both')!;
    expect(viaBoth.totalPrice).toBe(300 + 2500 + 10);
    expect(viaBoth.stopovers.find((s) => s.city === 'LIS')!.hours).toBeGreaterThan(5 * 24);
  });

  it('respeita a janela de datas de partida', async () => {
    const { itineraries } = await searchItineraries({ ...base, departFrom: '2027-03-11', departTo: '2027-03-15' }, sourceOf(fares));
    expect(itineraries).toHaveLength(0);
  });
});

describe('searchItineraries (ida e volta)', () => {
  const fares = [
    fare('MGF', 'SAO', '2027-03-10T06:00:00Z', 1, 300),
    fare('SAO', 'LIS', '2027-03-10T15:00:00Z', 10, 4000, { at: '2027-03-25T10:00:00Z', hours: 10 }),
    fare('SAO', 'LIS', '2027-03-10T15:00:00Z', 10, 3500, { at: '2027-03-23T10:00:00Z', hours: 10 }), // volta antes de HEL→LIS
    fare('LIS', 'HEL', '2027-03-11T12:00:00Z', 4, 400),
    fare('HEL', 'LIS', '2027-03-24T08:00:00Z', 4, 350),
    fare('SAO', 'MGF', '2027-03-26T06:00:00Z', 1, 250),
    fare('SAO', 'LIS', '2027-03-10T15:00:00Z', 10, 9999), // só ida: não serve como trecho principal de ida e volta
  ];

  it('usa o trecho principal como bilhete de ida e volta', async () => {
    const { itineraries } = await searchItineraries(
      { ...base, tripType: 'roundtrip', returnFrom: '2027-03-24', returnTo: '2027-03-24' },
      sourceOf(fares),
    );
    expect(itineraries).toHaveLength(1);
    const it0 = itineraries[0];
    expect(it0.totalPrice).toBe(300 + 4000 + 400 + 350 + 250);
    expect(it0.tickets).toHaveLength(5);
    expect(it0.tickets.filter((t) => t.kind === 'roundtrip')).toHaveLength(1);
    expect(it0.legs.map((l) => `${l.from}-${l.to}`)).toEqual(['MGF-SAO', 'SAO-LIS', 'LIS-HEL', 'HEL-LIS', 'LIS-SAO', 'SAO-MGF']);
  });
});

describe('falhas de fonte', () => {
  it('propaga o erro quando todas as consultas falham', async () => {
    await expect(
      searchItineraries(base, async () => {
        throw new Error('token inválido');
      }),
    ).rejects.toThrow('token inválido');
  });
});

describe('trechos sem preço na fonte', () => {
  // fonte sem nenhum voo saindo de MGF, como acontece na prática
  const fares = [
    fare('SAO', 'LIS', '2027-03-10T18:00:00-03:00', 10, 2500),
    fare('LIS', 'HEL', '2027-03-12T09:00:00Z', 4, 400),
  ];

  it('mantém o itinerário com o trecho marcado como a conferir', async () => {
    const { itineraries } = await searchItineraries(base, sourceOf(fares));
    expect(itineraries).toHaveLength(1);
    const it0 = itineraries[0];
    expect(it0.totalPrice).toBe(2900);
    expect(it0.unpricedTickets).toBe(1);
    expect(it0.tickets[0].price).toBeNull();
    expect(it0.legs[0]).toMatchObject({ from: 'MGF', to: 'SAO', unpriced: true });
    expect(it0.legs[0].departAt.slice(0, 10)).toBe('2027-03-10'); // voo principal sai às 18h: dá para ir no mesmo dia
    expect(it0.tickets[0].links.length).toBeGreaterThan(0);
  });

  it('sugere a véspera quando o voo principal sai cedo', async () => {
    const early = [fare('SAO', 'LIS', '2027-03-11T06:00:00-03:00', 10, 2500), fares[1]];
    const { itineraries } = await searchItineraries(base, sourceOf(early));
    expect(itineraries[0].legs[0].departAt.slice(0, 10)).toBe('2027-03-10');
  });

  it('preenche o trecho com preço ao vivo quando há resolver', async () => {
    const asked: string[] = [];
    const live = {
      max: 3,
      lookup: async (q: { origin: string; destination: string; date: string }) => {
        asked.push(`${q.origin}-${q.destination}-${q.date}`);
        const leg = (dep: string, arr: string, price: number) => ({
          price, airline: 'AD', originAirport: 'MGF', destinationAirport: 'SAO',
          departLocal: `${q.date}T${dep}:00`, arriveLocal: `${q.date}T${arr}:00`, durationMin: 70, transfers: 0,
          segments: [],
        });
        // o mais barato chega tarde demais para a folga de 4h antes das 18h
        return q.origin === 'MGF' && q.destination === 'SAO' ? [leg('16:00', '17:10', 150), leg('07:00', '08:10', 320)] : [];
      },
    };
    const { itineraries, liveLookups } = await searchItineraries(base, sourceOf(fares), live);
    const via = itineraries.find((i) => i.type === 'via_both')!;
    expect(via.totalPrice).toBe(320 + 2500 + 400);
    expect(via.unpricedTickets).toBe(0);
    expect(via.tickets[0].live).toBe(true);
    expect(asked).toContain('MGF-SAO-2027-03-10');
    expect(asked).toContain('MGF-HEL-2027-03-10'); // referência do bilhete único, sem dado na fonte
    expect(liveLookups).toBe(2);
  });
});

describe('ida e volta com dois bilhetes só de ida no trecho principal', () => {
  const fares = [
    fare('SAO', 'LIS', '2027-03-10T18:00:00-03:00', 10, 2000),
    fare('LIS', 'SAO', '2027-03-08T10:00:00Z', 10, 100), // antes da ida: não pode ser a volta
    fare('LIS', 'SAO', '2027-03-25T10:00:00Z', 10, 1800),
    fare('LIS', 'HEL', '2027-03-12T09:00:00Z', 4, 400),
    fare('HEL', 'LIS', '2027-03-24T08:00:00Z', 4, 350),
  ];

  it('combina ida e volta avulsas quando não há tarifa de ida e volta', async () => {
    const { itineraries } = await searchItineraries(
      { ...base, tripType: 'roundtrip', returnFrom: '2027-03-20', returnTo: '2027-03-26' },
      sourceOf(fares),
    );
    expect(itineraries).toHaveLength(1);
    const it0 = itineraries[0];
    expect(it0.totalPrice).toBe(2000 + 400 + 350 + 1800);
    expect(it0.unpricedTickets).toBe(2); // MGF→SAO e SAO→MGF sem dado
    expect(it0.legs.map((l) => `${l.from}-${l.to}`)).toEqual(['MGF-SAO', 'SAO-LIS', 'LIS-HEL', 'HEL-LIS', 'LIS-SAO', 'SAO-MGF']);
    expect(it0.tickets.every((tk) => tk.kind === 'oneway')).toBe(true);
  });
});
