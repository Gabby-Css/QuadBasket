/** The owner's rules: trade in the hours they choose, $4 take profit, $10 stop loss on each trade, profit kept after $1, no time limit. */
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
  test('a jump past the target cashes out all 4', () => {
    const { bot, t } = running();
    bot.tick('EURUSD', t + 60, 1.1060);
    expect(bot.state.done[0].reason).toBe('cash out');
    expect(bot.state.done[0].result).toBeGreaterThanOrEqual(16);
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

describe('keeping the profit', () => {
  test('a trade that was $1 up ends at +$0.50, not at the stop loss', () => {
    const { bot, t, round } = running();
    const open = round()!.legs[0].open;
    bot.tick('EURUSD', t + 60, open + 0.0015); // $1.50 up on each trade
    expect(round()!.legs.every((l) => l.locked)).toBe(true);
    bot.tick('EURUSD', t + 120, open - 0.005, false); // falls a long way
    expect(bot.state.done).toMatchObject([{ reason: 'profit kept', result: 2 }]);
  });
  test('a trade that never got there still stops at −$10', () => {
    const { bot, t, round } = running();
    const open = round()!.legs[0].open;
    bot.tick('EURUSD', t + 60, open + 0.0009); // under $1 up
    bot.tick('EURUSD', t + 120, open - 0.02, false);
    expect(bot.state.done).toMatchObject([{ reason: 'max loss', result: -40 }]);
  });
  test('with the lock off the stop stays where it was', () => {
    const { bot, t, round } = running({ lockAt: 0 });
    const open = round()!.legs[0].open;
    bot.tick('EURUSD', t + 60, open + 0.0015);
    bot.tick('EURUSD', t + 120, open - 0.0005);
    expect(round()!.legs.every((l) => l.result == null)).toBe(true);
  });
  test('the target is $4 on each trade', () => {
    const { bot, t, round } = running();
    bot.tick('EURUSD', t + 60, round()!.legs[0].open + 0.005, false);
    expect(bot.state.done).toMatchObject([{ reason: 'cash out', result: 16 }]);
  });
});

describe('switching off after winning', () => {
  const win = (set: Partial<Settings> = {}) => {
    const x = running(set);
    const seen: string[] = [];
    x.bot.onEvent = (e) => seen.push(e.type);
    x.bot.tick('EURUSD', x.t + 60, x.round()!.legs[0].open + 0.005, false);
    return { ...x, seen };
  };
  test('two winning trades or more switch the bot off, and it stays off', () => {
    const { bot, t, seen, round } = win();
    expect(bot.state.paused).toBe(true);
    expect(bot.state.stopped).toBe(4);
    expect(seen).toEqual(['close', 'stopped']);
    bot.tick('EURUSD', t + 3600, 1.101);
    expect(round()).toBeNull();
  });
  test('8 waits for two winning rounds', () => {
    const { bot } = win({ stopAfterWins: 8 });
    expect(bot.state.paused).toBe(false);
    expect(bot.state.wins).toBe(4);
  });
  test('never, and losses do not count', () => {
    expect(win({ stopAfterWins: 0 }).bot.state.paused).toBe(false);
    const x = running();
    x.bot.tick('EURUSD', x.t + 60, x.round()!.legs[0].open - 0.02);
    expect(x.bot.state.paused).toBe(false);
  });
});

describe('settings saved by 1.3', () => {
  test('the $1 target becomes $4, choices stay', () => {
    expect(upgrade({ target: 1, riskPct: 2, maxLoss: 12 }, 2)).toEqual({ target: 4, riskPct: 2, maxLoss: 12 });
    expect(upgrade({ target: 2 }, 2)).toEqual({ target: 2 });
    expect(upgrade({ target: 1 }, 3)).toEqual({ target: 1 });
  });
});
