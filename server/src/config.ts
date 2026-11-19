import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../..');
dotenv.config({ path: path.join(ROOT, '.env') });

const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 3001),
  dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'),
  webDist: path.join(ROOT, 'web', 'dist'),
  currency: (process.env.CURRENCY || 'BRL').toUpperCase(),
  cacheTtlMin: num(process.env.CACHE_TTL_MINUTES, 360),
  travelpayouts: {
    token: process.env.TRAVELPAYOUTS_TOKEN || '',
    market: process.env.TRAVELPAYOUTS_MARKET || '',
  },
  serpapi: {
    key: process.env.SERPAPI_KEY || '',
    monthlyLimit: num(process.env.SERPAPI_MONTHLY_LIMIT, 240),
  },
  whatsapp: {
    phone: process.env.WHATSAPP_PHONE || '',
    apiKey: process.env.CALLMEBOT_APIKEY || '',
  },
  monitorIntervalHours: num(process.env.MONITOR_INTERVAL_HOURS, 6),
  publicUrl: process.env.PUBLIC_URL || `http://localhost:${num(process.env.PORT, 3001)}`,
};
