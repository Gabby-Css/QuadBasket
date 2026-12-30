/** Everything the screens show: settings, the bot, live prices, and saving. */
import { useEffect, useState } from 'preact/hooks';
import { Bot, DEFAULTS, PAIRS, PAIR_IDS, freshState, type BotEvent, type BotState, type Candle, type Done, type PairId, type Settings, upgrade } from './bot/engine';
import { nextWindow } from './bot/clock';
import { Exness, serverAddress } from './exness/api';
import { readKey } from './exness/sign';
import { Trader, emptyLive, type LiveSaved } from './exness/trader';
import { Feed, FeedError } from './bot/feed';
import * as shell from './shell';
import { cash, clock, signed } from './format';

export interface Prefs {
  theme: 'auto' | 'dark' | 'light';
  started: boolean;
  alerts: boolean;
  background: boolean;
  startBalance: number;
}
interface Saved { v: 1; rules?: number; prefs: Prefs; settings: Settings; bot: BotState }
export interface Away { from: number; done: Done[]; skipped?: boolean }

const KEY = 'quadbasket.v1';
/** The broker account's books and open rounds. The private key is not in here. */
const LIVE_KEY = 'quadbasket.live';
const DAY = 86_400;
const PREFS: Prefs = { theme: 'auto', started: false, alerts: false, background: false, startBalance: 1000 };

/** Limits keep a typo from turning into a strange bot. */
export const LIMITS: Record<'lot' | 'target' | 'lockAt' | 'lockTo' | 'stopAfterWins' | 'maxLoss' | 'maxMinutes' | 'rsiLevel' | 'riskPct' | 'dayLossPct' | 'dayLossRounds' | 'dropPct' | 'pauseAfterLoss', [number, number, number]> = {
  lot: [0.01, 1, 0.01], target: [0.5, 50, 0.5], lockAt: [0, 50, 0.5], lockTo: [0, 50, 0.5], stopAfterWins: [0, 100, 1], maxLoss: [4, 500, 1], maxMinutes: [0, 1440, 30], rsiLevel: [10, 45, 1],
  riskPct: [0.5, 10, 0.5], dayLossPct: [0.5, 20, 0.5], dayLossRounds: [1, 10, 1], dropPct: [2, 50, 1], pauseAfterLoss: [0, 720, 15],
};
const clamp = (k: keyof typeof LIMITS, v: unknown) => {
  const [a, b] = LIMITS[k];
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(Math.min(b, Math.max(a, n)) * 100) / 100 : DEFAULTS[k];
};
export function cleanSettings(x: Partial<Settings> | undefined): Settings {
  const s = { ...DEFAULTS, ...x };
  for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) s[k] = clamp(k, s[k]);
  // the stop can only move to a profit the trade has already passed
  if (s.lockAt && s.lockTo >= s.lockAt) s.lockTo = Math.max(0, s.lockAt - 0.5);
  s.entry = s.entry === 'nonstop' ? 'nonstop' : 'smart';
  s.cash = s.cash === 'total' ? 'total' : 'each';
  s.hours = s.hours === 'evening' || s.hours === 'own' ? s.hours : 'any';
  for (const k of ['from', 'to'] as const) s[k] = Number.isInteger(s[k]) && s[k] >= 0 && s[k] < 24 ? s[k] : DEFAULTS[k];
  const pairs = Array.isArray(s.pairs) ? PAIR_IDS.filter((p) => s.pairs.includes(p)) : DEFAULTS.pairs;
  s.pairs = pairs.length ? pairs : [...DEFAULTS.pairs];
  return s;
}

/** what saved settings were written with: 2 is 1.3, 3 is 1.4 */
const RULES = 3;

function read(): Saved {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (x?.v === 1 && x.bot?.v === 1 && Number.isFinite(x.bot.balance) && Array.isArray(x.bot.done)) {
      const bot: BotState = { ...freshState(x.bot.balance), ...x.bot };
      if (!bot.pairs || typeof bot.pairs !== 'object') bot.pairs = {};
      if (!bot.pauseUntil || typeof bot.pauseUntil !== 'object') bot.pauseUntil = {};
      return { v: 1, prefs: { ...PREFS, ...x.prefs }, settings: cleanSettings(upgrade(x.settings, x.rules ?? 1)), bot };
    }
  } catch { /* first start, or damaged data: begin again */ }
  return { v: 1, prefs: { ...PREFS }, settings: cleanSettings(undefined), bot: freshState(PREFS.startBalance) };
}

function readLive(): LiveSaved {
  try {
    const x = JSON.parse(localStorage.getItem(LIVE_KEY) ?? 'null');
    if (x?.v === 1 && typeof x.account === 'string' && x.rounds && typeof x.rounds === 'object') return { ...emptyLive(), ...x };
  } catch { /* damaged: connect again */ }
  return emptyLive();
}

class Store {
  prefs: Prefs;
  bot: Bot;
  /** the same bot on a real Exness account */
  live = new Trader(readLive(), {
    settings: () => this.settings,
    now: () => this.now(),
    signal: (id) => this.signal(id),
    save: (x) => {
      if (this.gone) return false;
      try { localStorage.setItem(LIVE_KEY, JSON.stringify(x)); return true; } catch { this.say('This device is out of storage', 'loss'); return false; }
    },
    changed: () => { this.changed(); this.stayAwake(); },
    tell: (title, text, tone) => {
      shell.haptic(tone === 'loss' ? 'loss' : tone === 'win' ? 'win' : 'tap');
      this.say(`${title}. ${text}`, tone);
      if (this.prefs.alerts) shell.notify('live-' + title, title, text);
    },
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  });
  /** how to reach the account again after the line was lost */
  private broker: { api: () => Exness; keyId: string; gateway: string } | null = null;
  private retried = 0;
  feed = new Feed();
  /** last hour of prices per pair, for the small charts */
  recent: Partial<Record<PairId, Candle[]>> = {};
  catching = false;
  feedNote = '';
  away: Away | null = null;
  toast: { id: number; text: string; tone: 'win' | 'loss' | 'plain' } | null = null;
  tab: Tab = 'home';
  /** The open tool inside the Tools tab, the token it is about, and the guide chapter to show first. */
  tool: Tool | null = null;
  mint = '';
  wallet = '';
  chapter = 'what';
  /** a screen lying over the tabs */
  over: Over = null;
  sheet: Sheet = null;
  private subs = new Set<() => void>();
  private frame = 0;
  private dirty = false;
  private quiet: BotEvent[] | null = null;
  private gone = false;
  private full = false;
  /** a replay is using the connection */
  replaying = false;
  private clockGap = 0;
  /** since when every price has been older than the clock says it should be */
  private lateSince = 0;
  private keyUnread = false;
  private line = '';
  private active = true;

  constructor() {
    const s = read();
    this.prefs = s.prefs;
    this.bot = new Bot(s.settings, s.bot);
    this.bot.onEvent = (e) => this.onBot(e);
    this.feed.onStatus = () => this.changed();
    this.feed.onOpen = () => void this.sync();
    this.feed.onPrice = (id, t, price) => this.onPrice(id, t, price);
    shell.shell.onState = (e) => {
      if (e.notify !== 'granted' && this.prefs.alerts && e.notify === 'denied') this.prefs.alerts = false;
      if (e.active === false) { this.active = false; this.save(); }
      if (e.active) { this.active = true; this.power(); this.feed.nudge(); }
      this.changed();
    };
    setInterval(() => { if (this.dirty) this.save(); this.stayAwake(); this.power(); this.reconnectBroker(); }, 10_000);
    setInterval(() => { if (!this.gone) void this.live.step(); }, 2000);
    addEventListener('pagehide', () => this.save());
    addEventListener('online', () => this.feed.nudge());
  }

  get settings() { return this.bot.settings; }
  get state() { return this.bot.state; }
  get on() { return !this.state.paused; }
  /** The server's clock, in seconds. */
  now() { return Date.now() / 1000 + this.clockGap; }

  start() {
    this.applyTheme();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyTheme());
    if (this.prefs.started) this.feed.start();
    this.stayAwake();
  }

  /** What the practice bot sees right now, for the broker account to act on. */
  signal(id: PairId): { dir: 1 | -1; bar: number } | null {
    const p = this.state.pairs[id];
    if (!p || !p.signal || p.bars < 250 || this.catching || this.feed.status !== 'live' || this.now() - p.t > 30) return null;
    return { dir: p.signal, bar: p.bar };
  }

  private exness(account: string, keyId: string, seed: Uint8Array, gateway: string) {
    const api = () => new Exness({ id: keyId, seed }, account, gateway, shell.http, () => this.now());
    this.broker = { api, keyId, gateway };
    return api();
  }

  /** Throws with a sentence to show under the form. */
  async connectBroker(f: { account: string; keyId: string; key: string; gateway: string }) {
    const account = f.account.trim();
    const keyId = f.keyId.trim();
    if (!/^\d{3,20}$/.test(account)) throw new Error('The account number is digits only, as Exness shows it.');
    if (!/^[A-Za-z0-9._~-]{5,100}$/.test(keyId)) throw new Error('Copy the API key ID again. It usually starts with exnsk-.');
    const api = this.exness(account, keyId, readKey(f.key), serverAddress(f.gateway));
    try { await this.live.connect(api, this.broker!); } catch (e) { this.broker = null; await this.live.disconnect(); throw e; }
    if (!(await shell.secret.set(f.key.trim()))) this.say('The key could not be saved safely, so you will paste it again next time', 'loss');
    this.feed.start();
  }

  /** After the shell is listening: sign back in to the broker account. */
  async resumeBroker() {
    const s = this.live.saved;
    if (!s.account || !shell.native) return;
    const text = await shell.secret.get();
    this.keyUnread = text === undefined;
    if (text === undefined) {
      this.live.status = 'trouble';
      this.live.note = 'The saved key could not be read just now. Trying again in a minute.';
      this.redraw();
      return;
    }
    try {
      if (!text) throw new Error('no key');
      const api = this.exness(s.account, s.keyId, readKey(text), s.gateway);
      await this.live.connect(api, this.broker!);
    } catch {
      if (!this.broker) { this.live.status = 'trouble'; this.live.note = 'The private key is not on this device any more. Disconnect, then connect again.'; }
      this.redraw();
    }
  }

  private reconnectBroker() {
    if (this.gone || (!this.broker && !this.keyUnread) || this.live.status !== 'trouble' || Date.now() - this.retried < 60_000) return;
    this.retried = Date.now();
    if (this.broker) void this.live.connect(this.broker.api(), this.broker).catch(() => {});
    else void this.resumeBroker();
  }

  async disconnectBroker() {
    this.broker = null;
    this.keyUnread = false;
    await this.live.disconnect();
    await shell.secret.clear();
    this.stayAwake();
    this.redraw();
  }

  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  /** Screens redraw at most about five times a second. */
  changed() {
    if (this.frame) return;
    this.frame = window.setTimeout(() => { this.frame = 0; for (const f of this.subs) f(); }, 180);
  }
  redraw() { clearTimeout(this.frame); this.frame = 0; for (const f of this.subs) f(); }

  save() {
    this.dirty = false;
    if (this.gone) return;
    const x: Saved = { v: 1, rules: RULES, prefs: this.prefs, settings: this.settings, bot: this.state };
    try { localStorage.setItem(KEY, JSON.stringify(x)); this.full = false; } catch { if (!this.full) { this.full = true; this.say('This device is out of storage, so results are not being saved', 'loss'); } }
  }

  say(text: string, tone: 'win' | 'loss' | 'plain' = 'plain') {
    const id = Date.now();
    this.toast = { id, text, tone };
    setTimeout(() => { if (this.toast?.id === id) { this.toast = null; this.redraw(); } }, 4200);
    this.redraw();
  }

  private onBot(e: BotEvent) {
    this.dirty = true;
    if (this.quiet) { this.quiet.push(e); return; }
    this.save();
    this.tell(e);
  }

  private tell(e: BotEvent) {
    if (e.type === 'open') {
      shell.haptic('tap');
      this.say(`Round opened: 4 trades on ${e.round.pair}`);
      if (this.prefs.alerts) shell.notify('open-' + e.round.pair, 'Round opened', `4 practice trades on ${PAIRS[e.round.pair].name}. Target ${cash(this.bot.roundTarget(e.round))}.`);
    } else if (e.type === 'close') {
      const won = e.done.result > 0;
      shell.haptic(won ? 'win' : 'loss');
      this.say(`${won ? 'Cashed out' : 'Round closed'}: ${signed(e.done.result)} on ${e.done.pair}`, won ? 'win' : 'loss');
      if (this.prefs.alerts) shell.notify('open-' + e.done.pair, won ? `Cashed out ${signed(e.done.result)}` : `Round closed ${signed(e.done.result)}`, `${e.done.pair}, ${e.done.reason}. Practice balance ${cash(e.done.balance)}.`);
    } else if (e.type === 'stopped') {
      const text = `${e.wins} winning trades. Switch it on when you want more.`;
      this.say(`The bot switched itself off after ${text}`, 'win');
      if (this.prefs.alerts) shell.notify('stopped', 'Bot switched off', text);
    } else {
      this.say('The bot locked itself: the total loss limit was reached', 'loss');
      if (this.prefs.alerts) shell.notify('lock', 'Bot locked', 'The total loss limit was reached. Open the app to unlock it.');
    }
    this.stayAwake();
  }

  private onPrice(id: PairId, t: number, price: number) {
    const gap = t - Date.now() / 1000;
    // Prices can arrive late, never early. After a pause the queued old ones must not turn the clock back,
    // or an old price would look fresh. Only believe it when it stays like that.
    if (gap < this.clockGap - 5 && Date.now() - (this.lateSince ||= Date.now()) < 30_000) { /* a late price */ }
    else {
      this.lateSince = 0;
      this.clockGap = Math.abs(gap - this.clockGap) > 5 ? gap : this.clockGap * 0.9 + gap * 0.1;
    }
    const list = (this.recent[id] ??= []);
    const m = Math.floor(t / 60) * 60;
    const last = list[list.length - 1];
    if (last?.t === m) { last.c = price; last.h = Math.max(last.h, price); last.l = Math.min(last.l, price); } else { list.push({ t: m, o: price, h: price, l: price, c: price }); if (list.length > 90) list.shift(); }
    if (!this.catching) { this.bot.tick(id, t, price); this.dirty = true; }
    this.changed();
  }

  /**
   * After every connection: replay the minutes that were missed, in time order over all pairs,
   * so the result is the same as if the app had stayed open. Then follow live prices.
   * A market that fails does not hold up the others.
   */
  private syncing = 0;
  async sync() {
    const run = ++this.syncing;
    const stale = () => run !== this.syncing;
    const lost = (e: unknown) => e instanceof FeedError && e.code === 'lost';
    const failed: string[] = [];
    let wait = 20_000;
    this.catching = true;
    this.feedNote = '';
    this.changed();
    try {
      try { this.clockGap = (await this.feed.time()) - Date.now() / 1000; } catch (e) { if (lost(e)) throw e; }
      if (stale()) return;
      // A market with an open round is followed to the end, even when it was switched off
      const ids = PAIR_IDS.filter((id) => this.settings.pairs.includes(id) || this.state.pairs[id]?.round);
      this.feed.unwatch(ids);
      const now = Math.floor(this.now());
      const missed: { id: PairId; c: Candle }[] = [];
      let from = now;
      let skipped = false;
      for (const id of ids) {
        try {
          const p = this.state.pairs[id];
          if (p && p.bars >= 250 && now - p.t < 30 * DAY) {
            if (now - p.t > 45) {
              from = Math.min(from, p.t);
              for (const c of await this.feed.minutes(id, p.t - 60, now)) if (c.t + 60 <= now && c.t + 59 > p.t) missed.push({ id, c });
            }
          } else {
            const five = await this.feed.fives(id);
            if (stale()) return;
            if (p && p.bars >= 250) { skipped = true; from = Math.min(from, p.t); }
            const round = p?.round ?? null;
            delete this.state.pairs[id];
            for (const c of five) this.bot.learn(id, c);
            const q = this.state.pairs[id] as BotState['pairs'][PairId];
            if (q) { q.round = round; q.from = p?.from; if (five.length) q.t = Math.max(q.bar, five[five.length - 1].t); q.doneBar = q.bar; }
          }
        } catch (e) { if (lost(e)) throw e; failed.push(id); }
        if (stale()) return;
      }
      this.settle(missed, from, now, skipped);
      for (const id of ids) {
        if (failed.includes(id)) continue;
        try {
          const last = await this.feed.watch(id);
          if (stale()) return;
          this.recent[id] = last;
          const p = this.state.pairs[id];
          if (p) this.settle(last.filter((c) => c.t + 59 > p.t && c.t + 60 <= this.now()).map((c) => ({ id, c })), now, now, false);
        } catch (e) {
          if (lost(e)) throw e;
          if (stale()) return;
          if (e instanceof FeedError && e.code === 'MarketIsClosed') wait = 600_000; else failed.push(id);
        }
      }
      this.catching = false;
      this.save();
    } catch {
      if (stale()) return;
      this.catching = false; // the connection was lost: the next one starts again from here
    }
    if (failed.length) this.feedNote = `No prices for ${failed.join(', ')} right now`;
    if ((failed.length || wait > 20_000) && this.feed.status === 'live') setTimeout(() => { if (!stale() && this.feed.status === 'live') void this.sync(); }, wait);
    this.redraw();
  }

  /** Lets the bot trade minutes that are already over, then tells the user what happened in them. */
  private settle(missed: { id: PairId; c: Candle }[], from: number, now: number, skipped: boolean) {
    missed.sort((a, b) => a.c.t - b.c.t);
    const events: BotEvent[] = [];
    this.quiet = events;
    for (const m of missed) this.bot.candle(m.id, m.c);
    this.quiet = null;
    const done = events.flatMap((e) => (e.type === 'close' ? [e.done] : []));
    if (now - from <= 300) { for (const e of events) this.tell(e); return; } // only just missed: tell it like live news
    for (const e of events) if (e.type === 'stopped') this.tell(e);
    if (!done.length && !skipped) return;
    this.away = { from: Math.min(this.away?.from ?? from, from), done: [...(this.away?.done ?? []), ...done], skipped: skipped || this.away?.skipped };
    if (done.length && !this.active && this.prefs.alerts) shell.notify('away', `${done.length === 1 ? 'A round' : done.length + ' rounds'} finished: ${signed(done.reduce((a, d) => a + d.result, 0))}`, 'This happened while there was no connection.');
  }

  /** Saves mobile data: with the app in the background and nothing to do, the price line is closed until the market window. */
  private power() {
    if (!this.prefs.started) return;
    const w = nextWindow(this.now(), this.settings);
    const soon = w.from - this.now() < 120;
    const busy = this.active || this.replaying || PAIR_IDS.some((id) => this.state.pairs[id]?.round) || (this.on && !this.state.locked && soon) || (this.live.armed && !this.live.locked && soon);
    if (busy) this.feed.start(); else if (this.feed.status === 'live' && !this.catching) this.feed.stop();
  }

  /** On/off switch. A round that is already open keeps running to its target or its limit. */
  setOn(on: boolean) {
    if (on) { this.fromNow(PAIR_IDS); this.state.wins = 0; delete this.state.stopped; }
    this.state.paused = !on;
    this.save();
    this.stayAwake();
    this.redraw();
  }

  /** Minutes from before this moment may still finish a round, but never open one. */
  private fromNow(ids: PairId[]) { for (const id of ids) { const p = this.state.pairs[id]; if (p) p.from = this.now(); } }

  /** Closing needs a fresh price. */
  get canClose() { return this.feed.status === 'live' && !this.catching; }
  closeNow(id: PairId) { if (!this.canClose) return; this.bot.closeNow(id, Math.floor(this.now())); this.redraw(); }

  setSettings(x: Partial<Settings>) {
    const old = this.settings;
    const before = old.pairs.join();
    this.bot.settings = cleanSettings({ ...old, ...x });
    this.fromNow(this.settings.pairs.filter((id) => !old.pairs.includes(id)));
    // A signal found under other rules does not count
    if (this.settings.entry !== old.entry || this.settings.rsiLevel !== old.rsiLevel) for (const id of PAIR_IDS) { const p = this.state.pairs[id]; if (p) p.signal = 0; }
    this.save();
    if (this.settings.pairs.join() !== before && this.feed.status === 'live') void this.sync();
    this.redraw();
  }

  setPrefs(x: Partial<Prefs>) {
    Object.assign(this.prefs, x);
    this.save();
    this.applyTheme();
    this.stayAwake();
    this.redraw();
  }

  /** New practice account. Open rounds and results go, the averages stay. */
  restart(balance: number) {
    const old = this.state.pairs;
    this.bot.state = freshState(balance, Math.floor(this.now()));
    for (const id of PAIR_IDS) { const p = old[id]; if (p) this.bot.state.pairs[id] = { ...p, round: null, from: this.now() }; }
    this.prefs.startBalance = balance;
    this.away = null;
    this.save();
    this.redraw();
  }

  async eraseAll() {
    // switches the bot off and lets an order that is going out finish first
    await this.live.disconnect();
    this.gone = true;
    this.feed.stop();
    shell.background(false, '', false, 0);
    this.dirty = false;
    this.broker = null;
    this.live.saved.auto = false;
    try { localStorage.clear(); } catch { /* nothing stored */ }
    void shell.secret.clear().finally(() => location.reload());
  }

  begin(balance: number) {
    this.prefs.started = true;
    this.restart(balance);
    this.feed.start();
    this.stayAwake();
  }

  applyTheme() {
    const dark = this.prefs.theme === 'dark' || (this.prefs.theme === 'auto' && !matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const bar = dark ? '#14122b' : '#f4f2fb';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
    shell.theme(dark, bar);
  }

  /** Android keeps a small silent notice while the bot runs with the screen off, and lets the phone sleep between market windows. */
  private stayAwake() {
    if (!shell.canStayAwake || this.gone) return;
    const watching = this.on || this.live.armed;
    const real = this.live.rounds;
    const on = this.prefs.background && this.prefs.started && (watching || real.length > 0);
    const open = PAIR_IDS.filter((id) => this.state.pairs[id]?.round);
    const w = nextWindow(this.now(), this.settings);
    const awake = on && (open.length > 0 || real.length > 0 || (watching && w.from - this.now() < 300));
    const wakeAt = on && !awake ? Math.floor(w.from - this.clockGap) - 180 : 0;
    const rounds = [...real.map((r) => `${this.live.real ? 'REAL' : 'Demo'} ${r.pair} ${signed(this.live.profit[r.pair] ?? 0)}`), ...open.map((id) => `${id} ${signed(this.bot.roundNow(id))}`)];
    const text = !on ? '' : rounds.length ? rounds.join('  ') : awake ? 'Watching the market' : `Sleeping until ${clock(w.from)}`;
    const line = `${on}${awake}${wakeAt}${text}`;
    if (line === this.line) return;
    this.line = line;
    shell.background(on, text, awake, wakeAt);
  }

  openOver(over: Over) { this.over = over; this.sheet = null; scrollTo(0, 0); document.querySelector('main')?.scrollTo(0, 0); this.redraw(); }
  openTool(tool: Tool | null, mint?: string) { if (mint !== undefined) this.mint = mint; this.go('tools'); this.tool = tool; this.redraw(); }
  openGuide(chapter: string) { this.chapter = chapter; this.go('guide'); }
  go(tab: Tab) { this.tab = tab; this.tool = null; this.over = null; this.sheet = null; scrollTo(0, 0); document.querySelector('main')?.scrollTo(0, 0); this.redraw(); }
  show(sheet: Sheet) { this.sheet = sheet; this.redraw(); }
}

export type Tab = 'home' | 'rounds' | 'tools' | 'guide' | 'settings';
export type Tool = 'find' | 'check' | 'wallet' | 'journal' | 'paper' | 'train' | 'replay' | 'size';
export type Over = null | 'broker' | 'mt5';
export type Sheet = null | { kind: 'restart' } | { kind: 'erase' } | { kind: 'close'; id: PairId } | { kind: 'legal'; page: 'privacy' | 'terms' | 'credits' } | { kind: 'round'; done: Done } | { kind: 'nonstop' };

export const store = new Store();
export function useStore() {
  const [, set] = useState(0);
  useEffect(() => store.subscribe(() => set((n) => n + 1)), []);
  return store;
}
