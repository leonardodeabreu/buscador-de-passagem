import { useEffect, useRef, useState } from 'react';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MON = MONTHS.map((m) => m.slice(0, 3));
const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parts = (s: string) => s.split('-').map(Number) as [number, number, number];
const weekday = (s: string) => {
  const [y, m, d] = parts(s);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
const todayIso = () => {
  const n = new Date();
  return iso(n.getFullYear(), n.getMonth(), n.getDate());
};

function short(s: string, withYear: boolean) {
  const [y, m, d] = parts(s);
  return `${d} ${MON[m - 1]}${withYear ? ` ${y}` : ''}`;
}
function display(from: string, to: string, range: boolean) {
  if (!from) return 'Escolher data';
  if (!range || !to || to === from) return `${WEEK[weekday(from)]}, ${short(from, true)}`;
  return `${short(from, from.slice(0, 4) !== to.slice(0, 4))} – ${short(to, true)}`;
}

/** Deslocamento em meses a partir de um YYYY-MM */
function shift(ym: string, n: number) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

function Month(props: {
  ym: string;
  min: string;
  start: string;
  end: string;
  onPick: (d: string) => void;
  onHover: (d: string) => void;
}) {
  const [y, m] = props.ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const today = todayIso();
  const cells: (string | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: count }, (_, i) => iso(y, m - 1, i + 1))];

  return (
    <div className="cal-month">
      <div className="cal-title">
        {MONTHS[m - 1]} <span>{y}</span>
      </div>
      <div className="cal-grid">
        {WEEK.map((w, i) => (
          <span key={i} className="cal-wd">
            {w[0].toUpperCase()}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const inRange = props.start && props.end && d >= props.start && d <= props.end;
          const edge = d === props.start || d === props.end;
          const cls = ['cal-day', inRange ? 'in' : '', edge ? 'edge' : '', d === props.start ? 'first' : '', d === props.end ? 'last' : '', d === today ? 'today' : '']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={i}
              type="button"
              className={cls}
              disabled={d < props.min}
              aria-label={`${Number(d.slice(8))} de ${MONTHS[m - 1]} de ${y}`}
              aria-pressed={edge}
              onClick={() => props.onPick(d)}
              onMouseEnter={() => props.onHover(d)}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Campo de data com calendário próprio. Com `range`, escolhe um intervalo (primeiro e último dia);
 * sem `range`, uma data só (from === to).
 */
export function DateField(props: {
  label: string;
  from: string;
  to: string;
  range: boolean;
  min?: string;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState((props.from || todayIso()).slice(0, 7));
  const [anchor, setAnchor] = useState<string | null>(null);
  const [hover, setHover] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const min = props.min && props.min > todayIso() ? props.min : todayIso();
  const to = props.range && props.to >= props.from ? props.to : props.from;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const toggle = () => {
    if (!open) {
      setView((props.from || min).slice(0, 7));
      setAnchor(null);
      setHover('');
    }
    setOpen(!open);
  };

  const pick = (d: string) => {
    if (!props.range) {
      props.onChange(d, d);
      setOpen(false);
    } else if (!anchor) {
      setAnchor(d);
      setHover(d);
    } else {
      props.onChange(d < anchor ? d : anchor, d < anchor ? anchor : d);
      setAnchor(null);
      setOpen(false);
    }
  };

  // intervalo destacado: o já escolhido, ou a prévia entre o primeiro clique e o cursor
  const start = anchor ? (hover && hover < anchor ? hover : anchor) : props.from;
  const end = anchor ? (hover && hover > anchor ? hover : anchor) : to;
  const canBack = view > min.slice(0, 7);

  return (
    <div className="field datefield" ref={box}>
      <span>{props.label}</span>
      <button type="button" className={`date-trigger ${open ? 'open' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
        {display(props.from, to, props.range)}
      </button>
      {open && (
        <div className="cal" role="dialog" aria-label={`Calendário: ${props.label}`}>
          <div className="cal-nav">
            <button type="button" onClick={() => setView(shift(view, -1))} disabled={!canBack} aria-label="Mês anterior">
              ‹
            </button>
            <span className="cal-hint">
              {props.range ? (anchor ? 'Agora escolha o último dia' : 'Escolha o primeiro dia do intervalo') : 'Escolha a data'}
            </span>
            <button type="button" onClick={() => setView(shift(view, 1))} aria-label="Próximo mês">
              ›
            </button>
          </div>
          <div className="cal-months">
            {[view, shift(view, 1)].map((ym) => (
              <Month key={ym} ym={ym} min={min} start={start} end={end} onPick={pick} onHover={(d) => anchor && setHover(d)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
