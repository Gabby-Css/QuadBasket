/** Small pieces shared by the tool screens. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore } from '../store';
import { Icon } from '../ui/icons';

export const big = (v: number | undefined) => (v === undefined ? 'unknown' : '$' + Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v));
export const price = (v: number | undefined) => (v === undefined ? 'unknown' : '$' + (v >= 1 ? v.toFixed(2) : v.toPrecision(3)));
export const pct = (v: number | undefined) => (v === undefined ? 'unknown' : (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 100 ? 0 : 1) + '%');
export const age = (created: number | undefined, now: number) => {
  if (created === undefined) return 'unknown';
  const h = Math.max(0, (now - created) / 3600);
  return h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
};

export function Page({ title, children }: { title: string; children: ComponentChildren }) {
  const s = useStore();
  return (
    <div class="page tools">
      <div class="tool-head"><button type="button" class="ghost" aria-label="Back to Tools" onClick={() => s.openTool(null)}><Icon n="back" /></button><h1 class="page-title">{title}</h1></div>
      {children}
    </div>
  );
}

export function Field({ id, label, value, set, hint, mode = 'text', placeholder }: { id: string; label: string; value: string; set: (v: string) => void; hint?: string; mode?: 'text' | 'decimal'; placeholder?: string }) {
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <input id={id} type="text" inputMode={mode} value={value} placeholder={placeholder} autocomplete="off" autocapitalize="off" spellcheck={false} onInput={(e) => set((e.target as HTMLInputElement).value)} />
      {hint && <p class="hint">{hint}</p>}
    </div>
  );
}

/** Runs a request; keeps the last error in words. Only the newest answer counts. */
export function useLoad<T>() {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  useEffect(() => () => { turn.current = -1; }, []);
  const run = async (make: () => Promise<T>) => {
    const mine = ++turn.current;
    setBusy(true); setError('');
    try {
      const value = await make();
      if (mine === turn.current) setData(value);
    } catch (e) {
      if (mine === turn.current) { setData(null); setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    }
    if (mine === turn.current) setBusy(false);
  };
  /** Forgets the answer and ignores any that is still on its way. */
  const drop = () => { turn.current++; setData(null); setError(''); setBusy(false); };
  return { data, error, busy, run, drop };
}
export const Trouble = ({ error, busy }: { error: string; busy: boolean }) => (<>
  {busy && <p class="hint" role="status">Loading…</p>}
  {error && <p class="error" role="alert">{error}</p>}
</>);
