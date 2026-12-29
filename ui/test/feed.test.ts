import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bot, DEFAULTS, freshState } from '../src/bot/engine';
import { Feed, FeedError, afterWeekend } from '../src/bot/feed';
import { nextWindow } from '../src/bot/clock';
import { OLD_SMART } from './old-rules';

const at = (s: string) => Date.parse(s + 'Z') / 1000;
const open = (t: number) => { const d = new Date(t * 1000); const m = d.getUTCHours() * 60 + d.getUTCMinutes(); const w = d.getUTCDay(); return w > 0 && w < 6 && !(w === 5 && m > 1255); };

/** Answers like the real server on 28 December 2026: the last 2,000 candles in the range at most, end included. */
class Fake extends Feed {
  calls = 0; limit = 0;
  override async ask(m: Record<string, any>) {
    this.calls++;
    if (this.limit-- > 0) throw new FeedError('slow down', 'RateLimit');
    const c = [];
    for (let t = m.start; t <= Number(m.end); t += 60) if (open(t)) c.push({ epoch: t, open: 1.1, high: 1.1, low: 1.1, close: 1.1 });
    return { candles: c.slice(-Math.min(m.count, 2000)) };
  }
}

afterEach(() => { vi.useRealTimers(); });

describe('price history', () => {
  it('misses no open minute over a month', async () => {
    const f = new Fake(); const a = at('2026-11-10T07:13:00'); const b = at('2026-12-10T07:13:00');
    const got = (await f.minutes('EURUSD', a, b)).map((c) => c.t);
    const want = []; for (let t = a; t < b; t += 60) if (open(t)) want.push(t);
    expect(got).toEqual(want);
    expect(f.calls).toBeLessThan(20);
  });
  it('asks for old prices nine times a minute at most, and for new ones at once', async () => {
    vi.useFakeTimers({ now: at('2026-12-28T08:00:00') * 1000 });
    const times: number[] = [];
    class Slow extends Fake { override ask(m: Record<string, any>) { times.push(Date.now() / 1000); return super.ask(m); } }
    const f = new Slow(); const a = at('2026-06-01T00:00:00');
    const go = f.candles('EURUSD', 300, a, a + 170 * 86_400);
    await vi.runAllTimersAsync(); await go;
    const old = times.length; expect(old).toBeGreaterThan(20);
    for (const t of times) expect(times.filter((x) => x >= t && x < t + 60).length).toBeLessThan(18); // old ones paced, the last few are new
    expect(times.slice(0, 18).filter((x) => x < times[0] + 60).length).toBe(9);
    const t0 = Date.now(); await f.minutes('EURUSD', at('2026-11-20T00:00:00'), at('2026-12-20T00:00:00')); expect(Date.now()).toBe(t0);
  });
  it('waits a full minute when the server says slow down', async () => {
    vi.useFakeTimers({ now: at('2026-12-28T08:00:00') * 1000 });
    const f = new Fake(); f.limit = 1; const t0 = Date.now();
    const go = f.minutes('EURUSD', at('2026-12-15T00:00:00'), at('2026-12-15T05:00:00'));
    await vi.runAllTimersAsync(); expect((await go).length).toBe(300); expect(Date.now() - t0).toBe(61_000);
  });
  it('jumps over the weekend only', () => {
    expect(afterWeekend(at('2026-12-11T23:59:00'))).toBe(at('2026-12-11T23:59:00'));
    expect(afterWeekend(at('2026-12-12T00:00:00'))).toBe(at('2026-12-13T20:00:00'));
    expect(afterWeekend(at('2026-12-13T19:59:00'))).toBe(at('2026-12-13T20:00:00'));
    expect(afterWeekend(at('2026-12-13T20:00:00'))).toBe(at('2026-12-13T20:00:00'));
  });
});

describe('Friday', () => {
  const day = (s: string) => new Date(nextWindow(at(s), { hours: 'evening', from: 8, to: 22 }).to * 1000).toISOString().slice(0, 16);
  it('stops at 20:00 GMT in winter and in summer', () => {
    expect(day('2026-12-11T12:00:00')).toBe('2026-12-11T20:00');
    expect(day('2026-07-10T12:00:00')).toBe('2026-07-10T20:00');
    expect(day('2026-12-10T12:00:00')).toBe('2026-12-10T21:55');
    const b = new Bot({ ...DEFAULTS, ...OLD_SMART, pairs: ['EURUSD'] }, freshState(1000));
    expect(b.blocked('EURUSD', at('2026-12-11T19:59:00'))).toBe('');
    expect(b.blocked('EURUSD', at('2026-12-11T20:00:00'))).toBe('weekend');
    expect(b.blocked('EURUSD', at('2026-12-10T20:30:00'))).toBe('');
  });
  it('closes an open round before the last price of the week', () => {
    const b = new Bot({ ...DEFAULTS, ...OLD_SMART, pairs: ['EURUSD'], entry: 'nonstop', target: 50, maxLoss: 20 }, freshState(10_000));
    let t = at('2026-12-10T12:00:00'); let i = 0;
    for (; t < at('2026-12-11T19:59:00'); t += 60) { const p = 1.1 + 0.0002 * Math.sin(i++ / 40); b.candle('EURUSD', { t, o: p, h: p, l: p, c: p }); }
    expect(b.state.pairs.EURUSD?.round).toBeTruthy();
    for (; t <= at('2026-12-11T20:54:00'); t += 60) b.candle('EURUSD', { t, o: 1.1, h: 1.1, l: 1.1, c: 1.1 });
    expect(b.state.pairs.EURUSD?.round).toBeNull();
    expect(b.state.done.at(-1)?.reason).toBe('weekend');
    expect(b.state.done.at(-1)?.closed).toBe(at('2026-12-11T20:45:00'));
  });
});
