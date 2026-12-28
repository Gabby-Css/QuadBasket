/**
 * Live prices from Deriv's public price server. No account, no key, no personal data is sent.
 * Shapes were checked against the live server on 28 December 2026.
 */
import type { Candle, PairId } from './engine';

export const FEED_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const PAGE = 4900; // minutes per request, below the server's 5000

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
  async minutes(id: PairId, from: number, to: number, step?: (done: number) => void): Promise<Candle[]> {
    const out: Candle[] = [];
    for (let a = Math.floor(from / 60) * 60; a < to; a += PAGE * 60) {
      const b = Math.min(to, a + PAGE * 60);
      let got: Candle[] = [];
      for (let k = 0; ; k++) {
        try { got = await this.page(id, 60, a, Math.floor(b), 5000); break; } catch (e) {
          const code = e instanceof FeedError ? e.code : '';
          if (k >= 2 || code === 'lost') throw e;
          await new Promise((r) => setTimeout(r, code === 'RateLimit' ? 4000 : 800));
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
  fives(id: PairId, count = 1500, end: number | 'latest' = 'latest') {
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
