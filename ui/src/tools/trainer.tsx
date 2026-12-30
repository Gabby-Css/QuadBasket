/** Chart replay practice. Past candles appear one by one and the future stays hidden until you move on. */
import { CandlestickSeries, ColorType, LineStyle, createChart, type IPriceLine, type UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { PAIRS, type Candle, type PairId } from '../bot/engine';
import { useStore } from '../store';
import { Card, Pick } from '../ui/bits';
import { findTokens, tokenCandles, type TokenRow } from './data';
import { Page, Trouble, useLoad } from './parts';
import { enter, exit, finished, score, slice, start, step, worth, type Session } from './train';

type Market = 'XAUUSD' | 'EURUSD' | 'GBPUSD' | 'token';
/** Cost of a full trade, as a share of the price. */
const COST: Record<Market, number> = { XAUUSD: 0.00015, EURUSD: 0.00012, GBPUSD: 0.00014, token: 0.02 };
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function Board({ session, market }: { session: Session; market: Market }) {
  const el = useRef<HTMLDivElement>(null);
  const draw = useRef<(s: Session) => void>(() => {});
  useEffect(() => {
    const digits = market === 'token' ? 0 : PAIRS[market as PairId].digits;
    const show = (v: number) => (market === 'token' ? v.toPrecision(4) : v.toFixed(digits));
    const chart = createChart(el.current!, {
      autoSize: true, handleScroll: { vertTouchDrag: false },
      layout: { background: { type: ColorType.Solid, color: css('--card') }, textColor: css('--dim') },
      grid: { vertLines: { color: css('--edge') }, horzLines: { color: css('--edge') } },
      // dates stay hidden, so memory of the news cannot help
      timeScale: { visible: false }, rightPriceScale: { borderVisible: false },
    });
    const up = css('--up'), down = css('--down');
    const candles = chart.addSeries(CandlestickSeries, { upColor: css('--card'), borderUpColor: up, wickUpColor: up, downColor: down, borderDownColor: down, wickDownColor: down, priceFormat: { type: 'custom', formatter: show, minMove: market === 'token' ? 1e-12 : 10 ** -digits } });
    let lines: IPriceLine[] = [];
    let want: number[] = [];
    // entry, target and stop must stay on screen
    candles.applyOptions({
      autoscaleInfoProvider: (auto: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
        const a = auto();
        return a?.priceRange && want.length ? { ...a, priceRange: { minValue: Math.min(a.priceRange.minValue, ...want), maxValue: Math.max(a.priceRange.maxValue, ...want) } } : a;
      },
    });
    draw.current = (s) => {
      want = s.open ? [s.open.entry, s.open.target, s.open.stop] : [];
      candles.setData(s.candles.slice(0, s.at + 1).map((c) => ({ time: c.t as UTCTimestamp, open: c.o, high: c.h, low: c.l, close: c.c })));
      for (const l of lines) candles.removePriceLine(l);
      lines = s.open ? ([[s.open.entry, '--ink', 'Entry'], [s.open.target, '--up', 'Target'], [s.open.stop, '--down', 'Stop']] as const).map(([p, color, title]) => candles.createPriceLine({ price: p, color: css(color), title, lineWidth: 1, lineStyle: LineStyle.LargeDashed })) : [];
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, s.at - 70), to: s.at + 4 });
    };
    return () => chart.remove();
  }, [market]);
  useEffect(() => { draw.current(session); }, [session]);
  const last = session.candles[session.at];
  return <div ref={el} class="train-chart" role="img" aria-label={`Price chart. ${session.at + 1} candles shown. Last close ${last.c.toPrecision(6)}, high ${last.h.toPrecision(6)}, low ${last.l.toPrecision(6)}.`} />;
}

export function Trainer() {
  const s = useStore();
  const [market, setMarket] = useState<Market>('XAUUSD');
  const [pool, setPool] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const load = useLoad<Session>();
  const tokens = useLoad<TokenRow[]>();
  const live = s.feed.status === 'live';
  useEffect(() => { if (market === 'token' && !tokens.data) void tokens.run(() => findTokens('trending')); }, [market]);
  // only the newest request gets this far, and only if nothing was changed since
  useEffect(() => { if (load.data) setSession(load.data); }, [load.data]);
  const choose = (m: Market, p = pool) => { load.drop(); setSession(null); setMarket(m); setPool(p); };
  const begin = () => {
    setSession(null);
    void load.run(async () => {
      let all: Candle[];
      if (market === 'token') all = await tokenCandles(pool, '15m');
      else {
        // a stretch somewhere in the last 60 days, long enough to get over a weekend
        const to = Math.floor(s.now()) - 3600 - Math.floor(Math.random() * 56) * 86_400;
        all = await s.feed.candles(market, 900, to - 7 * 86_400, to);
      }
      const part = slice(all, Math.random());
      if (!part) throw new Error('Not enough price history for that one. Pick another.');
      return start(part, COST[market]);
    });
  };
  const sc = session && score(session);
  const over = session ? finished(session) : false;
  const now = session?.open ? worth(session, session.candles[session.at].c) : 0;
  const forward = (n: number) => { let x = session!; for (let i = 0; i < n; i++) { const before = x.done.length; x = step(x); if (x.done.length > before) break; } setSession(x); };
  return (
    <Page title="Chart trainer">
      <Card>
        <Pick label="Market" value={market} set={(m) => choose(m)} options={[['XAUUSD', 'Gold'], ['EURUSD', 'EURUSD'], ['GBPUSD', 'GBPUSD'], ['token', 'Token']]} />
        {market === 'token' && (
          <div class="field">
            <label for="tpool">Token</label>
            <select id="tpool" value={pool} onChange={(e) => choose('token', (e.target as HTMLSelectElement).value)}>
              <option value="">Choose a trending token</option>
              {tokens.data?.map((t) => <option key={t.pool} value={t.pool}>{t.name}</option>)}
            </select>
            <Trouble {...tokens} />
          </div>
        )}
        <button type="button" class="main" disabled={load.busy || (market === 'token' ? !pool : !live)} onClick={begin}>{session ? 'New chart' : 'Start'}</button>
        {market !== 'token' && !live && <p class="hint">Waiting for a connection.</p>}
        <p class="hint">Each candle is 15 minutes. Dates are hidden. Stop is 2 average candles away, target is twice the stop.</p>
        <Trouble {...load} />
      </Card>
      {session && sc && (<>
        <Card title={`Candle ${session.at + 1} of ${session.candles.length}`}>
          <Board session={session} market={market} />
          {session.open && <p class="note" role="status">{session.open.dir > 0 ? 'Buying' : 'Selling'}: <b class={'num ' + tone2(now)}>{r(now)}</b> right now.</p>}
          {!over && <>
            <div class="two">
              <button type="button" class="plain" onClick={() => forward(1)}>Next candle</button>
              <button type="button" class="plain" onClick={() => forward(10)}>Next 10</button>
            </div>
            {session.open
              ? <button type="button" class="main" onClick={() => setSession(exit(session))}>Close now</button>
              : <div class="two"><button type="button" class="main" onClick={() => setSession(enter(session, 1))}>Buy</button><button type="button" class="main" onClick={() => setSession(enter(session, -1))}>Sell</button></div>}
          </>}
          {over && <p class="note good" role="status">End of this chart.</p>}
        </Card>
        <Card title="Your score">
          <dl class="stats"><div><dt>Trades</dt><dd class="num">{sc.trades}</dd></div><div><dt>Wins</dt><dd class="num">{sc.wins}</dd></div><div><dt>Result</dt><dd class={'num ' + tone2(sc.total)}>{r(sc.total)}</dd></div></dl>
          <p class="hint">1R is what you risk on one trade. +2R means you made twice that. Costs are taken off. A few good trades prove nothing: judge yourself after 100.</p>
          {session.done.length > 0 && <ul class="per">{[...session.done].reverse().map((d) => <li key={d.from + '-' + d.to}><span>{d.dir > 0 ? 'Buy' : 'Sell'}, {d.how}, {d.to - d.from} candles</span><b class={'num ' + tone2(d.r)}>{r(d.r)}</b></li>)}</ul>}
        </Card>
      </>)}
    </Page>
  );
}
const r = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + 'R';
const tone2 = (v: number) => (v > 0.004 ? 'up' : v < -0.004 ? 'down' : '');
