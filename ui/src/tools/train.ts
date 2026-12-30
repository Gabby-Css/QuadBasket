/**
 * Chart replay practice: past candles are shown one at a time, the future stays hidden.
 * Each trade risks one unit (1R). The stop is one average candle range times `stopSize`, the target is
 * `reward` times the stop. If one candle touches both, the stop counts. Costs are taken off every trade.
 */
import type { Candle } from '../bot/engine';

export const SHOWN = 120; // candles visible at the start
export const PLAY = 200; // candles you can reveal
export interface Open { dir: 1 | -1; entry: number; stop: number; target: number; at: number }
export interface Result { dir: 1 | -1; r: number; how: 'target' | 'stop' | 'closed'; from: number; to: number }
export interface Session { candles: Candle[]; at: number; open: Open | null; done: Result[]; cost: number; stopSize: number; reward: number }

/** A random stretch of history; the same `pick` in 0..1 gives the same stretch. */
export function slice(all: Candle[], pick: number): Candle[] | null {
  const need = SHOWN + PLAY;
  if (all.length < SHOWN + 40) return null;
  if (all.length <= need) return all;
  const from = Math.floor(Math.max(0, Math.min(0.999999, pick)) * (all.length - need + 1));
  return all.slice(from, from + need);
}

export const start = (candles: Candle[], cost: number, stopSize = 2, reward = 2): Session => ({ candles, at: Math.min(SHOWN, candles.length) - 1, open: null, done: [], cost, stopSize, reward });
export const finished = (s: Session) => s.at >= s.candles.length - 1;

export function range(s: Session, n = 14) {
  const from = Math.max(0, s.at - n + 1);
  let sum = 0;
  for (let i = from; i <= s.at; i++) sum += s.candles[i].h - s.candles[i].l;
  return sum / (s.at - from + 1);
}

export function enter(s: Session, dir: 1 | -1): Session {
  if (s.open || finished(s)) return s;
  const entry = s.candles[s.at].c;
  const gap = range(s) * s.stopSize;
  if (!(gap > 0)) return s;
  return { ...s, open: { dir, entry, stop: entry - dir * gap, target: entry + dir * gap * s.reward, at: s.at } };
}

/** Result in R at `price`, costs taken off. */
export function worth(s: Session, price: number) {
  const o = s.open!;
  const risk = Math.abs(o.entry - o.stop);
  return (o.dir * (price - o.entry) - s.cost * o.entry) / risk;
}

function close(s: Session, price: number, how: Result['how']): Session {
  const o = s.open!;
  return { ...s, open: null, done: [...s.done, { dir: o.dir, r: worth(s, price), how, from: o.at, to: s.at }] };
}
export const exit = (s: Session) => (s.open ? close(s, s.candles[s.at].c, 'closed') : s);

/** Shows the next candle and applies the stop or target. A gap past a level fills at the candle's open. */
export function step(s: Session): Session {
  if (finished(s)) return s;
  const next = { ...s, at: s.at + 1 };
  const o = next.open;
  if (o) {
    const c = next.candles[next.at];
    if (o.dir > 0 ? c.l <= o.stop : c.h >= o.stop) return close(next, o.dir > 0 ? Math.min(o.stop, c.o) : Math.max(o.stop, c.o), 'stop');
    if (o.dir > 0 ? c.h >= o.target : c.l <= o.target) return close(next, o.target, 'target');
  }
  // the last candle ends any open trade
  return finished(next) && next.open ? close(next, next.candles[next.at].c, 'closed') : next;
}

export function score(s: Session) {
  const total = s.done.reduce((a, d) => a + d.r, 0);
  const wins = s.done.filter((d) => d.r > 0).length;
  return { trades: s.done.length, wins, total };
}
