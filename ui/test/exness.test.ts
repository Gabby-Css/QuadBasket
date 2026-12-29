import * as ed from '@noble/ed25519';
import { describe, expect, test } from 'vitest';
import { DEFAULTS, type Settings } from '../src/bot/engine';
import { Exness, serverAddress } from '../src/exness/api';
import { readKey, signedHeaders } from '../src/exness/sign';
import { Trader, emptyLive, instrumentFor, type LiveSaved } from '../src/exness/trader';
import { MockExness } from './mock-exness';
import { OLD } from './old-rules';

/** The worked example in Exness's signing guide: a made-up key, public on their site. */
const DOC_KEY = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
const DOC_PEM = '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g\n-----END PRIVATE KEY-----';

const WED = Date.UTC(2026, 0, 14, 15) / 1000; // Wednesday 10:00 in New York
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

describe('signing', () => {
  test('matches the example in the Exness guide, byte for byte', () => {
    const h = signedHeaders({ id: 'exnsk-synthetic-example', seed: readKey(DOC_KEY) }, 'GET', '/v1/trading/access-point?account_id=123456', '', '', 1773656070123);
    expect(h['EXN-SIGN']).toBe('l-H_Acia8YoTjKFMg-3fon3NOEX8TalNVA7c01DQ9dHb7pVBJC4y06qC-DbpETzh1KToiOprqEV6uzN3t69ICQ');
  });
  test('reads the key as hex, as half hex and as PEM', () => {
    const seed = readKey(DOC_KEY);
    expect(readKey('  ' + DOC_KEY.toUpperCase() + '\n')).toEqual(seed);
    expect(readKey(DOC_KEY.slice(0, 64))).toEqual(seed);
    expect(readKey(DOC_PEM)).toEqual(seed);
  });
  test('a damaged or wrong key says so', () => {
    expect(() => readKey(DOC_KEY.slice(0, -1) + (DOC_KEY.endsWith('a') ? 'b' : 'a'))).toThrow('damaged');
    expect(() => readKey(DOC_KEY.slice(0, 100))).toThrow('does not look like');
    expect(() => readKey('my password')).toThrow('does not look like');
  });
  test('only Exness servers are accepted', () => {
    expect(serverAddress(' https://Trade1.exness-api.com/v1 ')).toBe('https://trade1.exness-api.com');
    for (const bad of ['evil.com', 'exness.com.evil.com', 'evilexness.com', 'http://x.exness.com', 'a@exness.com', 'x.exness.com:8080', ''])
      expect(() => serverAddress(bad), bad).toThrow();
  });
  test('market names with the account letter', () => {
    expect(instrumentFor('XAUUSD', ['XAUUSDm', 'EURUSDm'])).toBe('XAUUSDm');
    expect(instrumentFor('EURUSD', ['EURUSD', 'EURUSDm'])).toBe('EURUSD');
    expect(instrumentFor('EURUSD', ['EURUSD_x10', 'EURUSDM'])).toBeUndefined();
  });
});

async function rig(set: Partial<Settings> = {}, prep: (m: MockExness) => void = () => {}, saved: LiveSaved = emptyLive(), shared?: { m: MockExness; clock: { t: number } }) {
  const clock = shared?.clock ?? { t: WED };
  const m = shared?.m ?? new MockExness(() => clock.t);
  prep(m);
  const settings: Settings = { ...DEFAULTS, ...OLD, pairs: ['EURUSD'], entry: 'nonstop', ...set };
  const signal: { dir: 1 | -1; bar: number } = { dir: 1, bar: WED - 300 };
  const told: string[] = [];
  let store = '';
  let full = false;
  const trader = new Trader(saved, {
    settings: () => settings,
    now: () => clock.t,
    signal: (p) => (settings.pairs.includes(p) ? signal : null),
    save: (s) => { if (full) return false; store = JSON.stringify(s); return true; },
    changed: () => {},
    tell: (title) => told.push(title),
    sleep: async (ms) => { clock.t += ms / 1000; },
  });
  const api = () => new Exness({ id: 'exnsk-synthetic-example', seed: readKey(DOC_KEY) }, '141593265', 'https://api.exness-api.com', m.http, () => clock.t);
  const connect = () => trader.connect(api(), { keyId: 'exnsk-synthetic-example', gateway: 'https://api.exness-api.com' });
  const step = async (sec = 6) => { clock.t += sec; await trader.step(); };
  return { trader, m, clock, settings, signal, told, connect, step, stored: () => JSON.parse(store) as LiveSaved, fill: () => { full = true; } };
}
const running = async (...a: Parameters<typeof rig>) => { const r = await rig(...a); await r.connect(); r.trader.setAuto(true); await r.step(); return r; };

describe('the account', () => {
  test('connects, finds the markets and opens nothing while the switch is off', async () => {
    const r = await rig();
    await r.connect();
    expect(r.trader.status).toBe('on');
    expect(r.trader.markets.EURUSD).toBe('EURUSDm');
    expect(r.trader.account).toMatchObject({ demo: true, balance: 1000 });
    await r.step(60);
    expect(r.m.orders.length).toBe(0);
  });
  test('every request is signed with the key, and the key itself never leaves', async () => {
    const r = await running();
    const pub = ed.getPublicKey(readKey(DOC_KEY));
    expect(r.m.requests.length).toBeGreaterThan(8);
    for (const q of r.m.requests) {
      expect(ed.verify(unb64(q.headers['EXN-SIGN']!), unb64(q.headers['EXN-DATA']!), pub)).toBe(true);
      const data = JSON.parse(new TextDecoder().decode(unb64(q.headers['EXN-DATA']!)));
      expect([data.method, data.path]).toEqual([q.method, q.path]);
      expect(JSON.stringify(q)).not.toContain(DOC_KEY.slice(0, 64));
    }
    const keys = r.m.requests.filter((q) => q.method !== 'GET').map((q) => q.headers['EXN-IDEMPOTENCY-KEY']);
    expect(new Set(keys).size).toBe(keys.length);
  });
  test('refuses accounts that are not in dollars', async () => {
    const r = await rig({}, (m) => { m.currency = 'EUR'; });
    await expect(r.connect()).rejects.toThrow('dollar');
    expect(r.trader.status).toBe('trouble');
    expect(r.trader.saved.account).toBe('');
  });
  test('an account that does not say it is a demo counts as real money', async () => {
    const r = await running({}, (m) => { m.demo = undefined; });
    expect(r.trader.real).toBe(true);
    expect(r.m.orders.length).toBe(0);
    expect(r.trader.unlock('go live')).toBe(false);
    await r.step(40);
    expect(r.m.orders.length).toBe(0);
    expect(r.trader.unlock(' GO LIVE ')).toBe(true);
    await r.step(40);
    expect(r.m.orders.length).toBe(4);
  });
});

describe('a round on the account', () => {
  test('4 trades, each with a stop loss and take profit at Exness', async () => {
    const r = await running();
    expect(r.m.orders.length).toBe(4);
    for (const o of r.m.orders) {
      expect(o).toMatchObject({ instrument: 'EURUSDm', side: 'buy', volume: '0.01' });
      // $12 over 4 trades of 0.01 lot = 30 pips; $1 each = 10 pips
      expect(Number(o.stop_loss_price)).toBeCloseTo(1.10005 - 0.003, 4);
      expect(Number(o.take_profit_price)).toBeCloseTo(1.10005 + 0.001, 4);
    }
    expect(r.trader.rounds[0]).toMatchObject({ status: 'open', sent: 4 });
    await r.step(60);
    expect(r.m.orders.length).toBe(4);
    expect(r.trader.profit.EURUSD).toBeCloseTo(-0.4, 2);
  });
  test('the standard rules send a $10 stop loss and a $1 target on every trade', async () => {
    const r = await running({ maxLoss: DEFAULTS.maxLoss, riskPct: DEFAULTS.riskPct, maxMinutes: DEFAULTS.maxMinutes });
    expect(r.m.orders.length).toBe(4);
    for (const o of r.m.orders) {
      expect(Number(o.stop_loss_price)).toBeCloseTo(1.10005 - 0.01, 4); // 100 pips at 0.01 lot
      expect(Number(o.take_profit_price)).toBeCloseTo(1.10005 + 0.001, 4);
    }
    await r.step(3 * 86_400 - 3600 * 24); // two days on, no time limit closes anything
    expect(r.trader.rounds[0]).toMatchObject({ status: 'open' });
  });
  test('when the targets are hit at Exness the round is booked from its history', async () => {
    const r = await running();
    r.m.move('EURUSDm', 1.102);
    expect(r.m.positions.length).toBe(0);
    await r.step();
    expect(r.trader.rounds.length).toBe(0);
    expect(r.trader.history[0]).toMatchObject({ result: 4, reason: 'cash out', balance: 1004 });
    expect(r.trader.saved.books!.balance).toBe(1004);
  });
  test('a stop out is booked as a loss and the market rests', async () => {
    const r = await running();
    r.m.move('EURUSDm', 1.09);
    await r.step();
    expect(r.trader.history[0]).toMatchObject({ result: -12, reason: 'max loss' });
    await r.step(120);
    expect(r.m.orders.length).toBe(4);
    expect(r.trader.blocked('EURUSD')).toBe('resting');
  });
  test('one refused order: the other two are closed again, nothing is left open', async () => {
    const r = await running({}, (m) => { m.refuseOrder = 3; });
    await r.step();
    expect(r.m.orders.length).toBe(3);
    expect(r.m.positions.length).toBe(0);
    expect(r.trader.rounds.length).toBe(0);
    expect(r.trader.history[0]!.reason).toBe('could not open all 4 trades');
    expect(r.told).toContain('Could not open all 4 trades');
  });
  test('a lost reply never sends the order again, and the unseen trade is found and closed', async () => {
    const r = await running({}, (m) => { m.loseReplyOf = 2; });
    await r.step();
    expect(r.m.orders.length).toBe(2);
    expect(r.m.positions.length).toBe(0);
    expect(r.trader.rounds.length).toBe(0);
  });
  test('the line dropping in the middle: what opened is closed when it comes back', async () => {
    const r = await running({}, (m) => { m.offlineAfter = 2; });
    expect(r.m.positions.length).toBe(2);
    expect(r.stored().rounds.EURUSD).toMatchObject({ status: 'opening', sent: 2 });
    r.trader.setAuto(false);
    r.m.fail = null;
    await r.step(20);
    await r.step(20);
    expect(r.m.positions.length).toBe(0);
    expect(r.trader.rounds.length).toBe(0);
    expect(r.trader.history[0]!.reason).toBe('could not open all 4 trades');
    expect(r.m.orders.length).toBe(2);
  });
  test('the app closing in the middle: a restart picks the trades up and closes them', async () => {
    const a = await running({}, (m) => { m.offlineAfter = 2; });
    const kept = a.stored();
    a.m.fail = null;
    const b = await rig({}, () => {}, kept, { m: a.m, clock: a.clock });
    await b.connect();
    await b.step();
    await b.step(100);
    expect(b.m.positions.length).toBe(0);
    expect(b.trader.rounds.length).toBe(0);
    expect(b.m.orders.length).toBe(2);
  });
  test('never touches trades it did not open', async () => {
    let hand!: ReturnType<MockExness['put']>;
    const r = await running({}, (m) => { hand = m.put('EURUSDm', 'buy'); });
    expect(r.m.orders.length).toBe(0);
    expect(r.trader.passed.EURUSD).toContain('Another trade');
    r.m.shut(hand);
    await r.step(40);
    expect(r.m.orders.length).toBe(4);
    const other = r.m.put('GBPUSDm', 'sell');
    await r.trader.closeRound('EURUSD');
    await r.step();
    expect(r.m.positions).toEqual([other]);
    expect(r.trader.history.at(-1)!.reason).toBe('closed by you');
  });
  test('“together” mode cashes out all four at the target', async () => {
    const r = await running({ cash: 'total' });
    r.m.mid.EURUSDm = 1.1004; // +1.40 together, below each trade's own target
    await r.step();
    await r.step();
    expect(r.m.positions.length).toBe(0);
    expect(r.trader.history[0]).toMatchObject({ reason: 'cash out' });
    expect(r.trader.history[0]!.result).toBeCloseTo(1.2, 1);
  });
  test('“together” mode: one trade closing closes the rest', async () => {
    const r = await running({ cash: 'total' });
    r.m.shut(r.m.positions[0]!);
    await r.step();
    await r.step();
    expect(r.m.positions.length).toBe(0);
  });
  test('the time limit closes the round', async () => {
    const r = await running({ maxMinutes: 30 });
    await r.step(30 * 60);
    await r.step();
    expect(r.m.positions.length).toBe(0);
    expect(r.trader.history[0]!.reason).toBe('time limit');
  });
  test('a wide spread is passed over', async () => {
    const r = await running({}, (m) => { m.spread = 0.0004; });
    expect(r.m.orders.length).toBe(0);
    expect(r.trader.passed.EURUSD).toContain('Spread');
  });
  test('too little money for the max loss opens nothing', async () => {
    const r = await running({}, (m) => { m.balance = 500; });
    expect(r.m.orders.length).toBe(0);
    expect(r.trader.blocked('EURUSD')).toBe('balance');
  });
  test('gold: 100 ounces a lot, rounded to its own digits', async () => {
    const r = await running({ pairs: ['XAUUSD'], maxLoss: 16 }, (m) => { m.spread = 0.0001; });
    expect(r.m.orders.length).toBe(4);
    expect(r.m.orders[0]).toMatchObject({ instrument: 'XAUUSDm' });
    expect(Number(r.m.orders[0].take_profit_price)).toBeCloseTo(2000.2 + 1, 2);
    expect(Number(r.m.orders[0].stop_loss_price)).toBeCloseTo(2000.2 - 4, 2);
  });
  test('slows down when told to, and stops when the key is refused', async () => {
    const r = await running();
    r.m.fail = 'rate';
    await r.step();
    expect(r.trader.note).toContain('slow down');
    const n = r.m.requests.length;
    await r.step(30);
    expect(r.m.requests.length).toBe(n);
    r.m.fail = 'auth';
    await r.step(40);
    expect(r.trader.status).toBe('trouble');
    expect(r.told).toContain('Exness connection stopped');
    r.m.fail = null;
    await r.connect();
    expect(r.trader.status).toBe('on');
    expect(r.trader.rounds.length).toBe(1);
  });
  test('disconnecting forgets the account and leaves trades to their stops', async () => {
    const r = await running();
    await r.trader.disconnect();
    expect(r.stored()).toMatchObject({ account: '', keyId: '', auto: false, unlocked: false, rounds: {}, books: null });
    expect(r.m.positions.length).toBe(4);
  });
  test('smart mode ignores a signal that was there before the switch went on', async () => {
    const r = await rig({ entry: 'smart' });
    await r.connect();
    r.signal.bar = r.clock.t - 10;
    r.trader.setAuto(true);
    await r.step(1);
    expect(r.m.orders.length).toBe(0);
  });

  // Each of these was found by an independent review of the money code.
  test('a pause between two orders stops the rest: none goes out at an old price', async () => {
    const r = await rig();
    await r.connect();
    r.trader.setAuto(true);
    const real = r.m.put.bind(r.m);
    r.m.put = (...a) => { const p = real(...a); r.clock.t += 3 * 3600; r.m.put = real; return p; };
    await r.step();
    expect(r.m.orders.length).toBe(1);
    expect(r.m.positions.length).toBe(0);
    expect(r.told).toContain('Could not open all 4 trades');
  });
  test('switching off while the orders go out stops the rest', async () => {
    const r = await rig();
    await r.connect();
    r.trader.setAuto(true);
    const real = r.m.put.bind(r.m);
    r.m.put = (...a) => { r.trader.setAuto(false); return real(...a); };
    await r.step();
    expect(r.m.orders.length).toBe(1);
    expect(r.m.positions.length).toBe(0);
  });
  test('nothing is sent when the order cannot be written down', async () => {
    const r = await rig();
    await r.connect();
    r.trader.setAuto(true);
    r.fill();
    await r.step();
    expect(r.m.orders.length).toBe(0);
  });
  test('an answer that leaves trades out does not end the round', async () => {
    const r = await running();
    const all = r.m.positions.splice(0);
    await r.step();
    expect(r.trader.rounds.length).toBe(1);
    r.m.positions.push(...all);
    await r.step(40);
    expect(r.trader.rounds[0]).toMatchObject({ status: 'open' });
    expect(r.trader.settling).toBe(false);
    expect(r.trader.history.length).toBe(0);
    expect(r.m.orders.length).toBe(4);
  });
  test('a late history: nothing new opens until the loss is counted', async () => {
    const r = await running({ pairs: ['EURUSD', 'GBPUSD'], maxLoss: 12 });
    const n = r.m.orders.length;
    r.m.move('EURUSDm', 1.09);
    const held = r.m.deals.splice(0);
    await r.step(120);
    expect(r.trader.settling).toBe(true);
    expect(r.trader.history.length).toBe(0);
    expect(r.m.orders.length).toBe(n);
    r.m.deals.push(...held);
    await r.step();
    expect(r.trader.history[0]).toMatchObject({ pair: 'EURUSD', result: -12, reason: 'max loss' });
  });
  test('a history that never comes is counted as a full loss, and said so', async () => {
    const r = await running();
    r.m.move('EURUSDm', 1.102);
    r.m.deals.length = 0;
    await r.step();
    await r.step(700);
    expect(r.trader.history[0]).toMatchObject({ result: -12, reason: 'result not confirmed', balance: 1004 });
    expect(r.told).toContain('Check this result');
  });
  test('a trade placed by hand after a lost order is left alone', async () => {
    const r = await rig();
    await r.connect();
    r.trader.setAuto(true);
    // the second order never arrives, and a minute later the person opens the same trade by hand
    const put = r.m.put.bind(r.m);
    let n = 0;
    r.m.put = (...a) => { if (++n === 2) { r.m.fail = 'offline'; throw new Error('lost on the way'); } return put(...a); };
    await r.step();
    r.m.put = put;
    r.m.fail = null;
    r.trader.setAuto(false);
    r.clock.t += 60;
    const hand = r.m.put('EURUSDm', 'buy');
    await r.step(20);
    await r.step(60);
    expect(r.m.positions).toEqual([hand]);
    expect(r.told).toContain('Check Exness now');
  });
  test('a trade with someone else’s comment is never adopted', async () => {
    const r = await rig();
    await r.connect();
    r.trader.setAuto(true);
    const put = r.m.put.bind(r.m);
    let hand: ReturnType<MockExness['put']>;
    r.m.put = (...a) => { r.m.put = put; hand = Object.assign(put(...a), { comment: 'mine' }); r.m.fail = 'offline'; return put(...a); };
    await r.step();
    r.m.fail = null;
    r.trader.setAuto(false);
    await r.step(20);
    await r.step(100);
    expect(r.m.positions).toContain(hand!);
  });
  test('part of a trade closed by hand counts only what is left', async () => {
    const r = await running();
    r.m.mid.EURUSDm = 1.1008;
    for (const p of r.m.positions.slice(0, 2)) p.volume = '0.005';
    await r.step();
    expect(r.trader.profit.EURUSD).toBeCloseTo(0.0007 * 1000 * 3, 2);
  });
  test('“close” while offline says nothing was closed', async () => {
    const r = await running();
    r.m.fail = 'auth';
    await r.step(40);
    await r.trader.closeRound('EURUSD');
    expect(r.told).toContain('Not closed');
    expect(r.trader.rounds[0]!.status).toBe('open');
  });
  test('disconnecting does not reset the lock, the day’s losses or the open rounds', async () => {
    const r = await running({ pairs: ['EURUSD'] });
    r.m.move('EURUSDm', 1.09);
    await r.step();
    await r.trader.disconnect();
    await r.connect();
    expect(r.trader.history[0]).toMatchObject({ result: -12 });
    expect(r.trader.blocked('EURUSD')).toBe('resting');
    expect(r.trader.saved).toMatchObject({ auto: false, unlocked: false });
  });
  test('open rounds are watched again after reconnecting the same account', async () => {
    const r = await running();
    await r.trader.disconnect();
    await r.connect();
    expect(r.trader.rounds[0]).toMatchObject({ pair: 'EURUSD', status: 'open' });
    await r.step();
    expect(r.m.orders.length).toBe(4);
  });
  test('an instant-execution account gets the price with the order', async () => {
    const r = await rig();
    const http = r.m.http;
    r.m.http = async (method, url, h, b) => { const x = await http(method, url, h, b); return url.endsWith('/conditions') ? { status: 200, body: JSON.stringify({ ...JSON.parse(x.body), exec_mode: 'instant' }) } : x; };
    await r.connect();
    r.trader.setAuto(true);
    await r.step();
    expect(r.m.orders[0].price).toBe('1.10005');
  });

  test('a pause while the price is on its way sends nothing', async () => {
    const r = await rig();
    const http = r.m.http;
    r.m.http = async (method, url, h, b) => { const x = await http(method, url, h, b); if (url.includes('/candles')) r.clock.t += 30; return x; };
    await r.connect();
    r.trader.setAuto(true);
    await r.step();
    expect(r.m.orders.length).toBe(0);
  });
  test('an open-trades list missing while money is held is not read as “all closed”', async () => {
    const r = await rig();
    const http = r.m.http;
    let cut = false;
    r.m.http = async (method, url, h, b) => { const x = await http(method, url, h, b); if (!cut || !url.endsWith('/snapshot')) return x; const { positions, ...rest } = JSON.parse(x.body); return { status: 200, body: JSON.stringify(rest) }; };
    await r.connect();
    r.trader.setAuto(true);
    await r.step();
    cut = true;
    r.m.deals.length = 0;
    await r.step(700);
    await r.step(700);
    expect(r.trader.rounds[0]).toMatchObject({ status: 'open' });
    expect(r.trader.history.length).toBe(0);
  });
  test('when comments show on trades, a hand trade without ours is never taken', async () => {
    const r = await rig();
    await r.connect();
    r.trader.setAuto(true);
    const put = r.m.put.bind(r.m);
    let n = 0;
    // Exness echoes the comment; the second order is lost and the person opens the same trade at once
    let hand: ReturnType<MockExness['put']>;
    r.m.put = (...a) => {
      if (++n !== 2) return Object.assign(put(...a), { comment: 'QuadBasket' });
      hand = put(...a);
      r.m.fail = 'offline';
      throw new Error('lost on the way');
    };
    await r.step();
    r.m.fail = null;
    r.trader.setAuto(false);
    await r.step(20);
    await r.step(100);
    expect(r.m.positions).toEqual([hand!]);
  });
  test('a history that keeps failing cannot hold trading for ever', async () => {
    const r = await running();
    const http = r.m.http;
    r.m.move('EURUSDm', 1.102);
    await r.trader.disconnect();
    r.m.http = async (method, url, h, b) => (url.includes('/deals') ? { status: 400, body: '{"code":2,"error_message":"range"}' } : http(method, url, h, b));
    await r.connect();
    await r.step();
    expect(r.trader.rounds.length).toBe(1);
    await r.step(700);
    expect(r.trader.rounds.length).toBe(0);
    expect(r.trader.history[0]).toMatchObject({ reason: 'result not confirmed' });
  });
  test('an assumed loss never raises the highest balance seen', async () => {
    const r = await running();
    r.m.move('EURUSDm', 1.102);
    r.m.deals.length = 0;
    await r.step();
    await r.step(700);
    expect(r.trader.saved.books).toMatchObject({ balance: 1004, best: 1004 });
  });
});

describe('keeping the profit at Exness', () => {
  const NEW = { maxLoss: 40, maxMinutes: 0, riskPct: 5, dayLossPct: 8, target: 4, lockAt: 1, lockTo: 0.5, stopAfterWins: 2 };
  const up = async (prep: (m: MockExness) => void = () => {}) => {
    const r = await running(NEW, prep);
    expect(r.m.positions).toHaveLength(4);
    const entry = Number(r.m.positions[0].open_price);
    r.m.move('EURUSDm', entry + 0.0016); // about $1.50 up on each
    await r.step();
    return { ...r, entry };
  };
  const sent = (r: { m: MockExness }, method: string) => r.m.requests.filter((q) => q.method === method && q.path.includes('/orders'));

  test('moves each stop loss to +$0.50, so Exness keeps it with the app closed', async () => {
    const r = await up();
    expect(sent(r, 'PATCH')).toHaveLength(4);
    for (const p of r.m.positions) expect(p.stop_loss_price).toBeCloseTo(r.entry + 0.0005, 5);
    r.m.move('EURUSDm', r.entry - 0.005);
    expect(r.m.positions).toHaveLength(0);
    await r.step();
    expect(r.trader.history).toMatchObject([{ reason: 'profit kept', result: 2 }]);
    await r.step();
    expect(sent(r, 'PATCH')).toHaveLength(4); // asked once each, never again
  });
  test('adds the stop order when the account lists none', async () => {
    const r = await up((m) => { m.listsStops = false; });
    expect(sent(r, 'POST')).toHaveLength(4);
    for (const p of r.m.positions) expect(p.stop_loss_price).toBeCloseTo(r.entry + 0.0005, 5);
    expect(r.m.positions[0].take_profit_price).toBeGreaterThan(r.entry + 0.0039);
  });
  test('when Exness will not move it, the app closes the trades itself', async () => {
    const r = await up((m) => { m.refuseStops = true; });
    r.m.mid.EURUSDm = r.entry; // below +$0.50, far from the old stop
    await r.step(10);
    await r.step(10);
    expect(r.m.positions).toHaveLength(0);
  });
  test('switches real-account trading off after a winning round, and on again when asked', async () => {
    const r = await running(NEW);
    r.m.move('EURUSDm', Number(r.m.positions[0].open_price) + 0.006);
    await r.step();
    expect(r.trader.history).toMatchObject([{ reason: 'cash out', result: 16 }]);
    expect(r.trader.saved.auto).toBe(false);
    expect(r.told).toContain('Real trading switched off');
    const before = r.m.orders.length;
    r.signal.bar += 300;
    await r.step(300);
    expect(r.m.orders.length).toBe(before);
    r.trader.setAuto(true);
    expect(r.trader.saved.books!.wins).toBe(0);
    expect(r.trader.saved.books!.paused).toBe(false);
  });
});
