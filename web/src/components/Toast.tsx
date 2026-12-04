import { useEffect, useState } from 'react';
import { Icon } from './Icon';

/** One short confirmation at the bottom of the screen (D-158): "Saved", "Updated", "Copied". Call toast() from anywhere. */
type T = { id: number; text: string; kind: 'ok' | 'warn' | 'bad' };
const EV = 'crux-toast';
let seq = 0;
export function toast(text: string, kind: T['kind'] = 'ok') {
  window.dispatchEvent(new CustomEvent<T>(EV, { detail: { id: ++seq, text, kind } }));
}

export function Toaster() {
  const [list, setList] = useState<T[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent<T>).detail;
      setList((l) => [...l.filter((x) => x.text !== t.text), t].slice(-3));
      window.setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), t.kind === 'ok' ? 2600 : 5000);
    };
    window.addEventListener(EV, on);
    return () => window.removeEventListener(EV, on);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}>
          {t.kind === 'ok' && <Icon name="check" size={16} />}<span>{t.text}</span>
        </div>))}
    </div>
  );
}
