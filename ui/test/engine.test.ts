import { describe, expect, test } from 'vitest';
import { newYork, nextWindow, nyOffset } from '../src/bot/clock';
import { Bot, DEFAULTS, freshState, type BotEvent, type Settings } from '../src/bot/engine';
import { synth } from './synth';
import { OLD } from './old-rules';

const WED = Date.UTC(2026, 0, 14, 15) / 1000; // Wednesday 10:00 in New York
function ready(set: Partial<Settings> = {}, balance = 1000, dir = 1, at = WED) {
  const bot = new Bot({ ...DEFAULTS, ...OLD, pairs: ['EURUSD'], entry: 'nonstop', ...set }, freshState(balance));
  let p = 1.1;
  for (let i = 300; i > 0; i--) { bot.learn('EURUSD', { t: at - i * 300, o: p, h: p, l: p, c: (p += dir * 0.000005) }); }
  const ev: BotEvent[] = [];
  bot.onEvent = (e) => ev.push(e);
  let t = at;
  const go = (price: number, sec = 1) => { t += sec; bot.tick('EURUSD', t, price); };
  return { bot, go, ev, p, now: () => t, round: () => bot.state.pairs.EURUSD!.round };
}

const EVENING = { hours: 'evening', from: 8, to: 22 } as const;

describe('a round', () => {
  test('opens exactly 4 trades and starts at minus the spread', () => {
    const r = ready(); r.go(r.p);
    expect(r.round()!.legs.length).toBe(4);
    expect(r.bot.roundNow('EURUSD')).toBeCloseTo(-0.4, 5);
    for (let i = 0; i < 50; i++) r.go(r.p);
    expect(r.ev.length).toBe(1);
  });
  test('$1 on each trade closes the round at +$4', () => {
    const r = ready(); r.go(r.p); r.go(r.p + 0.00109); expect(r.round()).toBeTruthy();
    r.go(r.p + 0.0011); expect(r.bot.state.done[0]).toMatchObject({ result: 4, reason: 'cash out' }); expect(r.bot.state.balance).toBe(1004);
  });
  test('$1 on all four together closes at +$1', () => {
    const r = ready({ cash: 'total' }); r.go(r.p); r.go(r.p + 0.00034); expect(r.round()).toBeTruthy();
    r.go(r.p + 0.00035); expect(r.bot.state.done[0].result).toBe(1);
  });
  test('stops at the max loss, then rests an hour', () => {
    const r = ready(); r.go(r.p); r.go(r.p - 0.0029); expect(r.bot.state.done[0]).toMatchObject({ result: -12, reason: 'max loss' });
    r.go(r.p, 3000); expect(r.round()).toBeNull(); r.go(r.p, 700); expect(r.round()).toBeTruthy();
  });
  test('a jump past the limit is counted at the real price', () => {
    const r = ready(); r.go(r.p); r.go(r.p - 0.006); expect(r.bot.state.done[0].result).toBeCloseTo(-24.4, 2);
  });
  test('sells mirror buys', () => {
    const r = ready({}, 1000, -1); r.go(r.p); expect(r.round()!.dir).toBe(-1); r.go(r.p - 0.0011); expect(r.bot.state.done[0].result).toBe(4);
  });
  test('time limit and weekend close it', () => {
    const r = ready({ maxMinutes: 30 }); r.go(r.p); r.go(r.p, 1799); expect(r.round()).toBeTruthy(); r.go(r.p, 1); expect(r.bot.state.done[0].reason).toBe('time limit');
    const f = ready({ maxMinutes: 1440 }, 1000, 1, Date.UTC(2026, 0, 16, 20) / 1000); f.bot.earlyFriday = false; f.go(f.p); f.go(f.p, 6298); expect(f.round()).toBeTruthy(); f.go(f.p, 2); expect(f.bot.state.done[0].reason).toBe('weekend');
  });
  test('changing settings does not move an open round', () => {
    const r = ready(); r.go(r.p); r.bot.settings = { ...r.bot.settings, target: 50, maxLoss: 2, lot: 1 }; r.go(r.p + 0.0011); expect(r.bot.state.done[0].result).toBe(4);
  });
  test('overnight fee: three nights on Wednesday', () => {
    const r = ready({ maxMinutes: 1440 }); r.go(r.p); r.go(r.p, 7 * 3600 + 60); expect(r.round()!.fee).toBeCloseTo(-0.72, 5);
  });
  test('close now', () => { const r = ready(); r.go(r.p); r.bot.closeNow('EURUSD', r.now()); expect(r.bot.state.done[0]).toMatchObject({ result: -0.4, reason: 'closed by you' }); });
});

describe('safety', () => {
  test('small balance is refused', () => { const r = ready({}, 599); r.go(r.p); expect(r.round()).toBeNull(); expect(r.bot.blocked('EURUSD', r.now())).toBe('balance'); const q = ready({}, 600); q.go(q.p); expect(q.round()).toBeTruthy(); });
  test('two losses end the day, the next trading day starts clean', () => {
    const r = ready({ pauseAfterLoss: 0, dayLossPct: 20 }, 5000); let p = r.p;
    for (let i = 0; i < 400; i++) r.go((p -= 0.0001)); expect(r.bot.state.done.length).toBe(2); expect(r.bot.blocked('EURUSD', r.now())).toBe('day');
    r.go(p, 9 * 3600 + 600); r.go(p); expect(r.round()).toBeTruthy();
  });
  test('the drop limit locks the bot until it is unlocked', () => {
    const r = ready({ dropPct: 2, pauseAfterLoss: 0, dayLossPct: 20, dayLossRounds: 10, riskPct: 5 }, 600); let p = r.p;
    for (let i = 0; i < 60; i++) r.go((p -= 0.0001)); expect(r.bot.state.locked).toBe(true); expect(r.ev.at(-1)!.type).toBe('lock');
    const n = r.bot.state.count; for (let i = 0; i < 60; i++) r.go(p); expect(r.bot.state.count).toBe(n); expect(r.round()).toBeNull(); r.bot.unlock(); r.go(p); expect(r.round()).toBeTruthy();
  });
  test('off means no new rounds, but an open round is still looked after', () => { const r = ready(); r.go(r.p); r.bot.state.paused = true; r.go(r.p + 0.0011); expect(r.bot.state.done.length).toBe(1); r.go(r.p); expect(r.round()).toBeNull(); });
  test('bad prices and old prices are ignored', () => { const r = ready(); r.go(r.p); for (const x of [NaN, 0, -1]) r.bot.tick('EURUSD', r.now() + 1, x); r.bot.tick('EURUSD', r.now() - 100, 2); expect(r.bot.state.done.length).toBe(0); });
  test('no new rounds around the day change', () => { const r = ready({}, 1000, 1, Date.UTC(2026, 0, 14, 21, 56) / 1000); r.go(r.p); expect(r.round()).toBeNull(); expect(r.bot.blocked('EURUSD', r.now())).toBe('daychange'); });
});

describe('closing the app changes nothing', () => {
  test('random stops and restarts give the same rounds and balance', () => {
    const prices = synth(200, 11); const set = { ...DEFAULTS, ...OLD, pairs: ['GBPUSD' as const] };
    const a = new Bot(set, freshState(1000)); for (const c of prices) a.candle('GBPUSD', c);
    let b = new Bot(set, freshState(1000)); let k = 1;
    for (let i = 0; i < prices.length; i++) { b.candle('GBPUSD', prices[i]); if (i % (k = (k * 7919) % 5000 + 300) === 0) b = new Bot(set, JSON.parse(JSON.stringify(b.state))); }
    expect(a.state.done.length).toBeGreaterThan(5); expect(b.state).toEqual(a.state);
  });
});

describe('clock', () => {
  test('New York daylight saving 2026 and 2027', () => {
    for (const [iso, off] of [['2026-03-08T06:59:59Z', 5], ['2026-03-08T07:00:00Z', 4], ['2026-11-01T05:59:59Z', 4], ['2026-11-01T06:00:00Z', 5], ['2027-03-14T07:00:00Z', 4]] as const) expect(nyOffset(Date.parse(iso) / 1000)).toBe(off);
  });
  test('agrees with the built-in time zone data', () => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', weekday: 'short' });
    for (let t = Date.UTC(2024, 0, 1) / 1000; t < Date.UTC(2028, 0, 1) / 1000; t += 35_557) { const p = Object.fromEntries(f.formatToParts(t * 1000).map((x) => [x.type, x.value])); const n = newYork(t); expect(n.minute).toBe(+p.hour * 60 + +p.minute); expect(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][n.dow]).toBe(p.weekday); }
  });
  test('next window skips the weekend', () => { const w = nextWindow(Date.UTC(2026, 0, 17, 12) / 1000, EVENING); expect(new Date(w.from * 1000).toISOString()).toBe('2026-01-19T19:00:00.000Z'); expect(new Date(w.to * 1000).toISOString()).toBe('2026-01-19T21:55:00.000Z'); });
});
