import { newYork } from '../src/bot/clock';
import type { Candle } from '../src/bot/engine';
/** A made-up but market-like year of one-minute prices. Same numbers on every machine. */
export function synth(days: number, seed = 7, start = 1767571200 /* Mon 5 Jan 2026 00:00 UTC */): Candle[] {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const g = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
  const out: Candle[] = [];
  let p = 1.27, trend = 0, pull = 0;
  for (let t = start; t < start + days * 86400; t += 60) {
    const { dow, minute } = newYork(t); // forex closes Friday 17:00 and opens Sunday 17:00, New York time
    if (dow === 6 || (dow === 5 && minute >= 1020) || (dow === 0 && minute < 1020)) continue;
    if (rnd() < 0.0007) trend = g() * 0.000004;
    if (rnd() < 0.002) pull = g() * 0.00006;
    pull *= 0.96;
    const o = p;
    let hi = o, lo = o;
    for (let k = 0; k < 4; k++) { p += trend / 4 + pull / 4 + g() * 0.00004; hi = Math.max(hi, p); lo = Math.min(lo, p); }
    const r = (x: number) => Math.round(x * 1e5) / 1e5;
    p = r(p);
    out.push({ t, o, h: r(hi), l: r(lo), c: p });
  }
  return out;
}
