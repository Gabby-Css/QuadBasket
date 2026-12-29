/** The phone bot must do what mt5/QuadBasket.mq5 does. The expected rounds were produced by the MT5 code itself in a simulated broker. */
import { expect, test } from 'vitest';
import { nyOffset } from '../src/bot/clock';
import { Bot, DEFAULTS, freshState } from '../src/bot/engine';
import mt5 from './fixtures/mt5-rounds.json';
import { synth } from './synth';
import { OLD_SMART } from './old-rules';

const prices = synth(330);
const from = prices[0].t + 30 * 86400 - 2 * 3600;
const stamp = (t: number) => new Date((t - nyOffset(t) * 3600 + 7 * 3600) * 1000).toISOString().slice(0, 16).replace(/-/g, '.').replace('T', ' ');

for (const cash of ['each', 'total'] as const) {
  test(`same rounds as the MT5 bot, $1 ${cash}`, () => {
    const bot = new Bot({ ...DEFAULTS, ...OLD_SMART, pairs: ['EURUSD'], cash, dropPct: 1e9 }, freshState(10_000));
    bot.earlyFriday = false; // the MT5 bot follows the broker's later Friday close
    for (const c of prices) if (c.t < from) bot.learn('EURUSD', c); else bot.candle('EURUSD', c);
    const mine = bot.state.done.map((d) => [stamp(d.opened), d.dir > 0 ? 'BUY' : 'SELL', d.result, d.reason] as const);
    const theirs = mt5[cash] as [string, string, number, string][];
    expect(mine.map((r) => r.slice(0, 2))).toEqual(theirs.map((r) => r.slice(0, 2)));
    expect(mine.map((r) => r[3])).toEqual(theirs.map((r) => r[3]));
    // MT5 rounds targets up to a full price step and closes on its own second, so cents can differ
    mine.forEach((r, i) => expect(Math.abs(r[2] - theirs[i][2])).toBeLessThan(r[3] === 'time limit' || r[3] === 'weekend' ? 0.6 : 0.06));
  });
}
