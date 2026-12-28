/** The numbers behind the chart screen. No screen and no network, so they can be tested. */
import { LEGS, PAIRS, type Candle, type Round } from '../bot/engine';
import { afterWeekend } from '../bot/feed';

export const TIMEFRAMES: [number, string][] = [[60, '1m'], [300, '5m'], [3600, '1h']];
/** Candles in one answer from the price server, as Feed.candles pages them. */
const ONE_REQUEST = 1990;
const OLDEST = 50 * 86_400;

/**
 * What to ask the price server for: as much as fits in one request, never older than 50 days.
 * While the market is shut for the weekend the window ends where the weekend began.
 */
export function reach(size: number, now: number) {
  const open = afterWeekend(now);
  const to = Math.floor(open > now ? open - 44 * 3600 : now) + 1;
  // One candle spare, because Feed.candles rounds `from` down to a whole candle
  const from = Math.max(to - (ONE_REQUEST - 1) * size, Math.ceil(now - OLDEST) + size);
  return { from, to };
}

/** Folds one-minute candles (history or live) into candles of `size` seconds. Folding the same minute twice changes nothing. */
export function merge(have: Candle[], minutes: Candle[], size: number): Candle[] {
  const out = have.slice();
  for (const m of minutes) {
    const t = Math.floor(m.t / size) * size;
    const last = out[out.length - 1];
    if (!last || t > last.t) out.push({ t, o: m.o, h: m.h, l: m.l, c: m.c });
    else if (t === last.t) out[out.length - 1] = { t, o: last.o, h: Math.max(last.h, m.h), l: Math.min(last.l, m.l), c: m.c };
  }
  return out;
}

/** Same as the averages in Bot.build: starts at the first close. */
export function ema(closes: number[], n: number): number[] {
  const k = 2 / (n + 1);
  let v = closes[0] ?? 0;
  return closes.map((c, i) => (i ? (v += (c - v) * k) : v));
}

/** Wilder's RSI, same as Bot.build: plain mean of the first n changes, then smoothed. */
export function rsi(closes: number[], n = 14): number[] {
  let up = 0, down = 0;
  return closes.map((c, i) => {
    if (i) {
      const d = c - closes[i - 1];
      const m = Math.min(i, n);
      up += (Math.max(d, 0) - up) / m;
      down += (Math.max(-d, 0) - down) / m;
    }
    return down === 0 ? 100 : 100 - 100 / (1 + up / down);
  });
}

/** The chart library draws UTC, so times are moved by the device's offset to read as local time. */
export const localTime = (t: number) => t - new Date(t * 1000).getTimezoneOffset() * 60;

/** Strictly rising local times, also across the hour that repeats when clocks go back. */
export function localTimes(list: Candle[]): number[] {
  let prev = -Infinity;
  return list.map((c) => (prev = Math.max(localTime(c.t), prev + 1)));
}

/** Index of the last candle that started at or before `t`, or -1. */
export function indexAt(list: Candle[], t: number) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].t <= t) lo = m + 1; else hi = m; }
  return lo - 1;
}

/**
 * Where on the chart (middle price) an open round started, would cash out and would stop.
 * Follows Bot.manage: each of the open trades closes at its share of the target or the max loss.
 */
export function roundLevels(r: Round, spreadX: number, target: number) {
  const open = r.legs.filter((l) => l.result == null);
  if (!open.length) return null;
  const spread = PAIRS[r.pair].spread * PAIRS[r.pair].pip;
  // chart price + shift = price the trade would close at
  const shift = -spread / 2 + (r.dir < 0 ? spread * spreadX : 0);
  const units = PAIRS[r.pair].units * r.lot;
  const fee = r.fee / open.length;
  const entry = open[0].open;
  const at = (need: number) => (PAIRS[r.pair].usdQuote ? entry + (r.dir * need) / units - shift : (entry - shift) / (1 - (r.dir * need) / units));
  return { entry, cashOut: at(target / LEGS - fee), maxLoss: at(-r.maxLoss / LEGS - fee) };
}
