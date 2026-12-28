/** Replay: runs the same bot over real past prices, on a separate practice account. */
import { Bot, freshState, type Candle, type Done, type PairId, type Settings } from './engine';
import type { Feed } from './feed';

export interface LabResult { from: number; to: number; done: Done[]; start: number; end: number; low: number; stopped: 'locked' | 'balance' | null; perPair: Record<string, number> }

const WARM = 5 * 86_400;

export async function replay(feed: Feed, settings: Settings, balance: number, days: number, step: (p: number, note: string) => void, alive: () => boolean): Promise<LabResult | null> {
  const to = Math.floor(Date.now() / 60_000) * 60;
  const from = to - days * 86_400;
  const all: { id: PairId; c: Candle }[] = [];
  const bot = new Bot({ ...settings }, freshState(balance, from));
  const n = settings.pairs.length;
  for (let i = 0; i < n; i++) {
    const id = settings.pairs[i];
    const list = await feed.minutes(id, from - WARM, to, (p) => step(((i + p) / n) * 0.9, `Loading ${id}`));
    if (!alive()) return null;
    for (const c of list) if (c.t < from) bot.learn(id, c); else all.push({ id, c });
  }
  all.sort((a, b) => a.c.t - b.c.t);
  let low = balance;
  for (let i = 0; i < all.length; i++) {
    bot.candle(all[i].id, all[i].c);
    low = Math.min(low, bot.state.balance);
    if (i % 6000 === 0) {
      step(0.9 + (i / all.length) * 0.1, 'Trading the past');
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
