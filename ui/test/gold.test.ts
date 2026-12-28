import { it } from 'vitest';
import { DEFAULTS, type PairId, type Settings } from '../src/bot/engine';
import { Feed } from '../src/bot/feed';
import { replay } from '../src/bot/lab';

it('replays real prices', async () => {
  const feed = new Feed();
  feed.start();
  for (let i = 0; i < 100 && feed.status !== 'live'; i++) await new Promise((r) => setTimeout(r, 200));
  const run = async (name: string, pairs: PairId[], more: Partial<Settings> = {}, days = 330) => {
    const r = await replay(feed, { ...DEFAULTS, pairs, ...more }, 1000, days, () => {}, () => true);
    if (!r) return console.log('RESULT', name, 'none');
    const won = r.done.filter((d) => d.result > 0).length;
    console.log('RESULT', name, 'rounds', r.done.length, 'won', won, 'end', r.end.toFixed(2), 'low', r.low.toFixed(2), 'stopped', r.stopped, 'worst', Math.min(0, ...r.done.map((d) => d.result)).toFixed(2));
  };
  await run('gold each', ['XAUUSD']);
  await run('gold total', ['XAUUSD'], { cash: 'total' });
  await run('gold wide', ['XAUUSD'], { target: 4, maxLoss: 48, riskPct: 5, dayLossPct: 10, dropPct: 30 });
  await run('forex each', ['GBPUSD', 'AUDUSD', 'EURUSD']);
  await run('forex+gold each', ['GBPUSD', 'AUDUSD', 'EURUSD', 'XAUUSD']);
  feed.stop();
}, 3_000_000);
