/**
 * Live prices from Deriv's public price server. No account, no key, no personal data is sent.
 * Shapes were checked against the live server on 28 December 2026.
 */
import type { Candle, PairId } from './engine';

export const FEED_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const MOST = 2000; // the server never sends more candles than this in one answer, and keeps the latest ones
const PAGE = 1990; // candles per request
/** Prices older than about 60 days: the server answers 10 requests a minute. Measured on 28 December 2026. */
const OLD = 58 * 86_400;
const OLD_PER_MINUTE = 9;

export type FeedStatus = 'connecting' | 'live' | 'offline';
type Msg = Record<string, any>;
interface Waiter { ok: (m: Msg) => void; no: (e: Error) => void; timer: ReturnType<typeof setTimeout> }

export class FeedError extends Error {
  constructor(message: string, readonly code = '') { super(message); }
}

const num = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN);

export function toCandle(c: Msg): Candle | null {
  const r = { t: num(c.epoch), o: num(c.open), h: num(c.high), l: num(c.low), c: num(c.close) };
  return Object.values(r).every((x) => Number.isFinite(x) && x > 0) && r.h >= r.l ? r : null;
}

/** Skips the closed hours between Saturday 00:00 and Sunday 20:00 GMT, where there is nothing to ask for. */
export function afterWeekend(t: number) {
  const week = (((t - 2 * 86_400) % 604_800) + 604_800) % 604_800; // seconds since Saturday 00:00 GMT
  return week < 44 * 3600 ? t - week + 44 * 3600 : t;
}

export class Feed {
  status: FeedStatus = 'offline';
  onStatus: (s: FeedStatus) => void = () => {};
  /** Called each time a fresh connection is ready. */
  onOpen: () => void = () => {};
  onPrice: (id: PairId, t: number, price: number) => void = () => {};
  private ws: WebSocket | null = null;
  private id = 0;
  private waiting = new Map<number, Waiter>();
  private tries = 0;
  private wanted = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private beat: ReturnType<typeof setInterval> | undefined;
  private slow: ReturnType<typeof setTimeout> | undefined;
  private since = 0;
  private heard = 0;
  private subs = new Set<PairId>();
  private streams = new Map<PairId, string>();

  constructor(private readonly url = FEED_URL) {}

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.connect();
  }

  stop() {
    this.wanted = false;
    clearTimeout(this.retry);
    this.drop();
    this.set('offline');
  }

  /** After the phone wakes up: reconnect at once if the line went quiet. */
  nudge() {
    if (!this.wanted) return;
    if (this.ws?.readyState === WebSocket.OPEN && Date.now() - this.heard < 20_000) return;
    if (this.ws?.readyState === WebSocket.CONNECTING && Date.now() - this.since < 8000) return;
    this.tries = 0;
    this.connect();
  }

  private set(s: FeedStatus) {
    if (this.status !== s) {
      this.status = s;
      this.onStatus(s);
    }
  }

  private drop() {
    clearInterval(this.beat);
    clearTimeout(this.slow);
    const ws = this.ws;
    this.ws = null;
    this.subs.clear();
    this.streams.clear();
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try { ws.close(); } catch { /* already closed */ }
    }
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer);
      w.no(new FeedError('The connection was lost', 'lost'));
    }
    this.waiting.clear();
  }

  private connect() {
    clearTimeout(this.retry);
    this.drop();
    this.set(this.tries > 2 ? 'offline' : 'connecting');
    let ws: WebSocket;
    try { ws = new WebSocket(this.url); } catch { return this.later(); }
    this.ws = ws;
    this.since = Date.now();
    this.slow = setTimeout(() => { if (ws.readyState !== WebSocket.OPEN) this.later(); }, 12_000);
    ws.onopen = () => {
      clearTimeout(this.slow);
      this.heard = Date.now();
      this.set('live');
      this.beat = setInterval(() => {
        if (Date.now() - this.heard > 45_000) return this.later();
        this.send({ ping: 1 });
      }, 15_000);
      this.onOpen();
    };
    ws.onmessage = (e) => this.read(String(e.data));
    ws.onclose = ws.onerror = () => this.later();
  }

  private later() {
    this.drop();
    if (!this.wanted) return;
    this.tries++;
    this.set(this.tries > 2 ? 'offline' : 'connecting');
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), Math.min(30_000, 800 * 2 ** this.tries) * (0.8 + Math.random() * 0.4));
  }

  private send(m: Msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private read(text: string) {
    this.heard = Date.now();
    let m: Msg;
    try { m = JSON.parse(text); } catch { return; }
    if (m.msg_type === 'ohlc' && m.ohlc) {
      const id = String(m.ohlc.symbol).replace(/^frx/, '') as PairId;
      const t = num(m.ohlc.epoch);
      const c = num(m.ohlc.close);
      if (this.subs.has(id) && t > 0 && c > 0) this.onPrice(id, t, c);
      return;
    }
    const w = this.waiting.get(num(m.req_id ?? m.echo_req?.req_id));
    if (!w) return;
    this.waiting.delete(num(m.req_id ?? m.echo_req?.req_id));
    clearTimeout(w.timer);
    this.tries = 0; // only a real answer counts as a good connection
    if (m.error) w.no(new FeedError(String(m.error.message ?? 'The price server refused'), String(m.error.code ?? '')));
    else w.ok(m);
  }

  ask(m: Msg): Promise<Msg> {
    return new Promise((ok, no) => {
      if (this.ws?.readyState !== WebSocket.OPEN) return no(new FeedError('Not connected', 'lost'));
      const req_id = ++this.id;
      const timer = setTimeout(() => { this.waiting.delete(req_id); no(new FeedError('The price server took too long', 'slow')); }, 20_000);
      this.waiting.set(req_id, { ok, no, timer });
      this.send({ ...m, req_id });
    });
  }

  private async page(id: PairId, granularity: number, from: number, to: number | 'latest', count: number): Promise<Candle[]> {
    const m = await this.ask({
      ticks_history: 'frx' + id, style: 'candles', granularity, adjust_start_time: 1, count, end: String(to), ...(from ? { start: Math.floor(from) } : {}),
    });
    const list = Array.isArray(m.candles) ? m.candles : [];
    return list.map(toCandle).filter((c): c is Candle => !!c && c.t >= from && (to === 'latest' || c.t < to));
  }

  /** One-minute candles between two times, oldest first, without repeats. */
  minutes(id: PairId, from: number, to: number, step?: (done: number) => void) {
    return this.candles(id, 60, from, to, step);
  }

  private asked: number[] = [];
  /** Waits its turn before asking for old prices, so the server never has to refuse. */
  private async pace(from: number) {
    if (from > Date.now() / 1000 - OLD) return;
    for (;;) {
      this.asked = this.asked.filter((t) => Date.now() - t < 61_000);
      if (this.asked.length < OLD_PER_MINUTE) break;
      await new Promise((r) => setTimeout(r, 61_000 - (Date.now() - this.asked[0])));
    }
    this.asked.push(Date.now());
  }

  /** Candles of any size (in seconds) between two times, oldest first, without repeats. */
  async candles(id: PairId, size: number, from: number, to: number, step?: (done: number) => void): Promise<Candle[]> {
    const out: Candle[] = [];
    for (let a = afterWeekend(Math.floor(from / size) * size); a < to; a = afterWeekend(a + PAGE * size)) {
      const b = Math.min(to, a + PAGE * size);
      let got: Candle[] = [];
      for (let k = 0; ; k++) {
        await this.pace(a);
        try { got = await this.page(id, size, a, Math.floor(b), MOST); break; } catch (e) {
          const code = e instanceof FeedError ? e.code : '';
          if (code === 'lost' || k >= 3) throw e;
          // Asking again too soon only makes the wait longer
          await new Promise((r) => setTimeout(r, code === 'RateLimit' ? 61_000 : 800));
        }
      }
      for (const c of got) if (!out.length || c.t > out[out.length - 1].t) out.push(c);
      step?.((b - from) / (to - from));
    }
    return out;
  }

  /** The server's clock, because phone clocks can be wrong. */
  async time(): Promise<number> {
    const t = num((await this.ask({ time: 1 })).time);
    if (!(t > 1.6e9)) throw new FeedError('The price server sent no time');
    return t;
  }

  /** The latest 5-minute candles, for teaching the averages. */
  fives(id: PairId, count = MOST, end: number | 'latest' = 'latest') {
    return this.page(id, 300, 0, end, count);
  }

  /** Live prices, about one a second. Resolves with the last few one-minute candles. */
  async watch(id: PairId): Promise<Candle[]> {
    const ask = { ticks_history: 'frx' + id, style: 'candles', granularity: 60, adjust_start_time: 1, count: 90, end: 'latest' };
    if (this.subs.has(id)) return this.page(id, 60, 0, 'latest', 90); // already streaming on this connection
    this.subs.add(id);
    try {
      const m = await this.ask({ ...ask, subscribe: 1 });
      this.streams.set(id, String(m.subscription?.id ?? ''));
      return (Array.isArray(m.candles) ? m.candles : []).map(toCandle).filter((c: Candle | null): c is Candle => !!c);
    } catch (e) {
      if (e instanceof FeedError && e.code === 'AlreadySubscribed') return this.page(id, 60, 0, 'latest', 90);
      this.subs.delete(id);
      throw e;
    }
  }

  /** Stops the live line of a market that is no longer needed. */
  unwatch(keep: PairId[]) {
    for (const id of [...this.subs]) {
      if (keep.includes(id)) continue;
      const stream = this.streams.get(id);
      this.subs.delete(id);
      this.streams.delete(id);
      if (stream) this.send({ forget: stream });
    }
  }
}
