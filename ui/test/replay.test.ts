/** The fast Replay (5-minute candles, minutes only while a round is open) must give the same rounds as minutes everywhere. */
import { describe, expect, test } from 'vitest';
import { Bot, DEFAULTS, freshState, type Candle, type PairId, type Settings } from '../src/bot/engine';
import { replay, type Prices } from '../src/bot/lab';
import { synth } from './synth';
import { OLD_SMART } from './old-rules';

const DAYS = 200;
const pairs: PairId[] = ['GBPUSD', 'AUDUSD', 'EURUSD', 'USDCAD'];
const open = (t: number) => { const d = new Date(t * 1000); const m = d.getUTCHours() * 60 + d.getUTCMinutes(); const w = d.getUTCDay(); return w > 0 && w < 6 && !(w === 5 && m >= 1255); };
const data = Object.fromEntries(pairs.map((id, i) => [id, synth(DAYS, 11 + i).filter((c) => open(c.t))])) as Record<PairId, Candle[]>;
const now = data.GBPUSD.at(-1)!.t + 60;
const five = Object.fromEntries(pairs.map((id) => {
  const out: Candle[] = [];
  for (const c of data[id]) {
    const t = Math.floor(c.t / 300) * 300; const b = out.at(-1);
    if (b?.t === t) { b.h = Math.max(b.h, c.h); b.l = Math.min(b.l, c.l); b.c = c.c; } else out.push({ ...c, t });
  }
  return [id, out];
})) as Record<PairId, Candle[]>;

function server() {
  const s = { minutes: 0, candles: async (id: PairId, size: number, from: number, to: number) => {
    const list = (size === 60 ? data : five)[id].filter((c) => c.t >= from && c.t < to);
    if (size === 60) s.minutes += list.length;
    return list;
  } };
  return s as typeof s & Prices;
}

function slow(settings: Settings, balance: number, days: number) {
  const to = Math.floor(now / 300) * 300; const from = to - days * 86_400;
  const bot = new Bot(settings, freshState(balance, from));
  const all: { id: PairId; c: Candle }[] = [];
  for (const id of settings.pairs) for (const c of data[id]) { if (c.t < from - 7 * 86_400 || c.t >= to) continue; if (c.t < from) bot.learn(id, c); else all.push({ id, c }); }
  all.sort((a, b) => a.c.t - b.c.t);
  for (const m of all) bot.candle(m.id, m.c);
  return bot.state.done;
}

const cases: [string, Partial<Settings>, number, number][] = [
  ['standard', {}, 1000, 180],
  ['$1 for all four', { cash: 'total' }, 1000, 180],
  ['all markets, many signals', { pairs, rsiLevel: 45, dropPct: 90 }, 5000, 180],
  ['short rests', { pairs, rsiLevel: 48, pauseAfterLoss: 5, dayLossRounds: 9, dayLossPct: 9, dropPct: 90 }, 5000, 180],
  ['tight day limit', { pairs, rsiLevel: 48, pauseAfterLoss: 15, dayLossRounds: 1, dayLossPct: 0.3, dropPct: 90 }, 5000, 180],
  ['small balance', { pairs, rsiLevel: 45, dropPct: 90 }, 602, 180],
  ['long rounds', { pairs, rsiLevel: 45, maxMinutes: 1440, maxLoss: 40, target: 3, dropPct: 90 }, 5000, 180],
  ['non-stop', { pairs, entry: 'nonstop', dropPct: 90 }, 5000, 20],
  ['1.3 rules: any hour, $10 stop, no time limit', { pairs, rsiLevel: 45, hours: 'any', maxLoss: 40, maxMinutes: 0, riskPct: 5, dayLossPct: 8, dropPct: 90 }, 5000, 180],
  ['own hours', { pairs, rsiLevel: 45, hours: 'own', from: 22, to: 9, maxLoss: 40, maxMinutes: 0, riskPct: 5, dayLossPct: 8, dropPct: 90 }, 5000, 180],
];

describe('fast replay equals minute by minute', () => {
  test.each(cases)('%s', async (_n, set, balance, days) => {
    const settings: Settings = { ...DEFAULTS, ...OLD_SMART, ...set };
    const s = server();
    const r = await replay(s, settings, balance, days, () => {}, () => true, now);
    const want = slow(settings, balance, days);
    console.log(_n, want.length, 'rounds,', s.minutes, 'minutes loaded');
    expect(want.length).toBeGreaterThan(1);
    expect(r!.done).toEqual(want);
  });
});
