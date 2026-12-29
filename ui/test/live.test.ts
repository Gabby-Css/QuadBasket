/** Runs the app's own price code against the real server. Only with QB_LIVE=1. */
import { expect, it } from 'vitest';
import { Bot, DEFAULTS, PAIR_IDS, freshState, type Candle, type PairId } from '../src/bot/engine';
import { Feed } from '../src/bot/feed';
import { replay } from '../src/bot/lab';
import { OLD_SMART } from './old-rules';

declare const process: { env: Record<string, string | undefined> };

it.skipIf(!process.env.QB_LIVE)('works with the real price server', async () => {
  const feed = new Feed();
  await new Promise<void>((ok) => { feed.onOpen = ok; feed.start(); });
  for (const id of PAIR_IDS) {
    const five = await feed.fives(id);
    console.log(id, five.length, 'five-minute candles');
    expect(five.length).toBeGreaterThan(500);
  }
  const now = Math.floor(Date.now() / 60_000) * 60;
  const one = await feed.minutes('EURUSD', now - 60 * 86_400, now);
  const holes = one.slice(1).map((c, i) => [one[i].t, c.t - one[i].t]).filter(([, gap]) => gap > 600);
  console.log('60 days:', one.length, 'minutes, holes over 10 minutes:', holes.map(([t, g]) => `${new Date(t * 1000).toISOString().slice(0, 16)} +${Math.round(g / 60)}m`).join(', '));
  // Weekends and a few bank holidays only
  expect(one.length).toBeGreaterThan(50_000);
  expect(holes.filter(([t]) => new Date(t * 1000).getUTCDay() !== 5).length).toBeLessThan(5);
  // The fast replay against minute-by-minute trading, on the same real prices
  const days = 50;
  const set = { ...DEFAULTS, ...OLD_SMART, pairs: [...PAIR_IDS] };
  let t = Date.now();
  const r = (await replay(feed, set, 1000, days, () => {}, () => true))!;
  console.log(`${days}-day replay of ${PAIR_IDS.length} markets: ${Math.round((Date.now() - t) / 1000)} s, ${r.done.length} rounds, ${r.start} -> ${r.end}`);
  for (const d of r.done) console.log(d.pair, d.dir > 0 ? 'buy ' : 'sell', new Date(d.opened * 1000).toISOString().slice(0, 16), new Date(d.closed * 1000).toISOString().slice(0, 16), d.result, d.reason);
  const bot = new Bot(set, freshState(1000, r.from));
  const all: { id: PairId; c: Candle }[] = [];
  for (const id of PAIR_IDS) for (const c of await feed.minutes(id, r.from - 7 * 86_400, r.to)) if (c.t < r.from) bot.learn(id, c); else all.push({ id, c });
  all.sort((a, b) => a.c.t - b.c.t);
  for (const m of all) bot.candle(m.id, m.c);
  console.log('minute by minute:', bot.state.done.length, 'rounds, ->', bot.state.balance);
  expect(bot.state.done.map((d) => [d.pair, d.opened, d.result])).toEqual(r.done.map((d) => [d.pair, d.opened, d.result]));
  t = Date.now();
  const long = (await replay(feed, { ...DEFAULTS, ...OLD_SMART, pairs: ['GBPUSD'] }, 1000, 180, () => {}, () => true))!;
  console.log(`180-day replay of GBPUSD: ${Math.round((Date.now() - t) / 1000)} s, ${long.done.length} rounds, -> ${long.end}`);
  t = Date.now();
  await replay(feed, { ...DEFAULTS, ...OLD_SMART, pairs: ['GBPUSD'], target: 2 }, 1000, 180, () => {}, () => true);
  console.log(`again with another target: ${Math.round((Date.now() - t) / 1000)} s`);
  feed.stop();
}, 900_000);
