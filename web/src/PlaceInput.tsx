import { useEffect, useRef, useState } from 'react';
import type { Place } from '../../shared/types';
import { api } from './api';

const label = (p: Place) => `${p.name} (${p.code})`;

export function PlaceInput(props: { label: string; value: Place | null; onChange: (p: Place | null) => void }) {
  const [text, setText] = useState(props.value ? label(props.value) : '');
  const [items, setItems] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<number>();
  const seq = useRef(0);

  useEffect(() => {
    setText(props.value ? label(props.value) : '');
  }, [props.value]);

  const type = (v: string) => {
    setText(v);
    setOpen(true);
    window.clearTimeout(timer.current);
    if (v.trim().length < 2) return setItems([]);
    const mine = ++seq.current;
    timer.current = window.setTimeout(async () => {
      const found = await api.places(v.trim()).catch(() => []);
      if (mine === seq.current) setItems(found);
    }, 250);
  };

  const choose = (p: Place) => {
    props.onChange(p);
    setText(label(p));
    setOpen(false);
  };

  // Sem autocomplete (offline), aceita o código IATA digitado direto
  const blur = () => {
    window.setTimeout(() => setOpen(false), 150);
    const raw = text.trim().toUpperCase();
    if (props.value && text === label(props.value)) return;
    if (/^[A-Z]{3}$/.test(raw)) {
      const hit = items.find((i) => i.code === raw);
      props.onChange(hit ?? { code: raw, name: raw, countryCode: '', type: 'city' });
    } else if (!raw) props.onChange(null);
    else if (props.value) setText(label(props.value));
  };

  return (
    <label className="field place">
      <span>{props.label}</span>
      <input
        value={text}
        placeholder="Cidade ou código (ex.: MGF)"
        onChange={(e) => type(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={blur}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && open && items[0]) {
            e.preventDefault();
            choose(items[0]);
          }
        }}
      />
      {open && items.length > 0 && (
        <ul className="dropdown">
          {items.map((p) => (
            <li key={`${p.type}-${p.code}`} onMouseDown={() => choose(p)}>
              <b>{p.code}</b> {p.name}
              <small>
                {p.type === 'airport' ? 'aeroporto' : 'cidade'}
                {p.countryName ? ` · ${p.countryName}` : ''}
              </small>
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}
