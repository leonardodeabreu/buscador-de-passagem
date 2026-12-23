import { useEffect, useMemo, useState } from 'react';
import { HUBS, HUB_BY_CODE, REGION_LABEL, regionForCountry, suggestBreakpoints } from '../../shared/hubs';
import type { Itinerary, Place, Region, SearchParams, SearchResult, Status, StopoverOn, TripType } from '../../shared/types';
import { api } from './api';
import { airlineName, duration, money, todayPlus } from './format';
import { DateField } from './DateField';
import { PlaceInput } from './PlaceInput';
import { ResultCard } from './ResultCard';

type Sort = 'price' | 'duration' | 'tickets';
const TYPES: [Itinerary['type'], string][] = [
  ['direct', 'Rota direta'],
  ['via_gateway', 'Saindo de outra cidade'],
  ['via_hub', 'Com parada'],
  ['via_both', 'Outra saída + parada'],
];

function Chips(props: { codes: string[]; selected: string[]; onToggle: (code: string) => void }) {
  return (
    <div className="chips">
      {props.codes.map((c) => (
        <button
          key={c}
          type="button"
          className={`chip ${props.selected.includes(c) ? 'on' : ''}`}
          onClick={() => props.onToggle(c)}
          title={HUB_BY_CODE[c]?.country}
        >
          {HUB_BY_CODE[c]?.city ?? c}
        </button>
      ))}
    </div>
  );
}

export function SearchTab({ status, onMonitorCreated }: { status: Status | null; onMonitorCreated: () => void }) {
  const [origin, setOrigin] = useState<Place | null>({ code: 'MGF', name: 'Maringá', countryCode: 'BR', type: 'city' });
  const [destination, setDestination] = useState<Place | null>({ code: 'HEL', name: 'Helsinque', countryCode: 'FI', type: 'city' });
  const [tripType, setTripType] = useState<TripType>('roundtrip');
  const [flexible, setFlexible] = useState(false);
  const [departFrom, setDepartFrom] = useState(todayPlus(60));
  const [departTo, setDepartTo] = useState(todayPlus(67));
  const [returnFrom, setReturnFrom] = useState(todayPlus(75));
  const [returnTo, setReturnTo] = useState(todayPlus(82));
  const [gateways, setGateways] = useState<string[]>(['SAO', 'RIO', 'CWB']);
  const [hubs, setHubs] = useState<string[]>(suggestBreakpoints('BR', 'FI').hubs);
  const [hubRegion, setHubRegion] = useState<Region>('europa');
  const [stopMin, setStopMin] = useState(0);
  const [stopMax, setStopMax] = useState(2);
  const [stopoverOn, setStopoverOn] = useState<StopoverOn>('outbound');
  const [minConn, setMinConn] = useState(4);

  const [result, setResult] = useState<SearchResult | null>(null);
  const [lastParams, setLastParams] = useState<SearchParams | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // filtros dos resultados
  const [sort, setSort] = useState<Sort>('price');
  const [types, setTypes] = useState<Itinerary['type'][]>(TYPES.map((t) => t[0]));
  const [maxPrice, setMaxPrice] = useState('');
  const [maxHours, setMaxHours] = useState('');
  const [maxTransfers, setMaxTransfers] = useState('');
  const [stopCountry, setStopCountry] = useState('');
  const [hiddenAirlines, setHiddenAirlines] = useState<string[]>([]);
  const [completeOnly, setCompleteOnly] = useState(false);

  // monitor
  const [target, setTarget] = useState('');
  const [dropPct, setDropPct] = useState('10');
  const [monitorMsg, setMonitorMsg] = useState('');

  // ao trocar origem/destino, sugere os pontos de quebra da região
  const pairKey = `${origin?.code}|${origin?.countryCode}|${destination?.code}|${destination?.countryCode}`;
  const [seenPair, setSeenPair] = useState(pairKey);
  useEffect(() => {
    if (pairKey === seenPair) return;
    setSeenPair(pairKey);
    if (!origin?.countryCode || !destination?.countryCode) return;
    const s = suggestBreakpoints(origin.countryCode, destination.countryCode);
    setGateways(s.gateways);
    setHubs(s.hubs);
    const r = regionForCountry(destination.countryCode);
    if (r) setHubRegion(r);
  }, [pairKey, seenPair, origin, destination]);

  const originRegion = regionForCountry(origin?.countryCode) ?? 'brasil';
  const gatewayCodes = HUBS.filter((h) => h.region === originRegion && h.code !== origin?.code).map((h) => h.code);
  const hubCodes = HUBS.filter((h) => h.region === hubRegion && h.code !== destination?.code).map((h) => h.code);
  const toggle = (list: string[], set: (v: string[]) => void) => (code: string) =>
    set(list.includes(code) ? list.filter((c) => c !== code) : [...list, code]);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!origin || !destination) return setError('Escolha origem e destino.');
    const params: SearchParams = {
      origin: origin.code,
      destination: destination.code,
      tripType,
      departFrom,
      departTo: flexible && departTo > departFrom ? departTo : departFrom,
      returnFrom: tripType === 'roundtrip' ? returnFrom : undefined,
      returnTo: tripType === 'roundtrip' ? (flexible && returnTo > returnFrom ? returnTo : returnFrom) : undefined,
      gateways,
      hubs,
      stopMinDays: stopMin,
      stopMaxDays: Math.max(stopMin, stopMax),
      stopoverOn,
      minConnectionHours: minConn,
      currency: 'BRL',
    };
    setLoading(true);
    setError('');
    setMonitorMsg('');
    try {
      setResult(await api.search(params));
      setLastParams(params);
      setHiddenAirlines([]);
      setStopCountry('');
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const all = result?.itineraries ?? [];
  const airlines = useMemo(() => [...new Set(all.flatMap((i) => i.airlines))].sort(), [all]);
  const countries = useMemo(
    () => [...new Set(all.flatMap((i) => i.via.map((v) => HUB_BY_CODE[v]?.country)).filter((c): c is string => Boolean(c)))].sort(),
    [all],
  );

  const shown = useMemo(() => {
    const list = all.filter(
      (i) =>
        types.includes(i.type) &&
        (!completeOnly || i.unpricedTickets === 0) &&
        (!maxPrice || i.totalPrice <= Number(maxPrice)) &&
        (!maxHours || i.outboundElapsedMin <= Number(maxHours) * 60) &&
        (maxTransfers === '' || i.totalTransfers <= Number(maxTransfers)) &&
        (!stopCountry || i.via.some((v) => HUB_BY_CODE[v]?.country === stopCountry)) &&
        !i.airlines.some((a) => hiddenAirlines.includes(a)),
    );
    const key: Record<Sort, (i: Itinerary) => number> = {
      price: (i) => i.totalPrice,
      duration: (i) => i.outboundElapsedMin,
      tickets: (i) => i.tickets.length * 1e7 + i.totalPrice,
    };
    return [...list].sort((a, b) => key[sort](a) - key[sort](b));
  }, [all, types, completeOnly, maxPrice, maxHours, maxTransfers, stopCountry, hiddenAirlines, sort]);

  // comparações de preço só valem entre itinerários com preço completo
  const complete = all.filter((i) => i.unpricedTickets === 0);
  const partialCount = all.length - complete.length;
  const cheapestId = complete[0]?.id;
  const bestSingle = complete.find((i) => i.type === 'direct');

  const createMonitor = async () => {
    if (!lastParams) return;
    try {
      await api.createMonitor({
        name: `${lastParams.origin} → ${lastParams.destination} (${lastParams.departFrom.slice(8)}/${lastParams.departFrom.slice(5, 7)})`,
        params: lastParams,
        targetPrice: target ? Number(target) : null,
        dropPct: Number(dropPct) || 0,
      });
      setMonitorMsg('Monitor criado. A primeira checagem já está rodando.');
      onMonitorCreated();
    } catch (err) {
      setMonitorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <form className="panel form" onSubmit={search}>
        <div className="segmented">
          {(
            [
              ['roundtrip', 'Ida e volta'],
              ['oneway', 'Só ida'],
            ] as [TripType, string][]
          ).map(([v, label]) => (
            <button key={v} type="button" className={tripType === v ? 'on' : ''} aria-pressed={tripType === v} onClick={() => setTripType(v)}>
              {label}
            </button>
          ))}
        </div>

        <div className="row places">
          <PlaceInput label="De" value={origin} onChange={setOrigin} />
          <button
            type="button"
            className="swap"
            title="Inverter origem e destino"
            aria-label="Inverter origem e destino"
            onClick={() => {
              setOrigin(destination);
              setDestination(origin);
            }}
          >
            ⇄
          </button>
          <PlaceInput label="Para" value={destination} onChange={setDestination} />
        </div>

        <div className="row">
          <DateField
            label={flexible ? 'Ida entre' : 'Ida'}
            from={departFrom}
            to={departTo}
            range={flexible}
            onChange={(f, t) => {
              setDepartFrom(f);
              setDepartTo(t);
              // a volta nunca fica antes da ida
              if (returnFrom < f) {
                setReturnFrom(f);
                setReturnTo(f);
              }
            }}
          />
          {tripType === 'roundtrip' && (
            <DateField
              label={flexible ? 'Volta entre' : 'Volta'}
              from={returnFrom}
              to={returnTo}
              range={flexible}
              min={departFrom}
              onChange={(f, t) => {
                setReturnFrom(f);
                setReturnTo(t);
              }}
            />
          )}
          <label className="check">
            <input type="checkbox" checked={flexible} onChange={(e) => setFlexible(e.target.checked)} />
            Datas flexíveis
          </label>
          <button className="primary" disabled={loading}>
            {loading ? 'Buscando…' : 'Buscar passagens'}
          </button>
        </div>

        <details className="advanced">
          <summary>
            Rotas alternativas e paradas
            <small>
              {gateways.length} cidade{gateways.length === 1 ? '' : 's'} de saída · {hubs.length} parada{hubs.length === 1 ? '' : 's'} possíve
              {hubs.length === 1 ? 'l' : 'is'} · parada de {stopMin} a {Math.max(stopMin, stopMax)} dia{Math.max(stopMin, stopMax) === 1 ? '' : 's'}
            </small>
          </summary>
        <fieldset>
          <legend>Sair também de (voo avulso até lá)</legend>
          <Chips codes={gatewayCodes} selected={gateways} onToggle={toggle(gateways, setGateways)} />
        </fieldset>

        <fieldset>
          <legend>
            Parar em (bilhetes separados){' '}
            <select value={hubRegion} onChange={(e) => setHubRegion(e.target.value as Region)}>
              {(Object.keys(REGION_LABEL) as Region[]).map((r) => (
                <option key={r} value={r}>
                  {REGION_LABEL[r]}
                </option>
              ))}
            </select>
            <button type="button" className="link" onClick={() => setHubs([...new Set([...hubs, ...hubCodes])])}>
              todas
            </button>
            <button type="button" className="link" onClick={() => setHubs(hubs.filter((h) => !hubCodes.includes(h)))}>
              nenhuma
            </button>
          </legend>
          <Chips codes={hubCodes} selected={hubs} onToggle={toggle(hubs, setHubs)} />
        </fieldset>

        <div className="row">
          <label className="field tiny">
            <span>Parada mín. (dias)</span>
            <input type="number" min={0} max={30} value={stopMin} onChange={(e) => setStopMin(Number(e.target.value))} />
          </label>
          <label className="field tiny">
            <span>Parada máx. (dias)</span>
            <input type="number" min={0} max={30} value={stopMax} onChange={(e) => setStopMax(Number(e.target.value))} />
          </label>
          {tripType === 'roundtrip' && (
            <label className="field narrow">
              <span>Parada de dias na</span>
              <select value={stopoverOn} onChange={(e) => setStopoverOn(e.target.value as StopoverOn)}>
                <option value="outbound">Ida</option>
                <option value="return">Volta</option>
                <option value="both">Ida e volta</option>
              </select>
            </label>
          )}
          <label className="field tiny">
            <span>Folga mín. (horas)</span>
            <input type="number" min={1} max={24} value={minConn} onChange={(e) => setMinConn(Number(e.target.value))} />
          </label>
        </div>
        </details>
      </form>

      {error && <div className="error">{error}</div>}

      {loading && (
        <div className="loading">
          <span className="spinner" /> Consultando rotas diretas, cidades de saída e paradas…
        </div>
      )}

      {!result && !loading && !error && (
        <div className="empty">
          <h3>Como funciona</h3>
          <ul>
            <li>Compara a rota direta com combinações de bilhetes separados, saindo de outras cidades e parando no caminho.</li>
            <li>Cada bilhete traz links para comprar no Google Flights, Skyscanner e Kayak.</li>
            <li>Depois da busca, use “Monitorar esta busca” para receber alerta de queda de preço no WhatsApp.</li>
          </ul>
        </div>
      )}

      {result && !loading && (
        <>
          <div className="panel filters">
            <div className="row">
              <strong>
                {shown.length} de {all.length} opções
              </strong>
              {bestSingle && cheapestId !== bestSingle.id && complete[0] && (
                <span className="saving">
                  Combinando bilhetes: {money(complete[0].totalPrice)} contra {money(bestSingle.totalPrice)} na rota direta (
                  {Math.round((1 - complete[0].totalPrice / bestSingle.totalPrice) * 100)}% menos)
                </span>
              )}
              <small className="muted">
                {result.meta.routesQueried} consultas em {(result.meta.tookMs / 1000).toFixed(1)}s
                {result.meta.liveLookups > 0 && ` · ${result.meta.liveLookups} ao vivo`}
                {result.meta.failures > 0 && ` · ${result.meta.failures} falharam`}
              </small>
            </div>
            <div className="row">
              <label className="field narrow">
                <span>Ordenar por</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="price">Menor preço</option>
                  <option value="duration">Ida mais rápida</option>
                  <option value="tickets">Menos bilhetes</option>
                </select>
              </label>
              <label className="field tiny">
                <span>Preço máx.</span>
                <input type="number" min={0} value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder="R$" />
              </label>
              <label className="field tiny">
                <span>Ida máx. (horas)</span>
                <input type="number" min={0} value={maxHours} onChange={(e) => setMaxHours(e.target.value)} />
              </label>
              <label className="field tiny">
                <span>Escalas máx.</span>
                <input type="number" min={0} value={maxTransfers} onChange={(e) => setMaxTransfers(e.target.value)} />
              </label>
              <label className="field narrow">
                <span>País da parada</span>
                <select value={stopCountry} onChange={(e) => setStopCountry(e.target.value)}>
                  <option value="">Todos</option>
                  {countries.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            {partialCount > 0 && (
              <div className="warn inline">
                {partialCount} opç{partialCount > 1 ? 'ões têm' : 'ão tem'} preço parcial: a fonte não tem tarifa para algum trecho (em geral o voo
                até a cidade de saída). O valor mostrado não inclui esse trecho
                {status?.serpapi.configured ? '; as melhores combinações já foram consultadas ao vivo.' : '; com a chave da SerpApi ele é consultado ao vivo.'}
              </div>
            )}
            <div className="row wrap">
              <label className="check">
                <input type="checkbox" checked={completeOnly} onChange={(e) => setCompleteOnly(e.target.checked)} />
                Só preço completo
              </label>
              {TYPES.map(([t, label]) => (
                <label key={t} className="check">
                  <input type="checkbox" checked={types.includes(t)} onChange={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])} />
                  {label}
                </label>
              ))}
            </div>
            <div className="row wrap">
              <span className="muted">Companhias:</span>
              {airlines.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`chip ${hiddenAirlines.includes(a) ? '' : 'on'}`}
                  onClick={() => setHiddenAirlines(hiddenAirlines.includes(a) ? hiddenAirlines.filter((x) => x !== a) : [...hiddenAirlines, a])}
                >
                  {airlineName(a)}
                </button>
              ))}
            </div>
            <div className="row monitor-row">
              <span>Avisar no WhatsApp quando ficar abaixo de</span>
              <input type="number" min={0} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={complete[0] ? String(Math.round(complete[0].totalPrice * 0.9)) : 'R$'} />
              <span>ou cair</span>
              <input type="number" min={0} max={90} value={dropPct} onChange={(e) => setDropPct(e.target.value)} />
              <span>%</span>
              <button type="button" onClick={createMonitor}>
                Monitorar esta busca
              </button>
              {monitorMsg && <small>{monitorMsg}</small>}
            </div>
          </div>

          {result.meta.liveFallback && (
            <div className="warn">
              A fonte de preços em cache não tem nenhuma tarifa para essa janela de datas (é comum em viagens a mais de 4 ou 5 meses). O que aparece
              abaixo é só o bilhete direto para o <b>primeiro dia de ida{lastParams?.tripType === 'roundtrip' ? ' e de volta' : ''}</b>, consultado agora
              no Google Flights. Para ver outros dias, busque com datas fixas.
            </div>
          )}
          {all.length === 0 && (
            <div className="panel">
              <b>Nenhuma tarifa encontrada para essas datas.</b>
              <p className="muted">
                {result.meta.demo
                  ? 'Tente outras datas ou mais cidades de saída e de parada.'
                  : 'A fonte gratuita só guarda preços que outras pessoas pesquisaram nas últimas 48 horas, então viagens distantes (mais de 4 ou 5 meses) costumam vir vazias.'}
              </p>
              {!result.meta.demo && (
                <ul className="muted">
                  <li>Com datas fixas (desmarque “Datas flexíveis”), a plataforma consulta o Google Flights ao vivo.</li>
                  <li>Datas mais próximas, até uns 3 ou 4 meses à frente, têm bem mais dados.</li>
                  {!status?.serpapi.configured && <li>Sem a chave da SerpApi não há consulta ao vivo.</li>}
                </ul>
              )}
            </div>
          )}
          {shown.map((it) => (
            <ResultCard key={it.id} it={it} canLive={Boolean(status?.serpapi.configured)} cheapest={it.id === cheapestId} />
          ))}
          {shown.length > 0 && (
            <p className="muted small">
              Tempo total de ida da opção mais rápida: {duration(Math.min(...shown.map((i) => i.outboundElapsedMin)))}. Os preços vêm de cache
              de buscas recentes e podem ter mudado; confirme no site de compra.
            </p>
          )}
        </>
      )}
    </>
  );
}
