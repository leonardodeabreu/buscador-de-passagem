import fs from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { z } from 'zod';
import type { Place, SearchResult, Status } from '../../shared/types';
import { config } from './config';
import { usageGet } from './db';
import { searchItineraries } from './engine';
import { createMonitor, deleteMonitor, history, listMonitors, runMonitor, startScheduler, updateMonitor } from './monitors';
import { sendWhatsApp, whatsappConfigured } from './notify';
import { isDemo, makeSource, providerName } from './providers';
import { liveCheck, makeLive } from './providers/serpapi';

const iata = z.string().trim().regex(/^[A-Za-z]{3}$/, 'código IATA de 3 letras').transform((s) => s.toUpperCase());
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const searchSchema = z.object({
  origin: iata,
  destination: iata,
  tripType: z.enum(['oneway', 'roundtrip']),
  departFrom: date,
  departTo: date,
  returnFrom: date.optional(),
  returnTo: date.optional(),
  gateways: z.array(iata).max(8).default([]),
  hubs: z.array(iata).max(20).default([]),
  stopMinDays: z.number().int().min(0).max(30).default(0),
  stopMaxDays: z.number().int().min(0).max(30).default(1),
  stopoverOn: z.enum(['outbound', 'return', 'both']).default('outbound'),
  minConnectionHours: z.number().min(1).max(24).default(4),
  currency: z.string().default(config.currency),
});

const app = Fastify({ logger: { level: 'warn' } });

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof z.ZodError) {
    return reply.status(400).send({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
  }
  const e = err as { statusCode?: number; message?: string };
  const status = e.statusCode && e.statusCode >= 400 ? e.statusCode : 500;
  if (status >= 500) console.error(err);
  reply.status(status).send({ error: e.message ?? 'Erro interno' });
});

function parseSearch(body: unknown) {
  const p = searchSchema.parse(body);
  if (p.stopMaxDays < p.stopMinDays) p.stopMaxDays = p.stopMinDays;
  return { ...p, currency: config.currency };
}

app.get('/api/status', async (): Promise<Status> => ({
  provider: providerName,
  demo: isDemo,
  serpapi: { configured: Boolean(config.serpapi.key), used: usageGet('serpapi'), limit: config.serpapi.monthlyLimit },
  whatsapp: { configured: whatsappConfigured() },
  monitorIntervalHours: config.monitorIntervalHours,
}));

// Autocomplete de cidades/aeroportos (serviço público da Travelpayouts, sem token)
app.get('/api/places', async (req): Promise<Place[]> => {
  const term = z.object({ term: z.string().trim().min(2).max(40) }).parse(req.query).term;
  const url = new URL('https://autocomplete.travelpayouts.com/places2');
  url.searchParams.set('term', term);
  url.searchParams.set('locale', 'pt');
  url.searchParams.append('types[]', 'city');
  url.searchParams.append('types[]', 'airport');
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return [];
    const items = (await res.json()) as { type: string; code: string; name: string; country_code: string; country_name?: string; city_name?: string }[];
    return items.slice(0, 8).map((i) => ({
      code: i.code,
      name: i.type === 'airport' && i.city_name ? `${i.city_name} - ${i.name}` : i.name,
      countryCode: i.country_code,
      countryName: i.country_name,
      type: i.type === 'airport' ? 'airport' : 'city',
    }));
  } catch {
    return [];
  }
});

app.post('/api/search', async (req): Promise<SearchResult> => {
  const params = parseSearch(req.body);
  const started = Date.now();
  // até 6 consultas ao vivo por busca para os trechos que a fonte principal não cobre
  const r = await searchItineraries(params, makeSource(), isDemo ? undefined : makeLive(6));
  return {
    itineraries: r.itineraries,
    meta: { provider: providerName, demo: isDemo, routesQueried: r.routesQueried, failures: r.failures, liveLookups: r.liveLookups, liveFallback: r.liveFallback, tookMs: Date.now() - started },
  };
});

app.post('/api/live', async (req) => {
  const input = z.object({ origin: iata, destination: iata, date, returnDate: date.optional() }).parse(req.body);
  return liveCheck(input);
});

app.get('/api/monitors', async () => listMonitors());

app.post('/api/monitors', async (req) => {
  const body = z
    .object({
      name: z.string().trim().min(1).max(80),
      params: z.unknown(),
      targetPrice: z.number().positive().nullable().default(null),
      dropPct: z.number().min(0).max(90).default(10),
    })
    .parse(req.body);
  const m = createMonitor({ ...body, params: parseSearch(body.params) });
  // primeira checagem em segundo plano, para já ter um preço de referência
  runMonitor(m.id).catch((e) => console.error(`[monitor ${m.id}]`, e instanceof Error ? e.message : e));
  return m;
});

const idParam = z.object({ id: z.coerce.number().int() });

app.patch('/api/monitors/:id', async (req, reply) => {
  const { id } = idParam.parse(req.params);
  const patch = z
    .object({ active: z.boolean().optional(), targetPrice: z.number().positive().nullable().optional(), dropPct: z.number().min(0).max(90).optional() })
    .parse(req.body);
  const m = updateMonitor(id, patch);
  return m ?? reply.status(404).send({ error: 'Monitor não encontrado' });
});

app.delete('/api/monitors/:id', async (req, reply) => {
  const { id } = idParam.parse(req.params);
  return deleteMonitor(id) ? { ok: true } : reply.status(404).send({ error: 'Monitor não encontrado' });
});

app.post('/api/monitors/:id/run', async (req) => runMonitor(idParam.parse(req.params).id));
app.get('/api/monitors/:id/history', async (req) => history(idParam.parse(req.params).id));

app.post('/api/notify/test', async () => {
  await sendWhatsApp('✅ Teste da sua plataforma de passagens: os alertas de preço vão chegar por aqui.');
  return { ok: true };
});

if (fs.existsSync(config.webDist)) {
  app.register(fastifyStatic, { root: config.webDist });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Rota não encontrada' });
    return reply.sendFile('index.html');
  });
}

await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`API em http://localhost:${config.port} | fonte: ${providerName}${isDemo ? ' (DEMONSTRAÇÃO, preços fictícios)' : ''}`);
startScheduler();
