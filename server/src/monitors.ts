import type { Itinerary, Monitor, PricePoint, SearchParams } from '../../shared/types';
import { config } from './config';
import { db } from './db';
import { searchItineraries } from './engine';
import { sendWhatsApp, whatsappConfigured } from './notify';
import { isDemo, makeSource } from './providers';
import { makeLive } from './providers/serpapi';

interface Row {
  id: number;
  name: string;
  params: string;
  target_price: number | null;
  drop_pct: number;
  active: number;
  created_at: string;
  last_run_at: string | null;
  last_price: number | null;
  last_summary: string | null;
  last_alert_price: number | null;
}

const toMonitor = (r: Row): Monitor => ({
  id: r.id,
  name: r.name,
  params: JSON.parse(r.params),
  targetPrice: r.target_price,
  dropPct: r.drop_pct,
  active: Boolean(r.active),
  createdAt: r.created_at,
  lastRunAt: r.last_run_at,
  lastPrice: r.last_price,
  lastSummary: r.last_summary,
});

const getRow = (id: number) => db.prepare('SELECT * FROM monitors WHERE id = ?').get(id) as Row | undefined;

export const listMonitors = (): Monitor[] =>
  (db.prepare('SELECT * FROM monitors ORDER BY id DESC').all() as Row[]).map(toMonitor);

export function createMonitor(input: { name: string; params: SearchParams; targetPrice: number | null; dropPct: number }): Monitor {
  const info = db
    .prepare('INSERT INTO monitors (name, params, target_price, drop_pct, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(input.name, JSON.stringify(input.params), input.targetPrice, input.dropPct, new Date().toISOString());
  return toMonitor(getRow(Number(info.lastInsertRowid))!);
}

export function updateMonitor(id: number, patch: { active?: boolean; targetPrice?: number | null; dropPct?: number }): Monitor | null {
  const row = getRow(id);
  if (!row) return null;
  db.prepare('UPDATE monitors SET active = ?, target_price = ?, drop_pct = ? WHERE id = ?').run(
    patch.active === undefined ? row.active : Number(patch.active),
    patch.targetPrice === undefined ? row.target_price : patch.targetPrice,
    patch.dropPct ?? row.drop_pct,
    id,
  );
  return toMonitor(getRow(id)!);
}

export const deleteMonitor = (id: number) => db.prepare('DELETE FROM monitors WHERE id = ?').run(id).changes > 0;

export const history = (id: number): PricePoint[] =>
  (
    db.prepare('SELECT checked_at, price, summary FROM price_history WHERE monitor_id = ? ORDER BY checked_at').all(id) as {
      checked_at: string;
      price: number | null;
      summary: string | null;
    }[]
  ).map((r) => ({ checkedAt: r.checked_at, price: r.price, summary: r.summary }));

const money = (v: number, currency: string) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(v);

function summarize(it: Itinerary): string {
  const route = [it.legs[0].from, ...it.legs.filter((l) => l.direction === 'outbound').map((l) => l.to)].join(' → ');
  const back = it.legs.find((l) => l.direction === 'return');
  const partial = it.unpricedTickets > 0 ? ` (preço parcial: ${it.unpricedTickets} trecho(s) a conferir)` : '';
  return `${route}, ida ${it.legs[0].departAt.slice(0, 10)}${back ? `, volta ${back.departAt.slice(0, 10)}` : ''}, ${it.tickets.length} bilhete(s), ${it.airlines.join('/')}${partial}`;
}

function alertText(m: Monitor, it: Itinerary, prev: number | null, reason: string): string {
  const lines = [
    `✈️ *${m.name}*: ${money(it.totalPrice, it.currency)}`,
    reason,
    prev != null ? `Antes: ${money(prev, it.currency)}` : '',
    summarize(it),
    '',
    ...it.tickets.map((t) => `• ${t.origin}→${t.destination} ${t.departDate}${t.returnDate ? ` / ${t.returnDate}` : ''} ${t.price == null ? 'a conferir' : money(t.price, it.currency)}\n${t.links[0]?.url ?? ''}`),
    '',
    isDemo ? '(modo demonstração: preços fictícios)' : '',
    config.publicUrl,
  ];
  return lines.filter((l, i) => l !== '' || lines[i - 1] !== '').join('\n');
}

/** Roda uma checagem: busca, grava histórico e avisa se o preço caiu. */
export async function runMonitor(id: number): Promise<{ price: number | null; alerted: boolean; alertError?: string }> {
  const row = getRow(id);
  if (!row) throw new Error('Monitor não encontrado');
  const m = toMonitor(row);
  const now = new Date().toISOString();

  // cache curto: a checagem precisa de dados mais frescos que a busca manual
  // no máximo 2 consultas ao vivo por checagem (com cache de 24h), para não estourar a cota mensal
  const { itineraries } = await searchItineraries(m.params, makeSource(Math.min(60, config.cacheTtlMin)), isDemo ? undefined : makeLive(2));
  // acompanha a opção mais barata com preço completo; só usa uma parcial se não houver nenhuma completa
  const best = itineraries.find((i) => i.unpricedTickets === 0) ?? itineraries[0] ?? null;
  const price = best?.totalPrice ?? null;
  const summary = best ? summarize(best) : null;

  db.prepare('INSERT INTO price_history (monitor_id, checked_at, price, summary) VALUES (?, ?, ?, ?)').run(id, now, price, summary);

  let reason = '';
  if (best && price != null) {
    const prev = row.last_price;
    const hitTarget = m.targetPrice != null && price <= m.targetPrice && (row.last_alert_price == null || price < row.last_alert_price);
    const dropped = prev != null && m.dropPct > 0 && price <= prev * (1 - m.dropPct / 100);
    if (hitTarget) reason = `Abaixo do seu alvo de ${money(m.targetPrice!, best.currency)}`;
    else if (dropped) reason = `Caiu ${Math.round((1 - price / prev!) * 100)}% desde a última checagem`;
  }

  let alerted = false;
  let alertError: string | undefined;
  if (reason && best) {
    if (!whatsappConfigured()) alertError = 'WhatsApp não configurado';
    else {
      try {
        await sendWhatsApp(alertText(m, best, row.last_price, reason));
        alerted = true;
      } catch (e) {
        alertError = e instanceof Error ? e.message : String(e);
        console.error(`[monitor ${id}] falha ao enviar WhatsApp:`, alertError);
      }
    }
  }

  db.prepare('UPDATE monitors SET last_run_at = ?, last_price = ?, last_summary = ?, last_alert_price = ? WHERE id = ?').run(
    now,
    price,
    summary,
    alerted ? price : row.last_alert_price,
    id,
  );
  return { price, alerted, alertError };
}

let busy = false;
async function tick(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const cutoff = new Date(Date.now() - config.monitorIntervalHours * 3_600_000).toISOString();
    const due = db
      .prepare('SELECT id FROM monitors WHERE active = 1 AND (last_run_at IS NULL OR last_run_at < ?)')
      .all(cutoff) as { id: number }[];
    for (const { id } of due) {
      try {
        const r = await runMonitor(id);
        console.log(`[monitor ${id}] preço ${r.price ?? 'sem resultado'}${r.alerted ? ' (alerta enviado)' : ''}`);
      } catch (e) {
        console.error(`[monitor ${id}] erro:`, e instanceof Error ? e.message : e);
        // evita martelar a API quando a busca falha: tenta de novo no próximo intervalo
        db.prepare('UPDATE monitors SET last_run_at = ? WHERE id = ?').run(new Date().toISOString(), id);
      }
    }
  } finally {
    busy = false;
  }
}

/** Verifica a cada 5 min quais monitores estão vencidos; ao religar, recupera os atrasados. */
export function startScheduler(): void {
  setTimeout(tick, 10_000);
  setInterval(tick, 5 * 60_000);
}
