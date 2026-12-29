/**
 * A stand-in for the Exness Trading API, for tests and screenshots: accounts, prices, positions,
 * stop loss and take profit, history, idempotency keys, and ways to make things go wrong.
 * No imports, so `node --experimental-strip-types` can load it too.
 */
export interface MockPosition { position_id: string; direction: 'buy' | 'sell'; instrument: string; volume: string; open_price: string; state: string; create_time: string; commission: string; swap: string; stop_loss_price?: number; take_profit_price?: number }
export interface MockRequest { method: string; path: string; headers: Record<string, string>; body: string }

export class MockExness {
  demo: boolean | undefined = true;
  currency = 'USD';
  accountStatus = 'active';
  tradeMode = 'full_access';
  balance = 1000;
  spread = 0.0001;
  mid: Record<string, number> = { EURUSDm: 1.1, GBPUSDm: 1.3, AUDUSDm: 0.65, XAUUSDm: 2000 };
  positions: MockPosition[] = [];
  deals: any[] = [];
  requests: MockRequest[] = [];
  /** orders that reached the server, whether or not the reply got back */
  orders: any[] = [];
  /** faults: the number of the order (1 = first) that is refused, or whose reply is lost */
  refuseOrder = 0;
  loseReplyOf = 0;
  /** this order goes through, then nothing gets out any more */
  offlineAfter = 0;
  /** every request fails like this until it is cleared */
  fail: null | 'offline' | 'rate' | 'auth' = null;
  /** false: the snapshot lists no stop orders, as if Exness kept them on the trade only */
  listsStops = true;
  /** true: every request to move a stop loss is turned down */
  refuseStops = false;
  private used = new Map<string, string>();
  private ids = 1000;
  private now: () => number;

  constructor(now: () => number) {
    this.now = now;
    this.http = this.http.bind(this);
  }

  private side(instrument: string, buy: boolean) {
    const half = instrument.startsWith('XAU') ? this.spread * 2000 : this.spread / 2;
    return this.mid[instrument]! + (buy ? half : -half);
  }
  private units(instrument: string) { return instrument.startsWith('XAU') ? 100 : 100000; }
  private iso(t = this.now()) { return new Date(t * 1000).toISOString(); }
  private gain(p: MockPosition, out: number) {
    return (out - Number(p.open_price)) * (p.direction === 'buy' ? 1 : -1) * this.units(p.instrument) * Number(p.volume);
  }

  /** Opens a trade without any order from the app, as the person would by hand. */
  put(instrument: string, direction: 'buy' | 'sell', volume = '0.01') {
    const p: MockPosition = { position_id: String(++this.ids), direction, instrument, volume, open_price: String(this.side(instrument, direction === 'buy')), state: 'opened', create_time: this.iso(), commission: '0', swap: '0' };
    this.positions.push(p);
    this.deals.push({ deal_id: ++this.ids, position_id: p.position_id, type: 'open', direction, instrument, volume, price: p.open_price, create_time: p.create_time, commission: '0' });
    return p;
  }

  shut(p: MockPosition, price = this.side(p.instrument, p.direction !== 'buy')) {
    const amount = Math.round(this.gain(p, price) * 100) / 100;
    this.balance = Math.round((this.balance + amount) * 100) / 100;
    this.positions.splice(this.positions.indexOf(p), 1);
    this.deals.push({ deal_id: ++this.ids, position_id: p.position_id, type: 'close', instrument: p.instrument, volume: p.volume, price: String(price), create_time: this.iso(), profit: { amount: String(amount) }, commission: '0' });
  }

  /** Moves a market and lets the server close whatever reached its stop or target. */
  move(instrument: string, mid: number) {
    this.mid[instrument] = mid;
    for (const p of [...this.positions]) {
      if (p.instrument !== instrument) continue;
      const buy = p.direction === 'buy';
      const out = this.side(instrument, !buy);
      const tp = p.take_profit_price;
      const sl = p.stop_loss_price;
      if (tp != null && (buy ? out >= tp - 1e-9 : out <= tp + 1e-9)) this.shut(p, tp);
      else if (sl != null && (buy ? out <= sl + 1e-9 : out >= sl - 1e-9)) this.shut(p, sl);
    }
  }

  async http(method: string, url: string, headers: Record<string, string>, body = ''): Promise<{ status: number; body: string }> {
    const u = new URL(url);
    const path = u.pathname;
    this.requests.push({ method, path: u.pathname + u.search, headers, body });
    const reply = (status: number, x: unknown) => ({ status, body: JSON.stringify(x) });
    const no = (status: number, code: number, message: string) => reply(status, { code, error_message: message });
    if (this.fail === 'offline') throw new Error('offline');
    if (this.fail === 'rate') return no(429, 1, 'RATE_LIMITED');
    if (this.fail === 'auth') return no(401, 1000, 'AUTH_INVALID_API_KEY');
    let m: RegExpMatchArray | null;
    if (path === '/v1/trading/access-point') return reply(200, { access_point: 'trade1.exness-api.com' });
    if (path.endsWith('/account')) return reply(200, { account_name: 'Practice USD', ...(this.demo !== undefined && { is_demo: this.demo }), settings: { currency: this.currency, trade_mode: this.tradeMode, account_status: this.accountStatus } });
    if (path.endsWith('/instruments')) return reply(200, { instruments: Object.keys(this.mid) });
    if ((m = path.match(/\/instruments\/([^/]+)\/conditions$/))) {
      const n = decodeURIComponent(m[1]!);
      return reply(200, { instrument: n, point_digits: n.startsWith('XAU') ? 3 : 5, contract_size: String(this.units(n)), volume_min: '0.01', volume_max: '200', volume_step: '0.01', trade_mode: 'full_access' });
    }
    if (path.endsWith('/snapshot')) {
      const floating = this.positions.reduce((a, p) => a + this.gain(p, this.side(p.instrument, p.direction !== 'buy')), 0);
      const orders = this.listsStops ? this.positions.filter((p) => p.stop_loss_price != null).map((p) => ({ order_id: 'sl' + p.position_id, position_id: p.position_id, order_type: 'sltp', state: 'placed' })) : [];
      return reply(200, { orders, positions: this.positions.map(({ stop_loss_price, take_profit_price, ...p }) => p), account_state: { balance: this.balance.toFixed(2), equity: (this.balance + floating).toFixed(2), used_margin: (this.positions.length * 2).toFixed(2) } });
    }
    if (path.endsWith('/candles')) {
      const n = u.searchParams.get('instrument')!;
      return reply(200, { candles: [{ time: this.iso(Math.floor(this.now() / 60) * 60), bid: { close: this.side(n, false) }, ask: { close: this.side(n, true) } }] });
    }
    if (method === 'POST' && path.endsWith('/positions')) {
      const key = headers['EXN-IDEMPOTENCY-KEY']!;
      if (this.used.has(key)) return reply(200, { operation_id: this.used.get(key) });
      const order = JSON.parse(body);
      this.orders.push(order);
      if (this.orders.length === this.refuseOrder) return no(400, 5006, 'NOT_ENOUGH_MONEY');
      const p = this.put(order.instrument, order.side, order.volume);
      p.stop_loss_price = Number(order.stop_loss_price);
      p.take_profit_price = Number(order.take_profit_price);
      const op = String(++this.ids);
      this.used.set(key, op);
      if (this.orders.length === this.offlineAfter) this.fail = 'offline';
      if (this.orders.length === this.loseReplyOf || this.orders.length === this.offlineAfter) throw new Error('the line dropped');
      return reply(200, { operation_id: op });
    }
    if ((method === 'PATCH' && (m = path.match(/\/orders\/sl([^/]+)$/))) || (method === 'POST' && path.endsWith('/orders'))) {
      const order = JSON.parse(body);
      const p = this.positions.find((x) => x.position_id === (m ? m[1] : order.position_id));
      if (!p) return no(400, 3013, 'ALREADY_CLOSED');
      if (this.refuseStops) return no(400, 5005, 'INVALID_STOPS');
      p.stop_loss_price = Number(order.stop_loss_price);
      if (order.take_profit_price) p.take_profit_price = Number(order.take_profit_price);
      return reply(200, { operation_id: String(++this.ids) });
    }
    if (path.includes('/operations/')) return reply(200, { status: 'confirmed' });
    if (method === 'DELETE' && (m = path.match(/\/positions\/([^/]+)$/))) {
      const p = this.positions.find((x) => x.position_id === decodeURIComponent(m![1]!));
      if (!p) return no(400, 3013, 'ALREADY_CLOSED');
      this.shut(p);
      return reply(200, {});
    }
    if (path.endsWith('/deals')) {
      const from = Date.parse(u.searchParams.get('from')!);
      return reply(200, { items: this.deals.filter((d) => Date.parse(d.create_time) >= from).map((deal) => ({ deal })), has_more: false });
    }
    return no(404, 0, 'NOT_FOUND ' + path);
  }
}
