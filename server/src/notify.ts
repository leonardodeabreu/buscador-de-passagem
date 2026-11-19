import { config } from './config';

export const whatsappConfigured = () => Boolean(config.whatsapp.phone && config.whatsapp.apiKey);

/**
 * Envia mensagem para o seu próprio WhatsApp via CallMeBot (grátis, uso pessoal).
 * https://www.callmebot.com/blog/free-api-whatsapp-messages/
 */
export async function sendWhatsApp(text: string): Promise<void> {
  if (!whatsappConfigured()) throw new Error('WhatsApp não configurado (WHATSAPP_PHONE e CALLMEBOT_APIKEY)');
  const url = new URL('https://api.callmebot.com/whatsapp.php');
  url.searchParams.set('phone', config.whatsapp.phone);
  url.searchParams.set('text', text);
  url.searchParams.set('apikey', config.whatsapp.apiKey);
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  const body = await res.text();
  if (!res.ok || /error|invalid/i.test(body.slice(0, 300))) {
    throw new Error(`CallMeBot ${res.status}: ${body.replace(/<[^>]+>/g, ' ').trim().slice(0, 200)}`);
  }
}
