/**
 * Replay: runs the same bot over real past prices, on a separate practice account.
 * Smart mode decides on finished 5-minute candles, so those are enough while no round is open. One-minute candles are
 * fetched only for the hours a round is open. The rounds come out the same as with minutes everywhere (see replay.test.ts),
 * with a fraction of the data and without running into the price server's limit on old prices.
 */
import { Bot, freshState, type Candle, type Done, type PairId, type Settings } from './engine';
import type { Feed } from './feed';

export interface LabResult { from: number; to: number; done: Done[]; start: number; end: number; low: number; stopped: 'locked' | 'balance' | null; perPair: Record<string, number> }
export type Prices = Pick<Feed, 'candles'>;

const DAY = 86_400;
const WARM = 7 * DAY;
const BAR = 300;
const CHUNK = 1990 * BAR; // one request

/** Finished prices never change, so a second replay with other settings starts at once. */
const kept = new Map<string, Candle[]>();
async function remember(feed: Prices, id: PairId, size: number, from: number, to: number, now: number) {
  const key = `${id} ${size} ${from} ${to}`;
  const old = kept.get(key);
  if (old) return old;
  const got = await feed.candles(id, size, from, Math.min(to, now));
  if (to <= now - 60 && got.length) kept.set(key, got);
  return got;
}
export const forget = () => kept.clear();

export async function replay(feed: Prices, settings: Settings, balance: number, days: number, step: (p: number, note: string) => void, alive: () => boolean, now = Date.now() / 1000): Promise<LabResult | null> {
  const to = Math.floor(now / BAR) * BAR;
  const from = to - days * DAY;
  const bot = new Bot({ ...settings, stopAfterWins: 0 }, freshState(balance, from));
  const smart = settings.entry === 'smart';
  const n = settings.pairs.length;
  let low = balance;
  /** What each market did, by the start of its 5-minute candle */
  const bars = new Map<number, Partial<Record<PairId, Candle>>>();
  const minutes: Partial<Record<PairId, Map<number, Candle>>> = {};
  const known: Partial<Record<PairId, number>> = {};
  for (let i = 0; i < n; i++) {
    const id = settings.pairs[i];
    const note = `Loading ${id}`;
    const first = Math.floor((from - WARM) / CHUNK) * CHUNK;
    const five: Candle[] = [];
    for (let a = first; a < to; a += CHUNK) {
      five.push(...await remember(feed, id, BAR, a, a + CHUNK, to));
      if (!alive()) return null;
      step(((i + ((a + CHUNK - first) / (to - first)) * (smart ? 1 : 0.2)) / n) * 0.85, note);
    }
    for (const c of five) {
      if (c.t < from - WARM) continue;
      if (c.t < from) { bot.learn(id, c); continue; }
      let b = bars.get(c.t);
      if (!b) bars.set(c.t, (b = {}));
      b[id] = c;
    }
    minutes[id] = new Map();
    if (!smart) {
      for (const c of await feed.candles(id, 60, from, to, (p) => step(((i + 0.2 + p * 0.8) / n) * 0.85, note))) minutes[id].set(c.t, c);
      known[id] = to;
      if (!alive()) return null;
    }
  }

  /** The minutes of one 5-minute candle. Fetched with the rest of the longest a round can last. */
  const detail = async (id: PairId, t: number) => {
    const m = minutes[id]!;
    if ((known[id] ?? 0) <= t) {
      // with no time limit a round can stay open for days: fetch a day at a time
      const end = Math.min(to, t + ((settings.maxMinutes || 1440) + 10) * 60);
      for (const c of await remember(feed, id, 60, t, end, to)) m.set(c.t, c);
      known[id] = end;
    }
    const out: Candle[] = [];
    for (let k = t; k < t + BAR; k += 60) { const c = m.get(k); if (c) out.push(c); }
    return out;
  };

  const times = [...bars.keys()].sort((a, b) => a - b);
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    const now5 = bars.get(t)!;
    const close: [PairId, Candle][] = [];
    const rest: [PairId, Candle][] = [];
    // First minute, market by market: the only minute in which Smart mode opens rounds
    for (const id of settings.pairs) {
      const c = now5[id];
      if (!c) continue;
      const open = () => !!bot.state.pairs[id]?.round;
      let fine = !smart || open();
      if (!fine) {
        bot.tick(id, t, c.o);
        const why = open() ? '' : bot.state.pairs[id]!.signal ? bot.blocked(id, t) : 'hours';
        // Free again a few seconds later? Then those seconds matter too.
        fine = open() || why === 'resting' || ((why === 'day' || why === 'balance') && settings.pairs.some((x) => bot.state.pairs[x]?.round));
      }
      const all = fine ? await detail(id, t) : [];
      if (!alive()) return null;
      if (all.length) { if (all[0].t === t) bot.candle(id, all.shift()!); for (const m of all) rest.push([id, m]); } else close.push([id, c]);
    }
    rest.sort((a, b) => a[1].t - b[1].t);
    for (const [id, m] of rest) bot.candle(id, m);
    for (const [id, c] of close) bot.tick(id, t + BAR - 1, c.c, false);
    low = Math.min(low, bot.state.balance);
    if (i % 1500 === 0) {
      step(0.85 + (i / times.length) * 0.15, 'Trading the past');
      await new Promise((r) => setTimeout(r));
      if (!alive()) return null;
    }
  }
  const perPair: Record<string, number> = {};
  for (const d of bot.state.done) perPair[d.pair] = (perPair[d.pair] ?? 0) + d.result;
  return {
    from, to, done: bot.state.done, start: balance, end: bot.state.balance, low, perPair,
    stopped: bot.state.locked ? 'locked' : settings.maxLoss > (bot.state.balance * settings.riskPct) / 100 + 1e-9 ? 'balance' : null,
  };
}
