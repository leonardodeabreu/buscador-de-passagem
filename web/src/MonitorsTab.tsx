import { useCallback, useEffect, useState } from 'react';
import type { Monitor, PricePoint, Status } from '../../shared/types';
import { api } from './api';
import { money } from './format';

const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const shortDate = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const span = (from: string, to?: string) => (to && to !== from ? `${shortDate(from)} – ${shortDate(to)}` : shortDate(from));

function relative(iso: string | null): string {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  if (min < 48 * 60) return `há ${Math.round(min / 60)} h`;
  return `há ${Math.round(min / 1440)} dias`;
}

function nextCheck(m: Monitor, hours: number): string {
  if (!m.active) return 'pausado';
  if (!m.lastRunAt) return 'em instantes';
  const min = Math.round((new Date(m.lastRunAt).getTime() + hours * 3_600_000 - Date.now()) / 60_000);
  if (min <= 5) return 'em instantes';
  return min < 60 ? `em ${min} min` : `em ${Math.round(min / 60)} h`;
}

/** Gráfico de linha do histórico, com mínimo e máximo marcados. */
function Chart({ points, target }: { points: PricePoint[]; target: number | null }) {
  const data = points.filter((p): p is PricePoint & { price: number } => p.price != null);
  if (data.length < 2) {
    return <div className="chart-empty">O gráfico aparece a partir da segunda checagem.</div>;
  }
  const W = 640;
  const H = 130;
  const padX = 8;
  const padTop = 14;
  const padBottom = 22;
  const vals = data.map((p) => p.price);
  let lo = Math.min(...vals, target ?? Infinity);
  let hi = Math.max(...vals);
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const x = (i: number) => padX + (i / (data.length - 1)) * (W - padX * 2);
  const y = (v: number) => padTop + (1 - (v - lo) / (hi - lo)) * (H - padTop - padBottom);
  const line = data.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${H - padBottom} L${x(0)},${H - padBottom} Z`;
  const iMin = vals.indexOf(Math.min(...vals));
  const last = data.length - 1;
  const day = (p: PricePoint) => new Date(p.checkedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Histórico de preço">
      <defs>
        <linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {target != null && target >= lo && target <= hi && (
        <>
          <line x1={padX} x2={W - padX} y1={y(target)} y2={y(target)} className="chart-target" />
          <text x={W - padX} y={y(target) - 4} textAnchor="end" className="chart-label good">
            alvo {money(target)}
          </text>
        </>
      )}
      <path d={area} fill="url(#chart-fill)" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(iMin)} cy={y(vals[iMin])} r="4" className="chart-min" />
      <circle cx={x(last)} cy={y(vals[last])} r="4.5" fill="currentColor" />
      <text x={padX} y={H - 5} className="chart-label">
        {day(data[0])}
      </text>
      <text x={W - padX} y={H - 5} textAnchor="end" className="chart-label">
        {day(data[last])}
      </text>
    </svg>
  );
}

function MonitorCard({ m, intervalHours, reload }: { m: Monitor; intervalHours: number; reload: () => void }) {
  const [points, setPoints] = useState<PricePoint[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [target, setTarget] = useState(m.targetPrice != null ? String(m.targetPrice) : '');
  const [drop, setDrop] = useState(String(m.dropPct));

  useEffect(() => {
    api.history(m.id).then(setPoints).catch(() => {});
  }, [m.id, m.lastRunAt]);

  const run = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await api.runMonitor(m.id);
      setMsg(r.alerted ? 'Alerta enviado no WhatsApp.' : r.alertError ? `O preço caiu, mas o alerta falhou: ${r.alertError}` : 'Checado agora, sem motivo para alerta.');
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const dirty = target !== (m.targetPrice != null ? String(m.targetPrice) : '') || drop !== String(m.dropPct);
  const saveRule = async () => {
    try {
      await api.patchMonitor(m.id, { targetPrice: target ? Number(target) : null, dropPct: Number(drop) || 0 });
      setMsg('Regra de alerta salva.');
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  const prices = points.filter((p) => p.price != null).map((p) => p.price as number);
  const first = prices[0];
  const delta = m.lastPrice != null && first != null && prices.length > 1 ? (m.lastPrice - first) / first : null;
  const p = m.params;
  const toTarget = m.targetPrice != null && m.lastPrice != null ? m.lastPrice - m.targetPrice : null;

  return (
    <article className={`panel monitor ${m.active ? '' : 'paused'}`}>
      <div className="monitor-head">
        <div>
          <h3>
            {p.origin} <i>→</i> {p.destination}
            <span className={`badge ${m.active ? 'good' : 'off'}`}>{m.active ? 'ativo' : 'pausado'}</span>
          </h3>
          <div className="tags">
            <span>{p.tripType === 'roundtrip' ? 'Ida e volta' : 'Só ida'}</span>
            <span>ida {span(p.departFrom, p.departTo)}</span>
            {p.returnFrom && <span>volta {span(p.returnFrom, p.returnTo)}</span>}
            {(p.gateways.length > 0 || p.hubs.length > 0) && (
              <span>
                {p.gateways.length} saída{p.gateways.length === 1 ? '' : 's'} · {p.hubs.length} parada{p.hubs.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>
        <div className="monitor-price">
          <div className="price">{m.lastPrice != null ? money(m.lastPrice) : '—'}</div>
          {delta != null && Math.abs(delta) >= 0.005 && (
            <span className={`delta ${delta < 0 ? 'down' : 'up'}`}>
              {delta < 0 ? '▼' : '▲'} {Math.abs(Math.round(delta * 100))}% desde o início
            </span>
          )}
          {delta != null && Math.abs(delta) < 0.005 && <span className="delta flat">estável desde o início</span>}
        </div>
      </div>

      {m.lastSummary ? <p className="monitor-summary">Melhor opção agora: {m.lastSummary}</p> : <p className="monitor-summary muted">Aguardando a primeira checagem…</p>}

      <Chart points={points} target={m.targetPrice} />

      <dl className="stats">
        <div>
          <dt>Mínimo</dt>
          <dd>{prices.length ? money(Math.min(...prices)) : '—'}</dd>
        </div>
        <div>
          <dt>Máximo</dt>
          <dd>{prices.length ? money(Math.max(...prices)) : '—'}</dd>
        </div>
        <div>
          <dt>Até o alvo</dt>
          <dd>{toTarget == null ? '—' : toTarget <= 0 ? 'atingido' : `faltam ${money(toTarget)}`}</dd>
        </div>
        <div>
          <dt>Checagens</dt>
          <dd>{points.length}</dd>
        </div>
        <div>
          <dt>Última</dt>
          <dd>{relative(m.lastRunAt)}</dd>
        </div>
        <div>
          <dt>Próxima</dt>
          <dd>{nextCheck(m, intervalHours)}</dd>
        </div>
      </dl>

      <div className="monitor-foot">
        <div className="rule">
          <span>Avisar abaixo de</span>
          <input type="number" min={0} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="R$" aria-label="Preço-alvo" />
          <span>ou se cair</span>
          <input type="number" min={0} max={90} value={drop} onChange={(e) => setDrop(e.target.value)} aria-label="Queda percentual" />
          <span>%</span>
          {dirty && (
            <button className="small-btn accent" onClick={saveRule}>
              Salvar
            </button>
          )}
        </div>
        <div className="actions">
          <button className="small-btn" onClick={run} disabled={busy}>
            {busy ? 'Checando…' : 'Checar agora'}
          </button>
          <button className="small-btn" onClick={() => api.patchMonitor(m.id, { active: !m.active }).then(reload)}>
            {m.active ? 'Pausar' : 'Retomar'}
          </button>
          <button
            className="small-btn danger"
            onClick={() => window.confirm(`Excluir o monitor ${p.origin} → ${p.destination} e todo o histórico dele?`) && api.deleteMonitor(m.id).then(reload)}
          >
            Excluir
          </button>
        </div>
      </div>
      {msg && <div className="monitor-msg">{msg}</div>}
    </article>
  );
}

export function MonitorsTab({ status }: { status: Status | null }) {
  const [monitors, setMonitors] = useState<Monitor[] | null>(null);
  const reload = useCallback(() => {
    api.monitors().then(setMonitors).catch(() => setMonitors([]));
  }, []);
  useEffect(() => {
    reload();
    const id = window.setInterval(reload, 30_000);
    return () => window.clearInterval(id);
  }, [reload]);

  const interval = status?.monitorIntervalHours ?? 6;
  const active = monitors?.filter((m) => m.active).length ?? 0;

  return (
    <>
      <div className="monitors-top">
        <div>
          <h2>Monitores de preço</h2>
          <p className="muted">
            {monitors == null
              ? 'Carregando…'
              : monitors.length === 0
                ? 'Nenhuma busca monitorada.'
                : `${active} ativo${active === 1 ? '' : 's'} de ${monitors.length}, checado${active === 1 ? '' : 's'} a cada ${interval}h enquanto a plataforma estiver no ar.`}
          </p>
        </div>
        {status && (
          <span className={`badge ${status.whatsapp.configured ? 'good' : 'pending'}`}>
            {status.whatsapp.configured ? 'WhatsApp conectado' : 'WhatsApp não configurado'}
          </span>
        )}
      </div>

      {status && !status.whatsapp.configured && (
        <div className="warn">Sem WhatsApp configurado, os monitores registram o histórico, mas não enviam alerta. Veja a aba Configuração.</div>
      )}

      {monitors?.length === 0 && (
        <div className="panel empty-state">
          <div className="empty-icon">🔔</div>
          <h3>Acompanhe um preço</h3>
          <p className="muted">Faça uma busca na aba Buscar e clique em “Monitorar esta busca”. O preço é checado sozinho e você recebe um aviso quando cair.</p>
        </div>
      )}

      {monitors?.map((m) => <MonitorCard key={m.id} m={m} intervalHours={interval} reload={reload} />)}
    </>
  );
}
