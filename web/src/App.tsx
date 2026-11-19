import { useCallback, useEffect, useState } from 'react';
import type { Status } from '../../shared/types';
import { api } from './api';
import { MonitorsTab } from './MonitorsTab';
import { SearchTab } from './SearchTab';

type Tab = 'search' | 'monitors' | 'config';

function ConfigTab({ status, reload }: { status: Status | null; reload: () => void }) {
  const [msg, setMsg] = useState('');
  if (!status) return <div className="panel">Sem conexão com a API.</div>;
  const test = async () => {
    setMsg('Enviando…');
    try {
      await api.testWhatsApp();
      setMsg('Mensagem de teste enviada.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  const Item = (p: { ok: boolean; title: string; children: React.ReactNode }) => (
    <div className="panel config">
      <h3>
        <span className={`dot ${p.ok ? 'ok' : 'off'}`} /> {p.title}
      </h3>
      {p.children}
    </div>
  );
  return (
    <>
      <p className="muted">
        As chaves ficam no arquivo <code>.env</code> na raiz do projeto (copie de <code>.env.example</code>). Depois de editar, reinicie com{' '}
        <code>docker compose up -d --build</code>.
      </p>
      <Item ok={!status.demo} title="Preços: Travelpayouts / Aviasales">
        {status.demo ? (
          <p>
            Sem token: rodando em <b>modo demonstração com preços fictícios</b>. Crie uma conta grátis em travelpayouts.com, entre no programa
            Aviasales e coloque o token em <code>TRAVELPAYOUTS_TOKEN</code>.
          </p>
        ) : (
          <p>Conectado. Os preços são o menor valor que usuários da Aviasales encontraram nas últimas 48h para cada rota e data.</p>
        )}
      </Item>
      <Item ok={status.serpapi.configured} title="Conferência ao vivo: Google Flights via SerpApi">
        {status.serpapi.configured ? (
          <p>
            Conectado. Usadas {status.serpapi.used} de {status.serpapi.limit} buscas neste mês. Cada clique em “Detalhar voos ao vivo” gasta uma (duas em bilhete de ida e volta).
          </p>
        ) : (
          <p>
            Opcional. Com uma chave grátis de serpapi.com (250 buscas/mês) em <code>SERPAPI_KEY</code>, cada bilhete ganha um botão para ver
            cada voo, escala e o preço atual no Google Flights.
          </p>
        )}
      </Item>
      <Item ok={status.whatsapp.configured} title="Alertas: WhatsApp via CallMeBot">
        {status.whatsapp.configured ? (
          <p>
            Configurado. <button onClick={test}>Enviar mensagem de teste</button> {msg && <small>{msg}</small>}
          </p>
        ) : (
          <p>
            Siga o passo a passo em callmebot.com (API grátis de WhatsApp para uso pessoal) para receber sua apikey e preencha{' '}
            <code>WHATSAPP_PHONE</code> (com +55 e DDD) e <code>CALLMEBOT_APIKEY</code>.
          </p>
        )}
      </Item>
      <button onClick={reload}>Atualizar status</button>
    </>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>('search');
  const [status, setStatus] = useState<Status | null>(null);
  const loadStatus = useCallback(() => {
    api.status().then(setStatus).catch(() => setStatus(null));
  }, []);
  useEffect(loadStatus, [loadStatus]);

  return (
    <div className="app">
      <header>
        <h1>
          <span className="logo">✈</span> Passagens
        </h1>
        <nav>
          {(
            [
              ['search', 'Buscar'],
              ['monitors', 'Monitores'],
              ['config', 'Configuração'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      {status?.demo && (
        <div className="warn">
          ⚠ Modo demonstração: os preços abaixo são <b>fictícios</b>. Configure o token da Travelpayouts na aba Configuração para ver preços reais.
        </div>
      )}
      <main>
        <div hidden={tab !== 'search'}>
          <SearchTab status={status} onMonitorCreated={loadStatus} />
        </div>
        {tab === 'monitors' && <MonitorsTab status={status} />}
        {tab === 'config' && <ConfigTab status={status} reload={loadStatus} />}
      </main>
    </div>
  );
}
