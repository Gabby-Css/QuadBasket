/**
 * The bot on a real Exness account. Same rules as practice: it takes the practice bot's signal,
 * opens 4 trades whose stop loss and take profit stay on the Exness server, and keeps the same
 * daily limits and loss lock in its own books.
 *
 * Three rules keep money safe:
 *  1. An order is never sent twice. When an answer is lost, the account is read to see what happened.
 *  2. It only touches trades it opened itself.
 *  3. A real-money account opens nothing until the person has typed GO LIVE.
 */
import { Bot, LEGS, PAIRS, PAIR_IDS, freshState, type Block, type BotState, type Done, type PairId, type Reason, type Settings } from '../bot/engine';
import { FRIDAY_OUT, gmt, newYork } from '../bot/clock';
import { ExnessError, type Condition, type Deal, type Exness, type Snapshot } from './api';

export interface LiveLeg {
  id: string;
  open: number;
  closed?: boolean;
  /** when the last request to close it went out */
  asked?: number;
  /** it has been far enough up: it must not end below the kept profit */
  locked?: boolean;
  /** Exness has confirmed the new stop loss */
  moved?: boolean;
  /** failed requests to move it */
  tries?: number;
}
/** What is remembered of an account after disconnecting, so limits and open rounds are not forgotten. */
export interface Kept { books: BotState | null; rounds: LiveSaved['rounds'] }
export interface LiveRound {
  pair: PairId;
  instrument: string;
  dir: 1 | -1;
  opened: number;
  lot: number;
  cash: Settings['cash'];
  target: number;
  maxLoss: number;
  maxMinutes: number;
  lockAt?: number;
  lockTo?: number;
  units: number;
  /** trades that were already on this market, which are never ours */
  before: string[];
  /** orders that may have gone through */
  sent: number;
  /** when each of those orders left */
  sentAt: number[];
  legs: LiveLeg[];
  status: 'opening' | 'open' | 'closing';
  reason?: Reason;
  /** since when the trades are gone but Exness has not reported all their results */
  settling?: number;
}
export interface LiveSaved {
  v: 1;
  account: string;
  keyId: string;
  gateway: string;
  auto: boolean;
  unlocked: boolean;
  rounds: Partial<Record<PairId, LiveRound>>;
  books: BotState | null;
  seen: Partial<Record<PairId, number>>;
  wait: Partial<Record<PairId, number>>;
  /** by account number */
  kept?: Record<string, Kept>;
  /** Exness shows an order's comment on its trade, so a trade without ours is not ours */
  echo?: boolean;
}
export const emptyLive = (): LiveSaved => ({ v: 1, account: '', keyId: '', gateway: '', auto: false, unlocked: false, rounds: {}, books: null, seen: {}, wait: {} });

export interface Hooks {
  settings(): Settings;
  /** seconds, on the price server's clock */
  now(): number;
  signal(pair: PairId): { dir: 1 | -1; bar: number } | null;
  /** false when it could not be written */
  save(saved: LiveSaved): boolean;
  changed(): void;
  tell(title: string, text: string, tone: 'win' | 'loss' | 'plain'): void;
  sleep(ms: number): Promise<void>;
}

export interface AccountView { name: string; demo: boolean; balance: number; equity: number; margin: number; closeOnly: boolean }

const COMMENT = 'QuadBasket';
/** widest spread worth trading, in pips; the same numbers as the MetaTrader robot */
const MAX_SPREAD = (pair: PairId) => (pair === 'XAUUSD' ? 4 : 2);
const WINDOW = 90;
/** all 4 orders must leave this soon after the price was read, or the rest are not sent */
const FRESH = 20;
/** a position counts as one of our orders only if it appeared this close to sending it (seconds) */
const EARLY = 10, LATE = 40;
/** how long to wait for Exness to report results before counting the missing ones as losses */
const PATIENCE = 600;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** The account's name for a market: plain, or with one small letter behind it (XAUUSDm on Standard). */
export function instrumentFor(pair: PairId, names: string[]): string | undefined {
  return names.includes(pair) ? pair : names.find((n) => n.length === pair.length + 1 && n.startsWith(pair) && /[a-z]$/.test(n));
}

export class Trader {
  status: 'off' | 'connecting' | 'on' | 'trouble' = 'off';
  /** the latest problem, in words */
  note = '';
  account: AccountView | null = null;
  markets: Partial<Record<PairId, string>> = {};
  /** profit of each open round right now */
  profit: Partial<Record<PairId, number>> = {};
  /** why a market that had a signal was passed over */
  passed: Partial<Record<PairId, string>> = {};
  private api: Exness | null = null;
  private bot: Bot | null = null;
  private conditions = new Map<string, Condition>();
  private chain: Promise<unknown> = Promise.resolve();
  private busy = false;
  private last = 0;
  private notBefore = 0;

  constructor(public saved: LiveSaved, private hooks: Hooks) {}

  get real() { return !!this.account && !this.account.demo; }
  /** May it open trades at all: switched on, and on real money only after GO LIVE */
  get armed() { return this.status === 'on' && this.saved.auto && (!this.real || this.saved.unlocked); }
  get rounds(): LiveRound[] { return PAIR_IDS.flatMap((id) => this.saved.rounds[id] ?? []); }
  get history(): Done[] { return this.saved.books?.done ?? []; }
  get locked() { return !!this.saved.books?.locked; }

  /** Why the daily limits, the hours and so on forbid a new round here, or ''. */
  blocked(pair: PairId): Block | '' {
    if (!this.bot) return '';
    this.bot.settings = this.hooks.settings();
    return this.bot.blocked(pair, this.hooks.now());
  }

  private persist() { return this.hooks.save(this.saved); }
  /** A result is still on its way, so today's losses are not fully known. */
  get settling() { return this.rounds.some((r) => r.settling != null); }
  /** Everything that talks to the account runs one after the other. */
  private run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.chain.then(async () => { this.busy = true; try { return await job(); } finally { this.busy = false; this.hooks.changed(); } });
    this.chain = next.catch(() => {});
    return next;
  }

  /** Reads the account through `api`. Throws with a plain sentence when it cannot be used. */
  connect(api: Exness, login: { keyId: string; gateway: string }): Promise<void> {
    this.status = 'connecting';
    this.note = '';
    this.hooks.changed();
    return this.run(async () => {
      try {
        await api.connect();
        const info = await api.info();
        const currency = info.settings?.currency;
        if (currency !== 'USD') throw new ExnessError(currency ? `This app trades dollar accounts only. This one is in ${currency}.` : 'Exness did not say which currency this account uses, so the app will not trade it.');
        if (info.settings?.trade_mode === 'trading_disabled') throw new ExnessError('Trading is switched off for this account at Exness.');
        const names = await api.instruments();
        this.markets = {};
        for (const id of PAIR_IDS) { const n = instrumentFor(id, names); if (n) this.markets[id] = n; }
        if (!Object.keys(this.markets).length) throw new ExnessError('This account offers none of the markets the bot trades.');
        const snap = await api.snapshot();

        const s = this.saved;
        const demo = info.is_demo === true; // anything unclear counts as real money
        this.account = { name: info.account_name || `Account ${api.account}`, demo, balance: 0, equity: 0, margin: 0, closeOnly: info.settings?.account_status === 'close_only' };
        this.read(snap);
        // saved only now, when everything about the account has been read
        if (s.account !== api.account) {
          const kept = s.kept;
          const old = kept?.[api.account];
          Object.assign(s, emptyLive(), { kept }, old && { books: old.books, rounds: old.rounds });
        }
        Object.assign(s, { account: api.account, keyId: login.keyId, gateway: login.gateway });
        this.api = api;
        this.conditions.clear();
        for (const r of Object.values(s.rounds)) delete r.settling;
        s.books ??= freshState(this.account.balance, Math.floor(this.hooks.now()));
        this.bot = new Bot(this.hooks.settings(), s.books);
        this.bot.onEvent = (e) => {
          if (e.type === 'close') this.hooks.tell(e.done.result > 0 ? `Cashed out on Exness` : 'Round closed on Exness', `${e.done.pair}: ${e.done.result >= 0 ? '+' : '−'}$${Math.abs(e.done.result).toFixed(2)} (${e.done.reason})`, e.done.result > 0 ? 'win' : 'loss');
          // for the broker account "off" is the live switch, not the books
          if (e.type === 'stopped') {
            this.saved.auto = false;
            s.books!.paused = false;
            this.hooks.tell('Real trading switched off', `${e.wins} winning trades. Switch it on when you want more.`, 'win');
          }
          if (e.type === 'lock') this.hooks.tell('Real trading locked itself', 'The total loss limit was reached on your broker account.', 'loss');
        };
        this.status = 'on';
        this.last = 0;
        this.notBefore = 0;
        this.persist();
      } catch (e) {
        this.status = 'trouble';
        this.note = e instanceof Error ? e.message : 'Could not connect';
        throw e;
      }
    });
  }

  /**
   * Forgets the key. Trades that are open stay at Exness, with their stop loss and take profit.
   * The day's losses, the lock and those rounds are kept for when the same account comes back.
   */
  disconnect(): Promise<void> {
    this.saved.auto = false;
    return this.run(async () => {
      this.api = null;
      this.bot = null;
      this.account = null;
      this.markets = {};
      this.profit = {};
      this.passed = {};
      this.status = 'off';
      this.note = '';
      const s = this.saved;
      const kept = s.account ? { ...s.kept, [s.account]: { books: s.books, rounds: s.rounds } } : s.kept;
      Object.assign(s, emptyLive(), kept && { kept });
      this.persist();
    });
  }

  setAuto(on: boolean) {
    this.saved.auto = on;
    this.passed = {};
    if (on && this.saved.books) this.saved.books.wins = 0;
    // a signal that was already there when the switch went on does not count
    if (on) for (const id of PAIR_IDS) { const sig = this.hooks.signal(id); if (sig) this.saved.seen[id] = sig.bar; }
    this.persist();
    this.hooks.changed();
  }

  /** Real money: only the exact words unlock it, and only for this account. */
  unlock(words: string): boolean {
    if (words.trim() !== 'GO LIVE') return false;
    this.saved.unlocked = true;
    this.persist();
    this.hooks.changed();
    return true;
  }

  unlockDrop() {
    this.bot?.unlock();
    this.persist();
    this.hooks.changed();
  }

  closeRound(pair: PairId): Promise<void> {
    return this.run(async () => {
      const r = this.saved.rounds[pair];
      if (!r) return;
      if (!this.api || this.status !== 'on') {
        this.note = 'Not connected, so nothing was closed. Close the trades in Exness.';
        this.hooks.tell('Not closed', this.note, 'loss');
        return;
      }
      r.status = 'closing';
      r.reason = 'closed by you';
      this.persist();
      try {
        await this.closeLegs(r);
        await this.hooks.sleep(1500);
        await this.refresh();
      } catch (e) { this.problem(e); }
    });
  }

  /** Called every couple of seconds. Cheap when there is nothing to do. */
  step(): Promise<void> {
    if (this.status !== 'on' || this.busy || !this.api) return Promise.resolve();
    const now = this.hooks.now();
    if (now < this.notBefore) return Promise.resolve();
    const open = this.rounds.length > 0;
    const due = now - this.last >= (open ? 5 : 30);
    const ready = PAIR_IDS.filter((id) => this.wants(id, now));
    if (!due && !ready.length) return Promise.resolve();
    return this.run(async () => {
      try {
        if (due || open) await this.refresh();
        for (const id of ready) await this.tryOpen(id);
        this.note = '';
      } catch (e) { this.problem(e); }
    });
  }

  private problem(e: unknown) {
    const x = e instanceof ExnessError ? e : null;
    this.note = e instanceof Error ? e.message : 'Something went wrong';
    this.notBefore = this.hooks.now() + (x?.tooFast ? 60 : 10);
    if (x && (x.code === 1000 || x.code === 1001 || x.code === 1002)) {
      this.status = 'trouble';
      this.hooks.tell('Exness connection stopped', this.note, 'loss');
    }
  }

  private wants(pair: PairId, now: number): boolean {
    const s = this.saved;
    const bot = this.bot;
    if (!this.armed || !bot || s.rounds[pair] || !this.markets[pair] || this.account?.closeOnly || this.settling) return false;
    if (now < (s.wait[pair] ?? 0)) return false;
    const sig = this.hooks.signal(pair);
    if (!sig) return false;
    bot.settings = this.hooks.settings();
    // Smart: one decision per 5-minute candle, only in its first minute
    if (bot.settings.entry === 'smart' && (s.seen[pair] === sig.bar || now - sig.bar >= 60)) return false;
    return !bot.blocked(pair, now);
  }

  private read(snap: Snapshot) {
    const a = this.account!;
    const balance = Number(snap.account_state?.balance);
    if (!Number.isFinite(balance)) throw new ExnessError('Exness did not send the balance', 0, 0, true);
    // money held for open trades, but no list of them: do not read that as "all closed"
    if (!Array.isArray(snap.positions) && Number(snap.account_state.used_margin) > 0) throw new ExnessError('Exness did not send the open trades', 0, 0, true);
    a.balance = balance;
    a.equity = Number(snap.account_state.equity) || balance;
    a.margin = Number(snap.account_state.used_margin) || 0;
  }

  /** Reads the account and looks after every open round. */
  private async refresh() {
    const api = this.api!;
    const snap = await api.snapshot();
    this.read(snap);
    this.last = this.hooks.now();
    let failed: unknown = null;
    for (const r of this.rounds) { try { await this.manage(r, snap); } catch (e) { failed = e; } }
    if (failed) throw failed;
    // balance and day are only taken from the broker between rounds, so a result is never counted twice
    if (!this.rounds.length && this.bot) {
      this.bot.settings = this.hooks.settings();
      this.bot.follow(this.account!.balance, this.last);
      this.persist();
    }
  }

  /** Did a trade that appeared at `time` come from one of this round's orders? */
  private ours(r: LiveRound, time: string | undefined) {
    const t = Date.parse(time ?? '') / 1000;
    return (r.sentAt ?? [r.opened]).some((at) => t - at >= -EARLY && t - at <= LATE);
  }

  /** Finds the trades of this round among those on the account. */
  private adopt(r: LiveRound, snap: Snapshot) {
    const side = r.dir > 0 ? 'buy' : 'sell';
    const mine = new Set(r.legs.map((l) => l.id));
    if (snap.positions?.some((p) => p.comment === COMMENT)) this.saved.echo = true;
    const fresh = (snap.positions ?? [])
      .filter((p) => p.instrument === r.instrument && p.state !== 'closed' && p.direction === side && Math.abs(Number(p.volume) - r.lot) < 1e-9)
      .filter((p) => !r.before.includes(String(p.position_id)) && !mine.has(String(p.position_id)) && this.ours(r, p.create_time))
      // another comment, or none once ours are known to show, means someone else placed it
      .filter((p) => (this.saved.echo ? p.comment === COMMENT : !p.comment || p.comment === COMMENT))
      .sort((a, b) => Date.parse(a.create_time) - Date.parse(b.create_time));
    for (const p of fresh) if (r.legs.length < r.sent) r.legs.push({ id: String(p.position_id), open: Number(p.open_price) });
  }

  /** A trade can open and hit its target before it is ever seen: the history still has it. */
  private adoptFromHistory(r: LiveRound, deals: Deal[]) {
    const side = r.dir > 0 ? 'buy' : 'sell';
    for (const d of deals) {
      const id = String(d.position_id ?? '');
      if (r.legs.length >= r.sent || !id || d.type !== 'open' || d.instrument !== r.instrument || d.direction !== side) continue;
      if (Math.abs(Number(d.volume) - r.lot) > 1e-9 || !this.ours(r, d.create_time)) continue;
      if (r.before.includes(id) || r.legs.some((l) => l.id === id)) continue;
      r.legs.push({ id, open: Number(d.price), closed: true });
    }
  }

  private per(r: LiveRound, price: number) {
    return (PAIRS[r.pair].usdQuote ? 1 : 1 / price) * r.units * r.lot;
  }

  private async manage(r: LiveRound, snap: Snapshot) {
    const now = this.hooks.now();
    if (r.status !== 'open') this.adopt(r, snap);
    if (r.status === 'opening') {
      // the app closed or the line dropped while the trades were going out
      if (r.legs.length === LEGS) r.status = 'open';
      else { r.status = 'closing'; r.reason = 'could not open all 4 trades'; }
    }
    const here = new Map((snap.positions ?? []).filter((p) => p.state !== 'closed').map((p) => [String(p.position_id), p]));
    // a trade missing from one answer may still be there: the next answer can bring it back
    for (const l of r.legs) l.closed = !here.has(l.id);
    if (r.legs.some((l) => !l.closed)) delete r.settling;
    const open = r.legs.filter((l) => !l.closed);

    if (r.status === 'open' && open.length) {
      const ny = newYork(now);
      if (r.cash === 'total' && open.length < r.legs.length) { r.status = 'closing'; r.reason = 'one trade already closed'; }
      else if (r.maxMinutes > 0 && now - r.opened >= r.maxMinutes * 60) { r.status = 'closing'; r.reason = 'time limit'; }
      else if ((ny.dow === 5 && (ny.minute >= 1005 || gmt(now) >= FRIDAY_OUT)) || ny.dow === 6) { r.status = 'closing'; r.reason = 'weekend'; }
    }
    let drop: LiveLeg[] = [];
    if (open.length) {
      try {
        const q = await this.api!.quote(r.instrument);
        const out = r.dir > 0 ? q.bid : q.ask;
        const gain = (l: LiveLeg) => {
          const p = here.get(l.id)!;
          // part of a trade may have been closed by hand
          const share = (Number(p.volume) || r.lot) / r.lot;
          return (out - l.open) * r.dir * this.per(r, out) * share - Math.abs(Number(p.commission) || 0) + (Number(p.swap) || 0);
        };
        const net = open.reduce((a, l) => a + gain(l), 0);
        this.profit[r.pair] = round2(net);
        if (r.status === 'open' && r.lockAt) {
          for (const l of open) {
            const now_ = gain(l);
            // fallen back to the kept profit and Exness has not closed it: close it from here
            if (l.locked && now_ <= (r.lockTo ?? 0) + 1e-9) drop.push(l);
            else if (now_ >= r.lockAt - 1e-9) l.locked = true;
          }
        }
        if (r.status === 'open' && r.cash === 'total') {
          if (net >= r.target) { r.status = 'closing'; r.reason = 'cash out'; }
          else if (net <= -r.maxLoss) { r.status = 'closing'; r.reason = 'max loss'; }
        }
      } catch (e) {
        // the number on screen can wait; the stop loss and take profit are with Exness
        if (e instanceof ExnessError && e.tooFast) throw e;
      }
    }
    this.persist();
    if (r.status === 'closing' && open.length) await this.closeLegs(r);
    else if (r.status === 'open') {
      for (const l of drop) await this.closeLeg(l);
      for (const l of open) if (l.locked && !l.moved && !drop.includes(l)) await this.moveStop(r, l, snap);
      this.persist();
    }
    // a late order can still turn into a trade: give it its time before counting the round
    if (r.legs.every((l) => l.closed) && (r.legs.length >= r.sent || now - r.opened >= WINDOW)) await this.finish(r);
  }

  private async closeLeg(l: LiveLeg) {
    if (l.closed || this.hooks.now() - (l.asked ?? 0) < 8) return;
    l.asked = this.hooks.now();
    try { await this.api!.close(l.id); } catch (e) {
      if (e instanceof ExnessError && e.code === 3013) l.closed = true;
      else { l.asked = 0; throw e; }
    }
  }

  private async closeLegs(r: LiveRound) {
    let failed: unknown = null;
    for (const l of r.legs) {
      try { await this.closeLeg(l); } catch (e) { failed = e; }
    }
    this.persist();
    if (failed) throw failed;
  }

  /** A price on the market's own steps, rounded towards profit: upwards when buying, downwards when selling. */
  private tick(x: number, dir: 1 | -1, digits: number) {
    const scale = 10 ** digits;
    return ((dir > 0 ? Math.ceil(x * scale - 1e-6) : Math.floor(x * scale + 1e-6)) / scale).toFixed(digits);
  }

  /**
   * Moves the stop loss of a trade into profit, at Exness, so that it holds with the app closed.
   * If Exness will not take it, the app still closes the trade itself while it is running.
   */
  private async moveStop(r: LiveRound, l: LiveLeg, snap: Snapshot) {
    if ((l.tries ?? 0) >= 3) return;
    const api = this.api!;
    try {
      let cond = this.conditions.get(r.instrument);
      if (!cond) this.conditions.set(r.instrument, (cond = await api.condition(r.instrument)));
      const digits = cond.point_digits ?? PAIRS[r.pair].digits;
      const per = this.per(r, l.open);
      const stop = this.tick(l.open + (r.dir * (r.lockTo ?? 0)) / per, r.dir, digits);
      const order = snap.orders?.find((o) => String(o.position_id) === l.id && o.order_type === 'sltp' && o.state !== 'cancelled' && o.state !== 'rejected' && o.state !== 'filled');
      const ack = order ? await api.moveStop(order.order_id, stop)
        : await api.addStop(l.id, stop, this.tick(l.open + (r.dir * r.target) / LEGS / per, r.dir, digits));
      if (ack.operation_id != null) await this.settled(ack.operation_id);
      l.moved = true;
    } catch (e) {
      if (e instanceof ExnessError && e.tooFast) throw e;
      l.tries = (l.tries ?? 0) + 1;
      if (l.tries === 3) this.hooks.tell('Stop loss not moved at Exness', `${r.pair}: keep the app open, it will close the trade itself if the profit falls back.`, 'loss');
    }
  }

  /** Adds up what Exness says the trades made and puts the round in the books. */
  private async finish(r: LiveRound) {
    const now = this.hooks.now();
    r.settling ??= now;
    let deals: Deal[] = [];
    try { if (r.sent) deals = await this.api!.deals(r.opened - 30); } catch (e) {
      // the same patience as for a slow history, so one that always fails cannot hold trading for ever
      if (now - r.settling < PATIENCE) { this.persist(); throw e; }
    }
    this.adoptFromHistory(r, deals);
    let total = 0;
    let missing = 0;
    let wins = 0;
    for (const l of r.legs) {
      const mine = deals.filter((d) => String(d.position_id) === l.id);
      const closed = mine.reduce((a, d) => a + (d.type === 'close' ? Number(d.volume ?? r.lot) : 0), 0);
      const lost = closed < r.lot - 1e-9;
      if (lost) missing++;
      const made = mine.reduce((a, d) => a + (Number(d.profit?.amount) || 0) - Math.abs(Number(d.commission) || 0), 0);
      total += made;
      if (!lost && made > 0) wins++;
      // if it has to be counted without a result, count the whole stop loss
      if (lost) total -= r.maxLoss / LEGS;
    }
    // The history can be behind. Nothing new opens until it has caught up, so losses are never missed.
    if (missing && now - r.settling < PATIENCE) { this.persist(); return; }
    if (r.sent > r.legs.length) this.hooks.tell('Check Exness now', `${r.sent - r.legs.length} ${r.pair} order(s) cannot be found on the account. If a trade is open there that you did not place, close it.`, 'loss');
    delete this.saved.rounds[r.pair];
    delete this.profit[r.pair];
    this.saved.wait[r.pair] = now + (r.legs.length ? 60 : 300);
    if (r.legs.length && this.bot) {
      const result = round2(total);
      this.bot.settings = this.hooks.settings();
      const real = this.account!.balance;
      // an assumed loss counts against the limits, but must not invent a higher balance than there ever was
      this.bot.follow(missing ? real : round2(real - result), now);
      const kept = r.legs.some((l) => l.locked) && result < r.target * 0.8;
      const done = this.bot.book(r, result, missing ? 'result not confirmed' : r.reason ?? (result > 0 ? (kept ? 'profit kept' : 'cash out') : 'max loss'), Math.floor(now), wins);
      if (missing) done.balance = this.bot.state.balance = real;
      if (missing) this.hooks.tell('Check this result', `Exness did not report every trade of the ${r.pair} round, so it is counted as a loss. Look at your history in Exness.`, 'loss');
    }
    this.persist();
  }

  private pass(pair: PairId, why: string) {
    this.passed[pair] = why;
    this.saved.wait[pair] = this.hooks.now() + 30;
  }

  /** Waits until Exness says what became of an order. */
  private async settled(id: string | number) {
    for (let i = 0; i < 10; i++) {
      try {
        const op = await this.api!.operation(id);
        if (op.status === 'confirmed') return;
        if (op.status === 'rejected' || op.status === 'failed') throw new ExnessError(op.error_message ? `Exness refused the trade: ${op.error_message.slice(0, 120)}` : 'Exness refused the trade', op.error_code ?? 6001);
      } catch (e) {
        if (!(e instanceof ExnessError) || e.code !== 3014) throw e;
      }
      await this.hooks.sleep(400);
    }
    throw new ExnessError('Exness has not confirmed the trade', 0, 0, true);
  }

  private async tryOpen(pair: PairId) {
    const now = this.hooks.now();
    if (!this.wants(pair, now)) return;
    const api = this.api!;
    const s = this.hooks.settings();
    const sig = this.hooks.signal(pair)!;
    const name = this.markets[pair]!;
    this.saved.seen[pair] = sig.bar;
    delete this.passed[pair];

    let cond = this.conditions.get(name);
    if (!cond) this.conditions.set(name, (cond = await api.condition(name)));
    if (cond.trade_mode === 'trading_disabled') return this.pass(pair, 'Exness has switched this market off');
    const units = Number(cond.contract_size);
    const step = Number(cond.volume_step) || 0.01;
    const min = Number(cond.volume_min) || 0.01;
    const max = Number(cond.volume_max) || Infinity;
    if (!(units > 0)) return this.pass(pair, 'Exness did not say how big one lot is');
    if (s.lot < min - 1e-9 || s.lot > max + 1e-9 || Math.abs(s.lot / step - Math.round(s.lot / step)) > 1e-6) return this.pass(pair, `This account needs a trade size from ${min}, in steps of ${step}`);

    const snap = await api.snapshot();
    this.read(snap);
    const before = (snap.positions ?? []).filter((p) => p.instrument === name && p.state !== 'closed').map((p) => String(p.position_id));
    if (before.length) return this.pass(pair, `Another trade is already open on ${name}, so the bot waits`);
    if (this.account!.equity - this.account!.margin <= 0) return this.pass(pair, 'No free money on the account');

    // taken before asking: a phone frozen while the price is on its way must not trade on it
    const quoted = this.hooks.now();
    const { bid, ask } = await api.quote(name);
    const info = PAIRS[pair];
    const spread = ask - bid;
    const per = (info.usdQuote ? 1 : 1 / ask) * units * s.lot;
    const roundTarget = s.cash === 'each' ? s.target * LEGS : s.target;
    const stop = s.maxLoss / LEGS / per;
    const gain = roundTarget / LEGS / per;
    if (spread / info.pip > MAX_SPREAD(pair) + 1e-6) return this.pass(pair, `Spread too wide: ${(spread / info.pip).toFixed(1)} pips`);
    if (spread * per * LEGS > 0.6 * roundTarget + 1e-9) return this.pass(pair, 'The spread would eat most of the target');
    if (stop < 3 * spread) return this.pass(pair, 'Max loss is too small for this trade size');

    const dir = sig.dir;
    // rounded so that a stop never loses more and a target never earns less than asked
    const tick = (x: number) => this.tick(x, dir, cond!.point_digits ?? info.digits);
    const entry = dir > 0 ? ask : bid;
    const order = {
      instrument: name, side: (dir > 0 ? 'buy' : 'sell') as 'buy' | 'sell', volume: s.lot.toFixed(2), stop_loss_price: tick(entry - dir * stop), take_profit_price: tick(entry + dir * gain), comment: COMMENT,
      // instant execution accounts need the price the order was decided at
      ...(/instant/i.test(cond.exec_mode ?? '') && { price: entry.toFixed(cond.point_digits ?? info.digits) }),
    };
    // the switch may have been turned off while the price was coming
    if (!this.armed) return;

    const r: LiveRound = { pair, instrument: name, dir, opened: Math.floor(this.hooks.now()), lot: s.lot, cash: s.cash, target: roundTarget, maxLoss: s.maxLoss, maxMinutes: s.maxMinutes, lockAt: s.cash === 'each' ? s.lockAt : 0, lockTo: s.lockTo, units, before, sent: 0, sentAt: [], legs: [], status: 'opening' };
    this.saved.rounds[pair] = r;
    let failed: unknown = null;
    for (let i = 0; i < LEGS && !failed; i++) {
      // the phone can freeze the app between two orders: never send one at an old price
      if (!this.armed) { failed = new Error('The bot was switched off'); break; }
      if (this.hooks.now() - quoted > FRESH) { failed = new Error('Sending took too long (the device may have paused the app)'); break; }
      r.sent++;
      r.sentAt.push(this.hooks.now());
      // written down before it leaves, so nothing can be forgotten
      if (!this.persist()) { r.sent--; r.sentAt.pop(); failed = new Error('This device cannot save, so no order was sent'); break; }
      let accepted = false;
      try {
        const ack = await api.open(order);
        accepted = true;
        if (ack.operation_id != null) await this.settled(ack.operation_id);
      } catch (e) {
        failed = e;
        // refused for certain: there is no trade to look for
        if (e instanceof ExnessError && !e.unsure && (!accepted || e.code >= 4000)) { r.sent--; r.sentAt.pop(); }
      }
    }
    for (let i = 0; i < 4; i++) {
      this.adopt(r, await api.snapshot());
      if (r.legs.length >= r.sent) break;
      await this.hooks.sleep(700);
    }
    if (!failed && r.legs.length === LEGS) {
      r.status = 'open';
      this.persist();
      this.hooks.tell('Round opened on Exness', `4 ${order.side} trades on ${name}${this.real ? ' with real money' : ' (demo)'}.`, 'plain');
      return;
    }
    r.status = 'closing';
    r.reason = 'could not open all 4 trades';
    const why = failed instanceof Error ? failed.message : 'Not all 4 trades showed up';
    this.pass(pair, why);
    this.hooks.tell('Could not open all 4 trades', `${why}. Closing what did open.`, 'loss');
    if (!r.sent) { delete this.saved.rounds[pair]; this.saved.wait[pair] = this.hooks.now() + 300; }
    else await this.closeLegs(r);
    this.persist();
  }
}
