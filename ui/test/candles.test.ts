import { describe, expect, it } from 'vitest';
import { Bot, DEFAULTS, freshPair, freshState, type Candle, type PairId, type Round } from '../src/bot/engine';
import { ema, indexAt, localTimes, merge, reach, roundLevels, rsi } from '../src/ui/candles';
import { OLD_SMART } from './old-rules';

declare const process: { env: Record<string, string | undefined> };
const at = (iso: string) => Date.parse(iso) / 1000;
const flat = (t: number, c: number): Candle => ({ t, o: c, h: c, l: c, c });

describe('indicators', () => {
  it('match the bot on the same 5-minute closes', () => {
    const bot = new Bot({ ...DEFAULTS, ...OLD_SMART }, freshState(1000));
    let c = 1.27;
    const list = Array.from({ length: 600 }, (_, i) => flat(at('2026-12-14T00:00:00Z') + i * 300, (c += Math.sin(i * 1.7) * 0.0004 + Math.sin(i / 40) * 0.0001)));
    for (const x of list) bot.learn('GBPUSD', x);
    const p = bot.state.pairs.GBPUSD!;
    const closes = list.map((x) => x.c);
    const i = list.length - 2; // the bot has closed every bar but the newest
    expect(ema(closes, 50)[i]).toBeCloseTo(p.fast, 12);
    expect(ema(closes, 200)[i]).toBeCloseTo(p.slow, 12);
    expect(rsi(closes)[i]).toBeCloseTo(100 - 100 / (1 + p.up / p.down), 9);
  });
  it('cope with nothing and with prices that only rise', () => {
    expect(ema([], 50)).toEqual([]);
    expect(rsi([1, 2, 3]).at(-1)).toBe(100);
  });
});

describe('candles', () => {
  it('folds live minutes into bigger candles, and twice is the same as once', () => {
    const have = [{ t: 0, o: 2, h: 3, l: 1, c: 2 }, { t: 300, o: 2, h: 2, l: 2, c: 2 }];
    const live = [flat(240, 9), flat(360, 4), flat(420, 1.5), flat(600, 5)];
    const out = merge(have, live, 300);
    expect(out).toEqual([have[0], { t: 300, o: 2, h: 4, l: 1.5, c: 1.5 }, flat(600, 5)]);
    expect(merge(out, live, 300)).toEqual(out);
    expect(have[1].h).toBe(2);
  });
  it('finds the candle holding a moment', () => {
    const list = [flat(60, 1), flat(120, 1), flat(300, 1)];
    expect([0, 60, 130, 999].map((t) => indexAt(list, t))).toEqual([-1, 0, 1, 2]);
  });
  it('asks for one request worth, not older than 50 days', () => {
    const now = at('2026-12-16T12:00:00Z');
    for (const size of [60, 300, 3600]) {
      const { from, to } = reach(size, now);
      expect(to - Math.floor(from / size) * size).toBeLessThanOrEqual(1990 * size);
      expect(Math.floor(from / size) * size).toBeGreaterThanOrEqual(now - 50 * 86_400);
    }
  });
  it('ends at the start of the weekend while the market is shut', () => {
    expect(reach(60, at('2026-12-19T12:00:00Z')).to).toBe(at('2026-12-19T00:00:00Z') + 1);
    expect(reach(60, at('2026-12-20T19:00:00Z')).to).toBe(at('2026-12-19T00:00:00Z') + 1);
  });
  it('keeps times rising when clocks go back', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    const t = localTimes([flat(at('2026-11-01T05:30:00Z'), 1), flat(at('2026-11-01T06:00:00Z'), 1), flat(at('2026-12-15T20:00:00Z'), 1)]);
    if (zone) process.env.TZ = zone; else delete process.env.TZ;
    expect(t[1]).toBeGreaterThan(t[0]);
    expect(t[2]).toBe(at('2026-12-15T15:00:00Z'));
  });
});

describe('round levels', () => {
  const t = at('2026-12-15T20:00:00Z');
  const run = (pair: PairId, dir: 1 | -1, price: number) => {
    const bot = new Bot({ ...DEFAULTS, ...OLD_SMART }, freshState(1000));
    const round: Round = { pair, dir, opened: t - 1, fee: -0.24, cash: 'each', target: 1, maxLoss: 12, lot: 0.01, maxMinutes: 480, legs: Array.from({ length: 4 }, () => ({ open: 1.3, result: null })) };
    bot.state.pairs[pair] = { ...freshPair(), t: t - 1, price: 1.3, round };
    bot.tick(pair, t, price);
    return bot.state.done[0]?.reason;
  };
  for (const pair of ['GBPUSD', 'USDCAD'] as const) for (const dir of [1, -1] as const) {
    it(`are where the bot really closes: ${pair} ${dir > 0 ? 'buy' : 'sell'}`, () => {
      const round = { pair, dir, fee: -0.24, lot: 0.01, maxLoss: 12, legs: Array.from({ length: 4 }, () => ({ open: 1.3, result: null })) } as Round;
      const x = roundLevels(round, 1, 4)!;
      const hair = dir * 0.000002;
      expect(run(pair, dir, x.cashOut - hair)).toBeUndefined();
      expect(run(pair, dir, x.cashOut + hair)).toBe('cash out');
      expect(run(pair, dir, x.maxLoss + hair)).toBeUndefined();
      expect(run(pair, dir, x.maxLoss - hair)).toBe('max loss');
    });
  }
});
