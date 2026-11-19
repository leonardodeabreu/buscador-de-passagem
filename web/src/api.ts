import type { LiveResult, Monitor, Place, PricePoint, SearchParams, SearchResult, Status } from '../../shared/types';

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Erro ${res.status}`);
  return body as T;
}

const post = <T,>(path: string, body?: unknown) => req<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

export const api = {
  status: () => req<Status>('/api/status'),
  places: (term: string) => req<Place[]>(`/api/places?term=${encodeURIComponent(term)}`),
  search: (params: SearchParams) => post<SearchResult>('/api/search', params),
  live: (input: { origin: string; destination: string; date: string; returnDate?: string }) => post<LiveResult>('/api/live', input),
  monitors: () => req<Monitor[]>('/api/monitors'),
  createMonitor: (input: { name: string; params: SearchParams; targetPrice: number | null; dropPct: number }) =>
    post<Monitor>('/api/monitors', input),
  patchMonitor: (id: number, patch: { active?: boolean; targetPrice?: number | null; dropPct?: number }) =>
    req<Monitor>(`/api/monitors/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteMonitor: (id: number) => req<{ ok: true }>(`/api/monitors/${id}`, { method: 'DELETE' }),
  runMonitor: (id: number) => post<{ price: number | null; alerted: boolean; alertError?: string }>(`/api/monitors/${id}/run`),
  history: (id: number) => req<PricePoint[]>(`/api/monitors/${id}/history`),
  testWhatsApp: () => post<{ ok: true }>('/api/notify/test'),
};
