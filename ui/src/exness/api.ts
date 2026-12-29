/**
 * The few calls of the Exness Trading API that the bot needs (www.exness-api.com).
 * The page cannot call Exness itself (the server does not allow web pages), so `Http` is the shell's doing.
 */
import { requestKey, signedHeaders, type ApiKey } from './sign';

export interface Reply { status: number; body: string }
export type Http = (method: string, url: string, headers: Record<string, string>, body?: string) => Promise<Reply>;

export class ExnessError extends Error {
  /** `unsure` is true when the request may or may not have arrived */
  constructor(message: string, readonly code = 0, readonly status = 0, readonly unsure = false) { super(message); }
  get tooFast() { return this.code === 1 || this.code === 3015 || this.status === 429; }
}

export interface Account { account_id?: string | number; account_name?: string; account_type?: string; is_demo?: boolean; settings?: { currency?: string; leverage?: string; trade_mode?: string; account_status?: string } }
export interface Condition { instrument: string; point_digits?: number; contract_size?: string | null; volume_min?: string | null; volume_max?: string | null; volume_step?: string | null; trade_mode?: string; exec_mode?: string }
export interface Position { position_id: string | number; direction: 'buy' | 'sell'; instrument: string; volume: string; open_price?: string; state?: string; create_time: string; commission?: string; swap?: string; comment?: string }
export interface Order { order_id: string | number; position_id?: string | number; order_type?: string; state?: string }
export interface Snapshot { orders?: Order[]; positions?: Position[]; account_state: { balance: string; equity: string; used_margin?: string } }
export interface Deal { deal_id: string | number; position_id?: string | number; type: string; direction?: 'buy' | 'sell'; instrument?: string; volume?: string; price?: string; create_time?: string; profit?: { amount?: string }; commission?: string }
export interface Operation { status: 'pending' | 'confirmed' | 'rejected' | 'failed'; error_code?: number; error_message?: string }
interface Side { close?: number }
interface Candle { time?: string; bid?: Side; ask?: Side }

/** What the common error numbers mean, in words for the person holding the phone. */
const SAYS: Record<number, string> = {
  1: 'Exness asks us to slow down', 2: 'Exness is busy for a moment', 3: 'Exness had a problem of its own',
  1000: 'Exness does not know this API key. Copy it again, and check the server address.',
  1001: 'The private key does not belong to this API key. Also check that the clock of this device is right.',
  1002: 'This API key is not allowed to do that. Make a new one with Trading set to Full access.',
  2000: 'Exness found no account with this number', 2001: 'This account is switched off at Exness', 2002: 'This account may only close trades',
  3013: 'That trade is already closed', 3015: 'Exness asks us to slow down',
  4001: 'Trading is switched off for this market', 4002: 'This market may only close trades', 4003: 'This market is closed right now', 4004: 'This market has no price right now',
  5001: 'The trade size is too small for this account', 5002: 'The trade size is too big for this account',
  5005: 'Exness refused the stop loss or take profit price', 5006: 'Not enough money for this trade', 5007: 'Not enough money for this trade',
  5008: 'Your account does not allow this', 5010: 'Too many trades are open', 6000: 'The price changed too fast', 6001: 'Exness refused the trade',
};

const HOSTS = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9-]+)*\.(exness\.com|exness-api\.com)$/;

/** Turns what was pasted into a bare https address on an Exness server, or throws. */
export function serverAddress(text: string): string {
  const host = text.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/.*$/, '');
  if (!HOSTS.test(host)) throw new ExnessError('The server address must end in exness.com or exness-api.com. Copy “DNS Hostname (Main)” from your API key page.');
  return 'https://' + host;
}

export class Exness {
  private base = '';

  constructor(
    private key: ApiKey,
    readonly account: string,
    private gateway: string,
    private http: Http,
    /** seconds */
    private now: () => number,
  ) {}

  private async send<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', base: string, path: string, body?: object): Promise<T> {
    const text = body ? JSON.stringify(body) : '';
    const headers = signedHeaders(this.key, method, path, text, method === 'GET' ? '' : requestKey(), Math.round(this.now() * 1000));
    if (text) headers['Content-Type'] = 'application/json';
    let reply: Reply;
    try {
      reply = await this.http(method, base + path, headers, text || undefined);
    } catch (e) {
      throw new ExnessError(e instanceof Error && e.message ? `Cannot reach Exness (${e.message})` : 'Cannot reach Exness', 0, 0, true);
    }
    let json: any;
    try { json = JSON.parse(reply.body); } catch { json = null; }
    if (reply.status < 200 || reply.status >= 300) {
      const code = Number(json?.code) || 0;
      throw new ExnessError(SAYS[code] ?? (typeof json?.error_message === 'string' ? `Exness said no: ${json.error_message.slice(0, 120)}` : `Exness answered with error ${reply.status}`), code, reply.status, reply.status >= 500);
    }
    if (json == null) throw new ExnessError('Exness sent an answer this app cannot read', 0, reply.status, true);
    return json as T;
  }

  /** Finds the server that holds this account. Every other call goes there. */
  async connect() {
    const x = await this.send<{ access_point?: string }>('GET', this.gateway, `/v1/trading/access-point?account_id=${this.account}`);
    this.base = serverAddress(String(x.access_point ?? ''));
  }

  private get_<T>(path: string) { return this.send<T>('GET', this.base, path); }
  info() { return this.get_<Account>(`/v1/configuration/accounts/${this.account}/account`); }
  async instruments() { return (await this.get_<{ instruments?: string[] }>(`/v1/configuration/accounts/${this.account}/instruments`)).instruments ?? []; }
  condition(instrument: string) { return this.get_<Condition>(`/v1/configuration/accounts/${this.account}/instruments/${encodeURIComponent(instrument)}/conditions`); }
  snapshot() { return this.get_<Snapshot>(`/v1/trading/accounts/${this.account}/snapshot`); }

  /** The newest bid and ask, from the one-minute candle of this very minute. Throws when the price is old. */
  async quote(instrument: string): Promise<{ bid: number; ask: number }> {
    const now = this.now();
    const iso = (t: number) => encodeURIComponent(new Date(t * 1000).toISOString());
    const x = await this.get_<{ candles?: Candle[] }>(`/v1/market-data/accounts/${this.account}/candles?instrument=${encodeURIComponent(instrument)}&price_type=both&timeframe=M1&from=${iso(now - 300)}&to=${iso(now + 60)}`);
    const last = x.candles?.[x.candles.length - 1];
    const bid = Number(last?.bid?.close);
    const ask = Number(last?.ask?.close);
    const age = now - Date.parse(last?.time ?? '') / 1000;
    if (!(bid > 0 && ask >= bid && age < 120)) throw new ExnessError('No fresh price from Exness for ' + instrument, 4004);
    return { bid, ask };
  }

  open(order: { instrument: string; side: 'buy' | 'sell'; volume: string; stop_loss_price: string; take_profit_price: string; comment: string; price?: string }) {
    return this.send<{ operation_id?: string | number }>('POST', this.base, `/v1/trading/accounts/${this.account}/positions`, order);
  }
  /** A position's stop loss lives at Exness as an "sltp" order of its own. This moves it; the take profit stays. */
  moveStop(orderId: string | number, stop_loss_price: string) {
    return this.send<{ operation_id?: string | number }>('PATCH', this.base, `/v1/trading/accounts/${this.account}/orders/${encodeURIComponent(String(orderId))}`, { stop_loss_price });
  }
  /** For a position whose snapshot shows no such order. */
  addStop(position_id: string, stop_loss_price: string, take_profit_price: string) {
    return this.send<{ operation_id?: string | number }>('POST', this.base, `/v1/trading/accounts/${this.account}/orders`, { position_id, type: 'sltp', stop_loss_price, take_profit_price, comment: 'QuadBasket' });
  }
  operation(id: string | number) { return this.get_<Operation>(`/v1/trading/accounts/${this.account}/operations/${encodeURIComponent(String(id))}`); }
  close(positionId: string) { return this.send<object>('DELETE', this.base, `/v1/trading/accounts/${this.account}/positions/${encodeURIComponent(positionId)}`); }

  /** Every finished deal since `from`, newest pages followed to the end (but never for ever). */
  async deals(from: number): Promise<Deal[]> {
    const out: Deal[] = [];
    let cursor = '';
    for (let page = 0; page < 10; page++) {
      const q = `from=${encodeURIComponent(new Date(from * 1000).toISOString())}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const x = await this.get_<{ items?: { deal: Deal }[]; next_cursor?: string; has_more?: boolean }>(`/v1/history/accounts/${this.account}/deals?${q}`);
      for (const i of x.items ?? []) out.push(i.deal);
      if (!x.has_more || !x.next_cursor) break;
      cursor = x.next_cursor;
    }
    return out;
  }
}
