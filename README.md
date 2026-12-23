# Passagens

Plataforma pessoal para achar passagens baratas combinando bilhetes separados, monitorar preços e receber alerta no WhatsApp.

## Rodar

```bash
cp .env.example .env
```

```bash
docker compose up -d --build
```

Abra http://localhost:4310. Sem token no `.env`, a plataforma sobe em **modo demonstração com preços fictícios**.

Para desenvolver sem Docker (Node 20+): `npm install` e `npm run dev` (interface em http://localhost:5173).

## Chaves (todas grátis)

| Variável | Para quê | Onde conseguir |
|---|---|---|
| `TRAVELPAYOUTS_TOKEN` | Preços (fonte principal) | travelpayouts.com → programa Aviasales → Perfil → API token |
| `SERPAPI_KEY` | Preço ao vivo dos trechos sem dado e botão "Detalhar voos ao vivo", que mostra cada voo e escala (Google Flights, 250 buscas/mês) | serpapi.com |
| `WHATSAPP_PHONE`, `CALLMEBOT_APIKEY` | Alertas no WhatsApp | callmebot.com (API grátis de WhatsApp, uso pessoal) |

## Como a busca funciona

Para ir de O a D, o motor ([server/src/engine.ts](server/src/engine.ts)) testa cada par (X, Y):

- X = a própria origem ou uma "cidade de saída" (ex.: São Paulo), alcançada com um voo avulso;
- Y = o próprio destino ou uma "cidade de parada" (ex.: Lisboa), de onde sai outro voo avulso.

O trecho X→Y é o voo principal. Em viagem de ida e volta ele pode ser um bilhete de ida e volta ou dois bilhetes só de ida, o que sair mais barato. Os voos avulsos escolhidos são os mais baratos que respeitam a folga mínima entre bilhetes e a parada mínima/máxima em dias.

Quando a fonte não tem tarifa para o voo até a cidade de saída (acontece com Maringá), o itinerário aparece com esse trecho marcado como "a conferir" e o total fica parcial. Com `SERPAPI_KEY`, os trechos a conferir das melhores combinações são consultados ao vivo no Google Flights: até 6 consultas por busca e 2 por checagem de monitor, com cache de 24h.

## Limites

- A fonte gratuita é **cache**: o menor preço que usuários da Aviasales acharam nas últimas 48h. Rotas pouco buscadas podem não aparecer, e o preço pode ter mudado. Confirme sempre no site de compra.
- Bilhetes separados não têm conexão protegida e exigem redespachar a bagagem.
- Os monitores só rodam enquanto o container está no ar; ao religar, os atrasados são checados.

## Estrutura

- `shared/` tipos e lista de cidades de quebra
- `server/` API Fastify, SQLite (`data/tickets.db`), fontes em `server/src/providers/`, monitores em `server/src/monitors.ts`
- `web/` interface React + Vite

`npm test` roda os testes do motor.
