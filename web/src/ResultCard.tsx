import { useState } from 'react';
import type { Itinerary, Leg, LiveResult, Segment, Ticket } from '../../shared/types';
import { api } from './api';
import { airlineName, cityName, dayLabel, duration, money, stay, timeLabel } from './format';

const TYPE_LABEL: Record<Itinerary['type'], string> = {
  direct: 'Rota direta',
  via_gateway: 'Saindo de outra cidade',
  via_hub: 'Com parada',
  via_both: 'Outra saída + parada',
};

/** Lista os voos de um bilhete: horário e aeroporto de saída e chegada, duração e espera em cada escala. */
function Segments({ segments }: { segments: Segment[] }) {
  const d0 = segments[0].departLocal.slice(0, 10);
  const plus = (iso: string) => {
    const days = Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${d0}T00:00:00Z`)) / 86_400_000);
    return days > 0 ? <sup>+{days}</sup> : null;
  };
  return (
    <ol className="segments">
      {segments.map((s, i) => (
        <li key={i}>
          <div className="seg">
            <span className="seg-times">
              {s.departLocal.slice(11, 16)}
              {plus(s.departLocal)} → {s.arriveLocal.slice(11, 16)}
              {plus(s.arriveLocal)}
            </span>
            <span className="seg-route">
              <b>{s.from}</b> → <b>{s.to}</b>
              {(s.fromName || s.toName) && (
                <small>
                  {s.fromName ?? s.from} → {s.toName ?? s.to}
                </small>
              )}
            </span>
            <span className="seg-info">
              {s.durationMin > 0 && `${duration(s.durationMin)} de voo · `}
              {airlineName(s.airline)}
              {s.flightNumber ? ` ${s.flightNumber}` : ''}
            </span>
          </div>
          {i < segments.length - 1 && (
            <div className="seg-layover">
              Escala em {s.to}
              {s.layoverAfterMin ? `: ${duration(s.layoverAfterMin)} de espera` : ''}
              {segments[i + 1].from !== s.to && ` · troca para ${segments[i + 1].from}`}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

function LegRow({ leg, canLive }: { leg: Leg; canLive: boolean }) {
  return (
    <>
    <div className="leg">
      <span className="leg-date">{dayLabel(leg.departAt)}</span>
      <span className="leg-time">{leg.timeUnknown ? '—' : timeLabel(leg.departAt)}</span>
      <span className="leg-route">
        <b>{leg.fromAirport}</b> → <b>{leg.toAirport}</b>
        <small>
          {cityName(leg.from)} → {cityName(leg.to)}
        </small>
      </span>
      <span className="leg-info">
        {leg.unpriced ? (
          <em className="pending">sem preço na fonte: data sugerida, confira voo e preço nos links</em>
        ) : leg.timeUnknown ? (
          <>{airlineName(leg.airline)} · horário da volta no site de compra</>
        ) : (
          <>
            {airlineName(leg.airline)}
            {leg.flightNumber ? ` ${leg.flightNumber}` : ''} · {duration(leg.durationMin)} ·{' '}
            {leg.transfers === 0 ? 'direto' : `${leg.transfers} escala${leg.transfers > 1 ? 's' : ''}`}
          </>
        )}
      </span>
      <span className="leg-ticket">bilhete {leg.ticket + 1}</span>
    </div>
    {leg.segments && leg.segments.length > 0 ? (
      <>
        <Segments segments={leg.segments} />
        {leg.segmentsApprox && (
          <div className="seg-missing">
            Exemplo de volta nesta data (opção mais barata só de ida no Google Flights). O voo exato da volta deste bilhete aparece no site de compra.
          </div>
        )}
      </>
    ) : (
      !leg.unpriced &&
      (leg.transfers > 0 || leg.timeUnknown) && (
        <div className="seg-missing">
          {leg.timeUnknown ? 'Voos da volta' : `Aeroportos das ${leg.transfers > 1 ? `${leg.transfers} escalas` : 'escala'}`} não informados pela fonte de preços.
          {canLive ? ` Use “Detalhar voos ao vivo” no bilhete ${leg.ticket + 1} para ver cada voo.` : ' Abra um dos links do bilhete para ver cada voo.'}
        </div>
      )
    )}
    </>
  );
}

function TicketRow({ ticket, index, currency, canLive }: { ticket: Ticket; index: number; currency: string; canLive: boolean }) {
  const [live, setLive] = useState<LiveResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const check = async () => {
    setLoading(true);
    setError('');
    try {
      setLive(await api.live({ origin: ticket.originAirport, destination: ticket.destinationAirport, date: ticket.departDate, returnDate: ticket.returnDate }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ticket">
      <div className="ticket-head">
        <span className="ticket-n">{index + 1}</span>
        <span className="ticket-desc">
          <b>
            {ticket.originAirport} {ticket.kind === 'roundtrip' ? '⇄' : '→'} {ticket.destinationAirport}
          </b>{' '}
          {ticket.departDate.slice(8)}/{ticket.departDate.slice(5, 7)}
          {ticket.returnDate ? ` a ${ticket.returnDate.slice(8)}/${ticket.returnDate.slice(5, 7)}` : ''}
          {ticket.airline ? ` · ${airlineName(ticket.airline)}` : ''} · {ticket.kind === 'roundtrip' ? 'ida e volta' : 'só ida'}
          {ticket.live && <span className="badge good"> Google Flights agora</span>}
        </span>
        <span className={`ticket-price ${ticket.price == null ? 'pending' : ''}`}>
          {ticket.price == null ? 'a conferir' : money(ticket.price, currency)}
        </span>
      </div>
      <div className="ticket-links">
        <span>Comprar em:</span>
        {ticket.links.map((l) => (
          <a key={l.label} href={l.url} target="_blank" rel="noreferrer">
            {l.label} ↗
          </a>
        ))}
        {canLive && (
          <button className="link" onClick={check} disabled={loading}>
            {loading ? 'Consultando…' : 'Detalhar voos ao vivo'}
          </button>
        )}
      </div>
      {error && <div className="error small">{error}</div>}
      {live && (
        <div className="live">
          {live.options.length === 0 && <span>Nenhuma opção ao vivo encontrada para esta data.</span>}
          {live.options.slice(0, 4).map((o, i) => (
            <details key={i} className="live-option" open={i === 0}>
              <summary>
                <b>{money(o.price, currency)}</b> · {o.airlines.join(', ')} · {duration(o.durationMin)} ·{' '}
                {o.stops === 0 ? 'direto' : `${o.stops} escala${o.stops > 1 ? 's' : ''}`} · sai {o.departTime.slice(11)}
              </summary>
              {ticket.kind === 'roundtrip' && <h5>Ida</h5>}
              <Segments segments={o.segments} />
              {o.returnSegments && (
                <>
                  <h5>{o.returnApprox ? 'Volta (exemplo nesta data; o voo exato aparece no site de compra)' : 'Volta'}</h5>
                  <Segments segments={o.returnSegments} />
                </>
              )}
              {ticket.kind === 'roundtrip' && !o.returnSegments && <small className="muted">Volta detalhada só na opção mais barata; veja as demais no Google Flights.</small>}
            </details>
          ))}
          <small>
            Google Flights agora ({live.used}/{live.limit} buscas do mês)
            {live.url && (
              <>
                {' · '}
                <a href={live.url} target="_blank" rel="noreferrer">
                  abrir ↗
                </a>
              </>
            )}
          </small>
        </div>
      )}
    </div>
  );
}

export function ResultCard({ it, canLive, cheapest }: { it: Itinerary; canLive: boolean; cheapest: boolean }) {
  const [open, setOpen] = useState(false);
  const outbound = it.legs.filter((l) => l.direction === 'outbound');
  const back = it.legs.filter((l) => l.direction === 'return');
  const first = outbound[0];
  const last = outbound[outbound.length - 1];

  const section = (title: string, legs: Leg[]) => {
    return (
      <div className="section">
        <h4>{title}</h4>
        {legs.map((leg, i) => {
          const stop = it.stopovers.find((s) => s.beforeLeg === it.legs.indexOf(leg));
          return (
            <div key={i}>
              {stop && (
                <div className={`stop ${stop.hours >= 20 ? 'long' : ''}`}>
                  {stop.hours >= 20 ? 'Parada' : 'Conexão por conta própria'} em {cityName(stop.city)}: {stay(stop.hours)}
                  {stop.airportChange && ' · troca de aeroporto'}
                </div>
              )}
                <LegRow leg={leg} canLive={canLive} />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <article className={`card ${cheapest ? 'best' : ''}`}>
      <button className="card-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div className="price">
          {money(it.totalPrice, it.currency)}
          {it.unpricedTickets > 0 && (
            <span className="badge pending">
              + {it.unpricedTickets} trecho{it.unpricedTickets > 1 ? 's' : ''} a conferir
            </span>
          )}
          {cheapest && <span className="badge good">mais barata</span>}
        </div>
        <div className="summary">
          <div className="route">
            {[first.from, ...outbound.map((l) => l.to)].map((c, i) => (
              <span key={i}>
                {i > 0 && <i> → </i>}
                {c}
              </span>
            ))}
          </div>
          <div className="meta">
            <span className={`badge t-${it.type}`}>{TYPE_LABEL[it.type]}</span>
            <span>
              {dayLabel(first.departAt)}
              {back.length > 0 && ` – ${dayLabel(back[0].departAt)}`}
            </span>
            {it.unpricedTickets === 0 && it.outboundElapsedMin > 0 && <span>ida em {duration(it.outboundElapsedMin)}</span>}
            <span>
              {it.tickets.length} bilhete{it.tickets.length > 1 ? 's' : ''}
            </span>
            <span>{it.airlines.map(airlineName).join(', ')}</span>
          </div>
        </div>
        <span className="chev">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="card-body">
          {section(
            it.unpricedTickets === 0 && it.outboundElapsedMin > 0
              ? `Ida · chegada em ${cityName(last.to)} ${duration(it.outboundElapsedMin)} depois da partida`
              : 'Ida',
            outbound,
          )}
          {back.length > 0 && section('Volta', back)}
          <div className="section">
            <h4>Bilhetes para comprar ({it.tickets.length})</h4>
            {it.tickets.map((t, i) => (
              <TicketRow key={i} ticket={t} index={i} currency={it.currency} canLive={canLive} />
            ))}
          </div>
          {it.warnings.map((w) => (
            <div key={w} className="warn">
              ⚠ {w}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
