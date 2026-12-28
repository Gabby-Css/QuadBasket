import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cash } from '../format';
import { Icon } from './icons';

export const Card = ({ title, side, children, class: c = '' }: { title?: string; side?: ComponentChildren; children: ComponentChildren; class?: string }) => (
  <section class={`card ${c}`}>{title && <header><h2>{title}</h2>{side}</header>}{children}</section>
);

export function Switch({ on, set, label, hint, id }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; id: string }) {
  return (
    <div class="row">
      <div><label for={id}>{label}</label>{hint && <p id={id + '-h'}>{hint}</p>}</div>
      <button id={id} type="button" role="switch" aria-checked={on} aria-describedby={hint ? id + '-h' : undefined} class="switch" onClick={() => set(!on)}><i /></button>
    </div>
  );
}

export function Pick<T extends string | number>({ label, hint, value, options, set }: { label: string; hint?: string; value: T; options: [T, string][]; set: (v: T) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const keys = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = (options.findIndex(([v]) => v === value) + d + options.length) % options.length;
    (box.current!.children[i] as HTMLElement).focus();
    set(options[i][0]);
  };
  return (
    <fieldset class="pick">
      <legend>{label}</legend>{hint && <p>{hint}</p>}
      <div ref={box} role="radiogroup" aria-label={label} onKeyDown={keys}>
        {options.map(([v, name]) => <button key={String(v)} type="button" role="radio" aria-checked={v === value} tabIndex={v === value ? 0 : -1} onClick={() => set(v)}>{name}</button>)}
      </div>
    </fieldset>
  );
}

/** Number with minus and plus, so nobody has to type. */
export function Step({ label, hint, value, limits: [min, max, step], show, set }: { label: string; hint?: string; value: number; limits: [number, number, number]; show: (v: number) => string; set: (v: number) => void }) {
  const move = (d: number) => set(Math.round(Math.min(max, Math.max(min, value + d * step)) * 100) / 100);
  return (
    <div class="row">
      <div><span>{label}</span>{hint && <p>{hint}</p>}</div>
      <div class="step" role="group" aria-label={label}>
        <button type="button" aria-label={`Less: ${label}`} disabled={value <= min} onClick={() => move(-1)}>−</button>
        <output class="num">{show(value)}</output>
        <button type="button" aria-label={`More: ${label}`} disabled={value >= max} onClick={() => move(1)}>+</button>
      </div>
    </div>
  );
}

/** Focus stays inside, Escape and the back button close it, focus returns afterwards. */
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    const before = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => { d.close(); if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={box} class="sheet" aria-labelledby="sheet-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === box.current) close(); }}>
      <div class="sheet-in">
        <header><h2 id="sheet-title">{title}</h2><button type="button" class="ghost" aria-label="Close" onClick={close}><Icon n="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export interface Line { name: string; values: number[]; kind: 'main' | 'soft' }
/** Money over time. Touch or hover to read a point; arrow keys work too. */
export function MoneyChart({ lines, labels, base = 0, summary, height = 180, plus = false }: { lines: Line[]; labels: string[]; base?: number; summary: string; height?: number; plus?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => { const o = new ResizeObserver((e) => setW(Math.max(200, e[0].contentRect.width))); o.observe(box.current!); return () => o.disconnect(); }, []);
  const n = labels.length;
  const all = [base, ...lines.flatMap((l) => l.values)];
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = Math.max((hi - lo) * 0.12, 1); lo -= pad; hi += pad;
  const L = 8, R = 8, T = 10, B = 22;
  const x = (i: number) => L + (n < 2 ? 0 : (i / (n - 1)) * (w - L - R));
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (height - T - B);
  const path = (v: number[]) => v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('');
  const money = (v: number) => (plus && v > 0 ? '+' : '') + cash(v, Math.abs(v) >= 100 && Number.isInteger(v) ? 0 : 2);
  const move = (cx: number) => { const r = box.current!.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.round(((cx - r.left - L) / (w - L - R)) * (n - 1))))); };
  const main = lines.find((l) => l.kind === 'main')!;
  const good = main.values[n - 1] >= base;
  return (
    <figure class="chart">
      {lines.length > 1 && <figcaption>{lines.map((l) => <span key={l.name} class={'key k-' + l.kind}>{l.name}</span>)}</figcaption>}
      <div ref={box} tabIndex={0} role="img" aria-label={summary}
        onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setAt((a) => Math.max(0, Math.min(n - 1, (a ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1)))); } }}>
        <svg width={w} height={height} class={good ? 'good' : 'bad'}>
          <line x1={L} x2={w - R} y1={y(base)} y2={y(base)} class="base" />
          {lines.length === 1 && <path d={`${path(main.values)}L${x(n - 1)} ${y(base)}L${x(0)} ${y(base)}Z`} class="area" />}
          {lines.map((l) => <path key={l.name} d={path(l.values)} class={'line k-' + l.kind} />)}
          {at == null && <circle cx={x(n - 1)} cy={y(main.values[n - 1])} r="4.5" class="dot" />}
          {at != null && <><line x1={x(at)} x2={x(at)} y1={T} y2={height - B} class="cross" />{lines.map((l) => <circle key={l.name} cx={x(at)} cy={y(l.values[at])} r="4.5" class={'dot k-' + l.kind} />)}</>}
          <text x={L} y={height - 5}>{labels[0]}</text><text x={w - R} y={height - 5} text-anchor="end">{labels[n - 1]}</text>
        </svg>
        {at != null && <div class="tip" style={{ left: Math.min(w - 150, Math.max(0, x(at) - 75)) }}><b>{labels[at]}</b>{lines.map((l) => <span key={l.name} class="num">{lines.length > 1 ? l.name + ' ' : ''}{money(l.values[at])}</span>)}</div>}
      </div>
    </figure>
  );
}

export function Spark({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return <span class="spark" />;
  const lo = Math.min(...values), hi = Math.max(...values), d = hi - lo || 1;
  return <svg class={`spark ${up ? 'up' : 'down'}`} viewBox="0 0 72 28" preserveAspectRatio="none" aria-hidden="true"><path d={values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * 72).toFixed(1)} ${(26 - ((v - lo) / d) * 24).toFixed(1)}`).join('')} /></svg>;
}

/** Only **bold**, nothing else. */
export const Rich = ({ t }: { t: string }) => <>{t.split('**').map((s, i) => (i % 2 ? <b key={i}>{s}</b> : s))}</>;
