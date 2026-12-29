/** The owner's rules: trade in the hours they choose, $1 take profit and $10 stop loss on each trade, no time limit. */
import { describe, expect, test } from 'vitest';
import { inHours, nextWindow } from '../src/bot/clock';
import { Bot, DEFAULTS, freshState, upgrade, type Candle, type Settings } from '../src/bot/engine';

const at = (s: string) => Date.parse(s + 'Z') / 1000; // tests run with TZ unset or UTC
const own = (from: number, to: number) => ({ hours: 'own' as const, from, to });
const local = (h: number) => new Date(2026, 0, 20, h, 30).getTime() / 1000; // a Tuesday, on this computer's clock

describe('trading hours', () => {
  test('any time: every hour of a weekday except the day change', () => {
    for (const h of [0, 3, 9, 13, 19, 21]) expect(nextWindow(at(`2026-01-20T${String(h).padStart(2, '0')}:00:00`), DEFAULTS).open).toBe(true);
    expect(nextWindow(at('2026-01-20T22:30:00'), DEFAULTS)).toMatchObject({ open: false, from: at('2026-01-21T00:00:00') });
  });
  test('own hours, over midnight, and the same hour twice', () => {
    expect(inHours(own(9, 12), local(9))).toBe(true);
    expect(inHours(own(9, 12), local(12))).toBe(false);
    expect(inHours(own(22, 2), local(23))).toBe(true);
    expect(inHours(own(22, 2), local(1))).toBe(true);
    expect(inHours(own(22, 2), local(12))).toBe(false);
    expect(inHours(own(7, 7), local(15))).toBe(true);
  });
  test('the next window of own hours', () => {
    const w = nextWindow(local(6), own(9, 12));
    expect(w.open).toBe(false);
    expect(new Date(w.from * 1000).getHours()).toBe(9);
    expect(new Date(w.to * 1000).getHours()).toBe(12);
  });
});

function running(set: Partial<Settings> = {}) {
  const bot = new Bot({ ...DEFAULTS, pairs: ['EURUSD'], entry: 'nonstop', ...set }, freshState(1000));
  const flat: Candle = { t: 0, o: 1.1, h: 1.1, l: 1.1, c: 1.1 };
  let t = at('2026-01-19T06:00:00') - 300 * 400;
  for (let i = 0; i < 400; i++, t += 300) bot.learn('EURUSD', { ...flat, t, c: 1.1 + i * 1e-6 });
  bot.tick('EURUSD', t, 1.1004);
  return { bot, t, round: () => bot.state.pairs.EURUSD!.round };
}

describe('take profit and stop loss on each trade', () => {
  test('a new round holds $10 of risk on each of its 4 trades', () => {
    const r = running().round()!;
    expect(r.legs).toHaveLength(4);
    expect(r.maxLoss / 4).toBe(10);
    expect(r.maxMinutes).toBe(0);
  });
  test('stays open for days without a time limit, then stops at −$10 a trade', () => {
    const { bot, t, round } = running();
    const open = round()!.legs[0].open;
    bot.tick('EURUSD', t + 2 * 86_400, open - 0.005); // 50 pips against it, two days later
    expect(round()).not.toBeNull();
    bot.tick('EURUSD', t + 2 * 86_400 + 1, open - 0.0100, false);
    expect(bot.state.done.at(-1)).toMatchObject({ reason: 'max loss' });
    expect(bot.state.done.at(-1)!.result).toBeCloseTo(-40, 0);
  });
  test('takes $1 on each trade', () => {
    const { bot, t } = running();
    bot.tick('EURUSD', t + 60, 1.1020);
    expect(bot.state.done[0].reason).toBe('cash out');
    expect(bot.state.done[0].result).toBeGreaterThanOrEqual(4);
  });
  test('hours ending leaves the open round alone', () => {
    const { bot, t, round } = running();
    const hour = new Date((t + 7200) * 1000).getHours();
    bot.settings = { ...bot.settings, ...own((hour + 5) % 24, (hour + 6) % 24) };
    bot.tick('EURUSD', t + 7200, round()!.legs[0].open - 0.001);
    expect(round()).not.toBeNull();
    expect(bot.blocked('EURUSD', t + 7200)).toBe('hours');
  });
});

describe('settings saved by an older version', () => {
  test('the old standard moves to the new one', () => {
    expect(upgrade({ maxLoss: 12, maxMinutes: 480, riskPct: 2, dayLossPct: 2 })).toEqual({ maxLoss: 40, maxMinutes: 0, riskPct: 5, dayLossPct: 8 });
  });
  test('what the user chose stays', () => {
    expect(upgrade({ maxLoss: 20, maxMinutes: 60, riskPct: 3, dayLossPct: 4, target: 2 })).toEqual({ maxLoss: 20, maxMinutes: 60, riskPct: 3, dayLossPct: 4, target: 2 });
  });
});
