/**
 * The QuadBasket bot, as a pure state machine. No screen, no network, no clock of its own.
 * Rules are the same as mt5/QuadBasket.mq5; test/parity.test.ts checks round by round.
 *
 * Feed it one-minute candles (or live prices) in time order. Prices are middle prices.
 * It opens 4 practice trades as one round, cashes out at the target and waits for the next setup.
 */
import { FRIDAY_OUT, gmt, newYork, inHours, marketRest } from './clock';

export const LEGS = 4;

export type PairId = 'GBPUSD' | 'AUDUSD' | 'EURUSD' | 'USDCAD' | 'XAUUSD';

export interface PairInfo {
  id: PairId;
  name: string;
  /** Middle price is widened by this many pips, like a normal broker would */
  spread: number;
  /** true when the second currency is the US dollar */
  usdQuote: boolean;
  /** size of one pip in price */
  pip: number;
  /** how much of the thing one lot holds: 100,000 units of a currency, 100 ounces of gold */
  units: number;
  /** decimals to show in a price */
  digits: number;
  /** estimated overnight fee in dollars per lot per night, for buying and for selling */
  swap: [number, number];
}

const FX = { pip: 0.0001, units: 100_000, digits: 5, swap: [6, 3] as [number, number] };

export const PAIRS: Record<PairId, PairInfo> = {
  GBPUSD: { id: 'GBPUSD', name: 'Pound / Dollar', spread: 1.3, usdQuote: true, ...FX },
  AUDUSD: { id: 'AUDUSD', name: 'Aussie / Dollar', spread: 1.2, usdQuote: true, ...FX },
  EURUSD: { id: 'EURUSD', name: 'Euro / Dollar', spread: 1.0, usdQuote: true, ...FX },
  USDCAD: { id: 'USDCAD', name: 'Dollar / Canadian', spread: 1.5, usdQuote: false, ...FX },
  XAUUSD: { id: 'XAUUSD', name: 'Gold / Dollar', spread: 2.5, usdQuote: true, pip: 0.1, units: 100, digits: 2, swap: [30, 5] },
};
export const PAIR_IDS = Object.keys(PAIRS) as PairId[];

export interface Settings {
  pairs: PairId[];
  entry: 'smart' | 'nonstop';
  /** When rounds may open. Hours that end never close a trade. */
  hours: 'any' | 'evening' | 'own';
  /** the user's own hours, 0 to 23 on this device's clock; the same twice means all day */
  from: number;
  to: number;
  cash: 'each' | 'total';
  lot: number;
  target: number;
  /** once a trade is this far up, its stop loss moves into profit; 0 = never */
  lockAt: number;
  /** where the stop loss moves to: the profit it then keeps */
  lockTo: number;
  /** the bot switches itself off after this many winning trades; 0 = never */
  stopAfterWins: number;
  /** of a whole round; each of the 4 trades stops at a quarter of it */
  maxLoss: number;
  /** 0 = no time limit */
  maxMinutes: number;
  rsiLevel: number;
  riskPct: number;
  dayLossPct: number;
  dayLossRounds: number;
  dropPct: number;
  pauseAfterLoss: number;
}

export const DEFAULTS: Settings = {
  pairs: ['GBPUSD', 'AUDUSD', 'EURUSD'],
  entry: 'smart',
  hours: 'any',
  from: 8,
  to: 22,
  cash: 'each',
  lot: 0.01,
  target: 4,
  lockAt: 1,
  lockTo: 0.5,
  stopAfterWins: 2,
  maxLoss: 40,
  maxMinutes: 0,
  rsiLevel: 30,
  riskPct: 5,
  dayLossPct: 8,
  dayLossRounds: 2,
  dropPct: 10,
  pauseAfterLoss: 60,
};

/**
 * Moves settings still at an old standard along to the new one; chosen ones stay.
 * `rules` is what the saved settings were written with: nothing before 1.3, 2 for 1.3, 3 from 1.4.
 */
export function upgrade(x: Partial<Settings> | undefined, rules = 1): Partial<Settings> {
  const s = { ...x };
  const old: (readonly [keyof Settings, number])[] = rules < 2 ? [['maxLoss', 12], ['maxMinutes', 480], ['riskPct', 2], ['dayLossPct', 2]] : [];
  if (rules < 3) old.push(['target', 1]);
  for (const [k, was] of old) if (s[k] === was) Object.assign(s, { [k]: DEFAULTS[k] });
  return s;
}

/** The last two happen only on a broker account. */
export type Reason = 'cash out' | 'profit kept' | 'max loss' | 'time limit' | 'weekend' | 'closed by you' | 'could not open all 4 trades' | 'one trade already closed' | 'result not confirmed';

export interface Leg {
  open: number;
  /** null while the trade is open */
  result: number | null;
  /** the stop loss has moved into profit */
  locked?: boolean;
}

export interface Round {
  pair: PairId;
  dir: 1 | -1;
  opened: number;
  legs: Leg[];
  /** overnight fee so far, all open trades together */
  fee: number;
  /** settings the round was opened with, so later changes cannot move its limits */
  cash: Settings['cash'];
  target: number;
  maxLoss: number;
  lot: number;
  maxMinutes: number;
  /** not set on a round opened before 1.4 */
  lockAt?: number;
  lockTo?: number;
}

export interface Done {
  n: number;
  pair: PairId;
  dir: 1 | -1;
  opened: number;
  closed: number;
  result: number;
  reason: Reason;
  balance: number;
}

interface PairState {
  /** start of the 5-minute candle being built */
  bar: number;
  close: number;
  bars: number;
  fast: number;
  slow: number;
  up: number;
  down: number;
  prev: number;
  /** no round may open before this time (bot was off, market was off, new account) */
  from?: number;
  /** decision taken for this 5-minute candle */
  doneBar: number;
  signal: 0 | 1 | -1;
  /** last price time and price */
  t: number;
  price: number;
  spreadX: number;
  round: Round | null;
}

export interface BotState {
  v: 1;
  start: number;
  balance: number;
  best: number;
  base: number;
  day: number;
  dayPL: number;
  dayLosses: number;
  pauseUntil: Partial<Record<PairId, number>>;
  locked: boolean;
  paused: boolean;
  count: number;
  /** winning trades since the bot was last switched on */
  wins?: number;
  /** how many wins made the bot switch itself off; cleared when it is switched on */
  stopped?: number;
  pairs: Partial<Record<PairId, PairState>>;
  done: Done[];
}

export interface Candle { t: number; o: number; h: number; l: number; c: number }

export type BotEvent = { type: 'open'; round: Round } | { type: 'close'; done: Done } | { type: 'lock' } | { type: 'stopped'; wins: number };

const M5 = 300;
const MAX_DONE = 2000;
const K = (n: number) => 2 / (n + 1);

export const freshPair = (): PairState => ({
  bar: 0, close: 0, bars: 0, fast: 0, slow: 0, up: 0, down: 0, prev: 0, doneBar: 0, signal: 0, t: 0, price: 0, spreadX: 1, round: null,
});

export const freshState = (balance: number, now = 0): BotState => ({
  v: 1, start: now, balance, best: balance, base: balance, day: 0, dayPL: 0, dayLosses: 0, pauseUntil: {}, locked: false, paused: false,
  count: 0, wins: 0, pairs: {}, done: [],
});

/** Spreads widen around 17:00 New York time, when the trading day changes. */
export const spreadFactor = (minuteOfDay: number) => (minuteOfDay >= 1015 && minuteOfDay < 1050 ? 4 : minuteOfDay >= 1050 && minuteOfDay < 1140 ? 2 : 1);

export class Bot {
  state: BotState;
  settings: Settings;
  onEvent: (e: BotEvent) => void = () => {};
  /** The app's price server stops on Friday at 20:55 GMT, which is an hour before most brokers in winter. */
  earlyFriday = true;

  constructor(settings: Settings, state: BotState) {
    this.settings = settings;
    this.state = state;
  }

  private pair(id: PairId): PairState {
    return (this.state.pairs[id] ??= freshPair());
  }

  /** Dollars earned by one trade when price moves by 1.0 its way. */
  private per(id: PairId, lot: number, price: number) {
    return (PAIRS[id].usdQuote ? 1 : 1 / price) * PAIRS[id].units * lot;
  }

  /** The price a trade would open (side 1) or close (side -1) at. */
  private side(id: PairId, mid: number, factor: number, up: boolean) {
    const spread = PAIRS[id].spread * PAIRS[id].pip;
    return up ? mid - spread / 2 + spread * factor : mid - spread / 2;
  }

  roundTarget(r: { cash: Settings['cash']; target: number }) {
    return r.cash === 'each' ? r.target * LEGS : r.target;
  }

  /** Profit of the open round right now, after the spread and fees. */
  roundNow(id: PairId): number {
    const p = this.state.pairs[id];
    if (!p?.round) return 0;
    return this.value(p.round, p.price, p.spreadX);
  }

  legNow(id: PairId, i: number): number {
    const p = this.state.pairs[id];
    if (!p?.round) return 0;
    const r = p.round;
    const leg = r.legs[i];
    if (leg.result != null) return leg.result;
    const open = r.legs.filter((l) => l.result == null).length || 1;
    const out = this.side(id, p.price, p.spreadX, r.dir < 0);
    return (out - leg.open) * r.dir * this.per(id, r.lot, p.price) + r.fee / open;
  }

  private value(r: Round, mid: number, factor: number) {
    const out = this.side(r.pair, mid, factor, r.dir < 0);
    const per = this.per(r.pair, r.lot, mid);
    let sum = r.fee;
    for (const l of r.legs) sum += l.result ?? (out - l.open) * r.dir * per;
    return sum;
  }

  /** History only: teaches the averages without trading. */
  learn(id: PairId, c: Candle) {
    this.build(id, c.t, c.o);
    this.build(id, c.t, c.c);
    const p = this.pair(id);
    p.t = c.t + 59;
    p.price = c.c;
  }

  /** One finished minute. Order of high and low follows the candle colour, as in the MT5 test rig. */
  candle(id: PairId, c: Candle) {
    const rise = c.c >= c.o;
    this.tick(id, c.t, c.o, true);
    this.tick(id, c.t + 20, rise ? c.l : c.h, false);
    this.tick(id, c.t + 40, rise ? c.h : c.l, false);
    this.tick(id, c.t + 59, c.c, false);
  }

  /** One price. `jump` is true when price may have skipped (first price of a minute, or live). */
  tick(id: PairId, t: number, mid: number, jump = true) {
    const p = this.pair(id);
    if (!(mid > 0) || t < p.t) return;
    const ny = newYork(t);
    const factor = spreadFactor(ny.minute);
    this.newDay(ny.brokerDay);
    this.build(id, t, mid);
    const before = p.t;
    const last = p.price;
    p.t = t;
    p.price = mid;
    p.spreadX = factor;
    if (p.round) {
      this.overnight(p.round, before, t);
      this.manage(p, mid, last, t, ny.dow, ny.minute, factor, jump);
    }
    if (!p.round) this.look(id, p, t, mid, factor);
  }

  private newDay(day: number) {
    const s = this.state;
    if (day > s.day) {
      s.day = day;
      s.dayPL = 0;
      s.dayLosses = 0;
    }
  }

  /** Builds 5-minute candles and the averages from their closing prices. */
  private build(id: PairId, t: number, mid: number) {
    const p = this.pair(id);
    const bar = Math.floor(t / M5) * M5;
    if (p.bar === 0) p.bar = bar;
    if (bar > p.bar) {
      const c = p.close;
      if (p.bars === 0) {
        p.fast = c;
        p.slow = c;
      } else {
        p.fast += (c - p.fast) * K(50);
        p.slow += (c - p.slow) * K(200);
        const d = c - p.prev;
        const g = Math.max(d, 0);
        const l = Math.max(-d, 0);
        const n = Math.min(p.bars, 14);
        // Wilder's average: plain mean for the first 14 changes, then smoothed
        p.up += (g - p.up) / n;
        p.down += (l - p.down) / n;
      }
      p.prev = c;
      p.bars++;
      p.bar = bar;
      const rsi = p.down === 0 ? 100 : 100 - 100 / (1 + p.up / p.down);
      const lvl = this.settings.rsiLevel;
      p.signal = p.bars < 250 ? 0
        : this.settings.entry === 'nonstop' ? (p.fast > p.slow ? 1 : -1)
        : p.fast > p.slow && c > p.slow && rsi < lvl ? 1
        : p.fast < p.slow && c < p.slow && rsi > 100 - lvl ? -1
        : 0;
    }
    p.close = mid;
  }

  /** Estimated overnight fee, charged at 17:00 New York time. Three nights' worth on Wednesday. */
  private overnight(r: Round, from: number, to: number) {
    const a = newYork(from).brokerDay;
    const b = newYork(to).brokerDay;
    for (let d = a; d < b; d++) {
      const dow = (((d + 4) % 7) + 7) % 7;
      if (dow === 0 || dow === 6) continue;
      const open = r.legs.filter((l) => l.result == null).length;
      r.fee -= PAIRS[r.pair].swap[r.dir > 0 ? 0 : 1] * r.lot * open * (dow === 3 ? 3 : 1);
    }
  }

  private manage(p: PairState, mid: number, last: number, t: number, dow: number, minute: number, factor: number, jump: boolean) {
    const r = p.round!;
    const out = this.side(r.pair, mid, factor, r.dir < 0);
    const per = this.per(r.pair, r.lot, mid);
    const open = r.legs.filter((l) => l.result == null);
    const fee = r.fee / open.length;
    const target = this.roundTarget(r) / LEGS;
    const loss = r.maxLoss / LEGS;
    let reason: Reason | null = null;
    for (const l of open) {
      const now = (out - l.open) * r.dir * per + fee;
      if (now >= target - 1e-9) {
        l.result = jump || last === 0 ? now : target;
        reason = 'cash out';
      } else if (l.locked && now <= (r.lockTo ?? 0) + 1e-9) {
        l.result = jump ? now : r.lockTo!;
        reason = 'profit kept';
      } else if (now <= -loss + 1e-9) {
        l.result = jump ? now : -loss;
        reason = 'max loss';
      } else if (r.lockAt && now >= r.lockAt - 1e-9) {
        l.locked = true;
      }
    }
    if (r.legs.some((l) => l.result == null)) {
      if (r.maxMinutes > 0 && t - r.opened >= r.maxMinutes * 60) reason = 'time limit';
      else if ((dow === 5 && (minute >= 1005 || (this.earlyFriday && gmt(t) >= FRIDAY_OUT))) || dow === 6) reason = 'weekend';
      else return;
      this.closeLegs(r, out, per, fee);
    }
    this.finish(p, reason!, t);
  }

  private closeLegs(r: Round, out: number, per: number, fee: number) {
    for (const l of r.legs) l.result ??= (out - l.open) * r.dir * per + fee;
  }

  /** "Close now" button. */
  closeNow(id: PairId, t: number) {
    const p = this.state.pairs[id];
    if (!p?.round) return;
    const r = p.round;
    const open = r.legs.filter((l) => l.result == null).length || 1;
    this.closeLegs(r, this.side(id, p.price, p.spreadX, r.dir < 0), this.per(id, r.lot, p.price), r.fee / open);
    this.finish(p, 'closed by you', Math.max(t, p.t));
  }

  private finish(p: PairState, reason: Reason, t: number) {
    const r = p.round!;
    const result = Math.round(r.legs.reduce((a, l) => a + (l.result ?? 0), 0) * 100) / 100;
    p.round = null;
    this.book(r, result, reason, t, r.legs.filter((l) => (l.result ?? 0) > 0).length);
  }

  /** A round is over: balance, daily limits, the rest after a loss and the total loss lock. */
  book(r: { pair: PairId; dir: 1 | -1; opened: number }, result: number, reason: Reason, t: number, wins = 0): Done {
    const s = this.state;
    this.newDay(newYork(t).brokerDay);
    s.balance = Math.round((s.balance + result) * 100) / 100;
    s.best = Math.max(s.best, s.balance);
    s.dayPL += result;
    s.count++;
    if (result < 0) {
      s.dayLosses++;
      s.pauseUntil[r.pair] = t + this.settings.pauseAfterLoss * 60;
    }
    const done: Done = { n: s.count, pair: r.pair, dir: r.dir, opened: r.opened, closed: t, result, reason, balance: s.balance };
    s.done.push(done);
    if (s.done.length > MAX_DONE) s.done.splice(0, s.done.length - MAX_DONE);
    this.onEvent({ type: 'close', done });
    this.checkDrop();
    this.countWins(wins);
    return done;
  }

  /** Enough winning trades: switch off until the user switches on again. Open rounds are still looked after. */
  private countWins(wins: number) {
    const s = this.state;
    const limit = this.settings.stopAfterWins;
    if (!limit || s.paused) return;
    s.wins = (s.wins ?? 0) + wins;
    if (s.wins < limit) return;
    const had = s.wins;
    s.wins = 0;
    s.paused = true;
    s.stopped = had;
    this.onEvent({ type: 'stopped', wins: had });
  }

  private checkDrop() {
    const s = this.state;
    if (!s.locked && s.best - s.balance >= (s.base * this.settings.dropPct) / 100) {
      s.locked = true;
      this.onEvent({ type: 'lock' });
    }
  }

  /** For a broker account: takes the balance from the broker, and starts a new day when there is one. */
  follow(balance: number, t: number) {
    this.newDay(newYork(t).brokerDay);
    this.state.balance = balance;
    this.state.best = Math.max(this.state.best, balance);
  }

  unlock() {
    const s = this.state;
    s.locked = false;
    s.best = s.balance;
    s.base = s.balance;
  }

  /** Why no round may open right now, or '' when the bot is free to trade. */
  blocked(id: PairId, t: number): Block | '' {
    const s = this.state;
    const c = this.settings;
    if (!c.pairs.includes(id)) return 'off';
    if (s.locked) return 'locked';
    if (s.paused) return 'paused';
    if (c.maxLoss > (s.balance * c.riskPct) / 100 + 1e-9) return 'balance';
    if (s.dayPL <= (-s.balance * c.dayLossPct) / 100 || s.dayLosses >= c.dayLossRounds) return 'day';
    if (t < (s.pauseUntil[id] ?? 0)) return 'resting';
    const rest = marketRest(t, this.earlyFriday);
    if (rest) return rest;
    return inHours(c, t) ? '' : 'hours';
  }

  /** Why these settings can never open a round, or ''. */
  unfit(id: PairId, price: number, factor = 1): '' | 'spread' | 'stop' {
    const c = this.settings;
    const spread = PAIRS[id].spread * PAIRS[id].pip * factor;
    const per = this.per(id, c.lot, price);
    if (spread * per * LEGS > 0.6 * this.roundTarget(c) + 1e-9) return 'spread';
    return c.maxLoss / LEGS / per < 3 * spread ? 'stop' : '';
  }

  private look(id: PairId, p: PairState, t: number, mid: number, factor: number) {
    if (p.signal === 0 || t < (p.from ?? 0)) return;
    const c = this.settings;
    // Smart: one decision per 5-minute candle, only in its first minute
    if (c.entry === 'smart' && (p.doneBar === p.bar || t - p.bar >= 60)) return;
    if (this.blocked(id, t)) return;
    if (this.unfit(id, mid, factor)) return;
    p.doneBar = p.bar;
    const dir = p.signal as 1 | -1;
    const open = this.side(id, mid, factor, dir > 0);
    p.round = {
      pair: id, dir, opened: t, fee: 0, cash: c.cash, target: c.target, maxLoss: c.maxLoss, lot: c.lot, maxMinutes: c.maxMinutes, lockAt: c.cash === 'each' ? c.lockAt : 0, lockTo: c.lockTo,
      legs: Array.from({ length: LEGS }, () => ({ open, result: null })),
    };
    this.onEvent({ type: 'open', round: p.round });
  }
}

export type Block = 'off' | 'locked' | 'paused' | 'balance' | 'day' | 'resting' | 'weekend' | 'daychange' | 'hours';
