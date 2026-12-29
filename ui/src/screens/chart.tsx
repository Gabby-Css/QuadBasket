/** Full-screen price chart for one market, drawn with TradingView Lightweight Charts (Apache-2.0). */
import {
  CandlestickSeries, ColorType, LineSeries, LineStyle, createChart, createSeriesMarkers, createTextWatermark,
  type IPriceLine, type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { PAIRS, type Candle, type PairId } from '../bot/engine';
import { FeedError, afterWeekend } from '../bot/feed';
import { clock, dayName, signed, tone } from '../format';
import { useStore } from '../store';
import { Pick } from '../ui/bits';
import { TIMEFRAMES, ema, indexAt, localTimes, merge, reach, roundLevels, rsi } from '../ui/candles';
import { Icon } from '../ui/icons';
import './chart.css';

type Levels = ReturnType<typeof roundLevels>;
interface Mark { t: number; dir: 1 | -1; result?: number }
interface View { key: object; size: number; list: Candle[]; fast: number[]; slow: number[]; power: number[]; marks: Mark[]; levels: Levels }

const priceOf = (id: PairId) => (v: number) => v.toFixed(PAIRS[id].digits);
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Everything that talks to the chart library. */
function painter(el: HTMLElement, id: PairId, point: (i: number | null) => void) {
  const price = priceOf(id);
  // Canvas text does not follow the page's text size by itself
  const text = Math.round((parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * 0.75);
  const chart = createChart(el, {
    autoSize: true,
    localization: { timeFormatter: (t: number) => new Date(t * 1000).toLocaleString([], { timeZone: 'UTC', weekday: 'short', hour: 'numeric', minute: '2-digit' }) },
    handleScroll: { vertTouchDrag: false },
    timeScale: { timeVisible: true, secondsVisible: false },
    rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.14 } },
  });
  let want: number[] = [];
  const candles = chart.addSeries(CandlestickSeries, {
    priceFormat: { type: 'custom', formatter: price, minMove: 10 ** -PAIRS[id].digits },
    // the round's three lines must stay on screen
    autoscaleInfoProvider: (auto: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
      const a = auto();
      return a?.priceRange && want.length ? { ...a, priceRange: { minValue: Math.min(a.priceRange.minValue, ...want), maxValue: Math.max(a.priceRange.maxValue, ...want) } } : a;
    },
  });
  const line = { lineWidth: 2 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
  const fast = chart.addSeries(LineSeries, line);
  const slow = chart.addSeries(LineSeries, line);
  const power = chart.addSeries(LineSeries, {
    ...line,
    priceFormat: { type: 'price', precision: 0, minMove: 1 },
    autoscaleInfoProvider: (auto: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
      const r = auto()?.priceRange;
      return { priceRange: { minValue: Math.min(25, r?.minValue ?? 25), maxValue: Math.max(75, r?.maxValue ?? 75) } };
    },
  }, 1);
  power.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 }, entireTextOnly: true });
  const guides = [30, 70].map((p) => power.createPriceLine({ price: p, lineWidth: 1, lineStyle: LineStyle.Dashed }));
  const [upper, lower] = chart.panes();
  upper.setStretchFactor(3);
  lower.setStretchFactor(1);
  const name = createTextWatermark(lower, { horzAlign: 'left', vertAlign: 'top', lines: [] });
  const arrows = createSeriesMarkers(candles, []);

  let shown: { key: object; n: number } | null = null;
  let framed = '';
  let view: View | null = null;
  let times: number[] = [];
  let lines: IPriceLine[] = [];
  let marked = '';
  let drawnLevels = '';
  let byKey = false;
  chart.subscribeCrosshairMove((p) => {
    if (p.point && p.logical != null) { byKey = false; point(Math.round(p.logical)); } else if (!byKey) point(null);
  });

  function level() {
    const l = view?.levels;
    const roomy = el.clientWidth >= 520;
    const sig = l ? `${roomy}${[l.entry, l.cashOut, l.maxLoss].map(price)}` : '';
    if (sig === drawnLevels) return;
    drawnLevels = sig;
    for (const x of lines) candles.removePriceLine(x);
    want = l ? [l.entry, l.cashOut, l.maxLoss] : [];
    lines = l ? ([['Entry', l.entry, '--ink'], ['Cash out', l.cashOut, '--up'], ['Stop loss', l.maxLoss, '--down']] as const)
      .map(([title, p, color]) => candles.createPriceLine({ price: p, title: roomy ? title : '', color: css(color), lineWidth: 1, lineStyle: LineStyle.LargeDashed })) : [];
  }

  function mark() {
    if (!view) return;
    const { list, size } = view;
    const found = view.marks.flatMap((m) => {
      const i = indexAt(list, m.t);
      if (i < 0) return [];
      const closing = m.result != null;
      const up = (m.dir > 0) !== closing;
      return [{
        time: times[i] as UTCTimestamp, position: up ? 'belowBar' as const : 'aboveBar' as const, shape: up ? 'arrowUp' as const : 'arrowDown' as const,
        color: css(!closing ? '--ink' : m.result! > 0 ? '--up' : '--down'), text: closing && size < 3600 ? signed(m.result!) : '',
      }];
    }).sort((a, b) => a.time - b.time);
    const sig = JSON.stringify(found);
    if (sig !== marked) { marked = sig; arrows.setMarkers(found); }
  }

  function theme() {
    const dim = css('--dim'), edge = css('--edge'), card = css('--card'), up = css('--up'), down = css('--down');
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: card }, textColor: dim, fontSize: text, fontFamily: css('--body'), panes: { separatorColor: css('--edge-2'), enableResize: false } },
      grid: { vertLines: { color: edge }, horzLines: { color: edge } },
      rightPriceScale: { borderColor: edge },
      timeScale: { borderColor: edge },
    });
    // rising candles are hollow, so direction does not depend on colour alone
    candles.applyOptions({ upColor: card, borderUpColor: up, wickUpColor: up, downColor: down, borderDownColor: down, wickDownColor: down });
    fast.applyOptions({ color: css('--ema-fast') });
    slow.applyOptions({ color: css('--ema-slow') });
    power.applyOptions({ color: css('--ink') });
    for (const g of guides) g.applyOptions({ color: css('--edge-2'), axisLabelColor: css('--well'), axisLabelTextColor: dim });
    name.applyOptions({ lines: [{ text: 'RSI 14', color: dim, fontSize: text, fontFamily: css('--body') }] });
    drawnLevels = marked = '';
    level();
    mark();
  }
  theme();

  return {
    theme,
    draw(v: View) {
      view = v;
      times = localTimes(v.list);
      const { list } = v;
      const bar = (c: Candle, i: number) => ({ time: times[i] as UTCTimestamp, open: c.o, high: c.h, low: c.l, close: c.c });
      // an average means little before it has seen as many candles as its length
      const dot = (values: number[], from: number) => (_: unknown, i: number) => (i < from ? { time: times[i] as UTCTimestamp } : { time: times[i] as UTCTimestamp, value: values[i] });
      const parts = [[fast, dot(v.fast, 49)], [slow, dot(v.slow, 199)], [power, dot(v.power, 14)]] as const;
      if (!shown || shown.key !== v.key || list.length < shown.n) {
        candles.setData(list.map(bar));
        for (const [series, make] of parts) series.setData(list.map(make));
      } else {
        for (let i = Math.max(0, shown.n - 1); i < list.length; i++) {
          candles.update(bar(list[i], i));
          for (const [series, make] of parts) series.update(make(list[i], i));
        }
      }
      shown = { key: v.key, n: list.length };
      // start at the newest candles when the timeframe changes (or real history replaces the last few minutes)
      const frame = `${v.size}:${list.length > 100}`;
      if (list.length && frame !== framed) {
        framed = frame;
        const bars = Math.max(36, Math.min(170, Math.round((el.clientWidth - 70) / 7)));
        chart.timeScale().setVisibleLogicalRange({ from: list.length - bars, to: list.length + 3 });
      }
      level();
      mark();
    },
    /** Puts the crosshair on candle `i`, scrolling to it if needed. */
    move(i: number) {
      const c = view?.list[i];
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!c || !r) return;
      const width = r.to - r.from;
      if (i < r.from + 1) chart.timeScale().setVisibleLogicalRange({ from: i - 2, to: i - 2 + width });
      else if (i > r.to - 1) chart.timeScale().setVisibleLogicalRange({ from: i + 2 - width, to: i + 2 });
      byKey = true;
      chart.setCrosshairPosition(c.c, times[i] as UTCTimestamp, candles);
    },
    zoom(by: number) {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (r) chart.timeScale().setVisibleLogicalRange({ from: r.to - Math.max(15, Math.min(1200, (r.to - r.from) * by)), to: r.to });
    },
    remove: () => chart.remove(),
  };
}

export function Chart({ id, close }: { id: PairId; close: () => void }) {
  const price = priceOf(id);
  const s = useStore();
  const [size, setSize] = useState(300);
  const [past, setPast] = useState<{ size: number; list: Candle[] } | null>(null);
  const [fail, setFail] = useState('');
  const [again, setAgain] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const box = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const paint = useRef<ReturnType<typeof painter> | null>(null);
  const kept = useRef<{ from: object | null; size: number; list: Candle[] }>({ from: null, size: 0, list: [] });
  const live = s.feed.status === 'live';

  // a layout effect, so that back button and focus are handed back the moment the chart closes
  useLayoutEffect(() => {
    const d = box.current!;
    const before = document.activeElement as HTMLElement | null;
    const back = window.qbBack;
    d.showModal();
    window.qbBack = () => { close(); return true; }; // the Android back button
    paint.current = painter(stage.current!, id, setAt);
    const watch = new MutationObserver(() => paint.current?.theme());
    watch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => {
      watch.disconnect();
      paint.current?.remove();
      paint.current = null;
      window.qbBack = back;
      d.close();
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  // one request for each timeframe, and again after the connection comes back
  useEffect(() => {
    setAt(null);
    setSaid('');
    if (!live) return;
    let gone = false;
    setFail('');
    const { from, to } = reach(size, s.now());
    s.feed.candles(id, size, from, to).then(
      (list) => { if (!gone) setPast({ size, list }); },
      (e) => {
        const why = e instanceof FeedError && e.code === 'RateLimit' ? 'The price server is busy. Wait a minute, then try again' : e instanceof Error ? e.message : 'Something went wrong';
        if (!gone) setFail(why.replace(/\.$/, ''));
      },
    );
    return () => { gone = true; };
  }, [id, size, live, again]);

  const history = past?.size === size ? past : null;
  if (kept.current.from !== history || kept.current.size !== size) kept.current = { from: history, size, list: history?.list ?? [] };
  // Live prices are folded in and kept, because s.recent only holds the last 90 minutes
  if (history || !live) kept.current.list = merge(kept.current.list, s.recent[id] ?? [], size);
  const list = kept.current.list;
  const n = list.length;

  const closes = list.map((c) => c.c);
  const fast = ema(closes, 50), slow = ema(closes, 200), power = rsi(closes);
  const pair = s.state.pairs[id];
  const round = pair?.round ?? null;
  const levels = round ? roundLevels(round, pair!.spreadX, s.bot.roundTarget(round)) : null;
  const done = s.state.done.filter((d) => d.pair === id && n > 0 && d.closed >= list[0].t);
  const marks: Mark[] = done.flatMap((d) => [{ t: d.opened, dir: d.dir }, { t: d.closed, dir: d.dir, result: d.result }]);
  if (round) marks.push({ t: round.opened, dir: round.dir });

  useEffect(() => { paint.current?.draw({ key: kept.current, size, list, fast, slow, power, marks: marks.filter((m) => n > 0 && m.t >= list[0].t), levels }); });

  const tf = TIMEFRAMES.find(([v]) => v === size)![1];
  const last = list[n - 1];
  const midnight = new Date(s.now() * 1000).setHours(0, 0, 0, 0) / 1000;
  const first = list.find((c) => c.t >= midnight);
  const change = first && last ? (last.c / first.o - 1) * 100 : null;
  const percent = change == null ? '' : `${change >= 0.005 ? '+' : change <= -0.005 ? '−' : ''}${Math.abs(change).toFixed(2)}%`;
  const i = at != null && at >= 0 && at < n ? at : n - 1;
  const shown = list[i];
  const recentNow = s.recent[id];
  const head = last?.c ?? recentNow?.[recentNow.length - 1]?.c; // known before the history arrives
  const value = (values: number[], from: number, show: (v: number) => string = price) => (i >= from ? show(values[i]) : '–');
  const when = (t: number) => `${dayName(t)} ${clock(t)}`;

  const recent = list.slice(-100);
  const summary = !last ? 'No prices to show yet.' : [
    `${id}, ${tf} candles. Last price ${price(last.c)} at ${when(last.t)}${percent && `, ${percent} today`}.`,
    `Over the last ${recent.length} candles: high ${price(Math.max(...recent.map((c) => c.h)))}, low ${price(Math.min(...recent.map((c) => c.l)))}.`,
    n >= 200 ? `EMA 50 is ${fast[n - 1] > slow[n - 1] ? 'above' : 'below'} EMA 200.` : '',
    n > 14 ? `RSI ${Math.round(power[n - 1])}, ${power[n - 1] < 30 ? 'below 30' : power[n - 1] > 70 ? 'above 70' : 'between 30 and 70'}.` : '',
    levels && round ? `Round open, ${round.dir > 0 ? 'buying' : 'selling'}: entry ${price(levels.entry)}, cash out ${price(levels.cashOut)}, stop loss ${price(levels.maxLoss)}.` : 'No round open.',
    done.length ? `${done.length} finished ${done.length === 1 ? 'round is' : 'rounds are'} marked with arrows.` : '',
  ].filter(Boolean).join(' ');

  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target !== e.currentTarget) return;
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (to != null && n) {
      e.preventDefault();
      const j = Math.max(0, Math.min(n - 1, to));
      paint.current?.move(j);
      setAt(j);
      const c = list[j];
      setSaid(`${when(c.t)}: open ${price(c.o)}, high ${price(c.h)}, low ${price(c.l)}, close ${price(c.c)}${j >= 14 ? `, RSI ${Math.round(power[j])}` : ''}`);
    } else if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault();
      paint.current?.zoom(e.key === '-' ? 1.4 : 0.7);
    }
  };

  const retry = <button type="button" class="plain small" onClick={() => { setFail(''); setAgain((a) => a + 1); }}>Try again</button>;
  const closed = afterWeekend(s.now()) > s.now();
  const note = !n ? null
    : !live ? <p class="trade-note">{s.feed.status === 'offline' ? 'Offline' : 'Reconnecting'}. These are the last prices received.</p>
    : fail ? <p class="trade-note">Could not refresh the chart. {retry}</p>
    : closed ? <p class="trade-note">The market is closed for the weekend.</p> : null;
  const cover = n ? null
    : s.feed.status === 'offline' ? <><b>You are offline</b><p>The chart loads when the connection returns.</p></>
    : !live ? <p>Connecting…</p>
    : fail ? <><b>Could not load prices</b><p>{fail}.</p>{retry}</>
    : !history ? <><i class="trade-spin" aria-hidden="true" /><p>Loading prices…</p></>
    : <><b>No prices for this period</b>{retry}</>;

  return (
    <dialog ref={box} class="trade" aria-labelledby="trade-title" onCancel={(e) => { e.preventDefault(); close(); }} onClose={close}>
      <header class="trade-head">
        <button type="button" class="ghost" aria-label="Back to markets" onClick={close}><Icon n="back" /></button>
        <div class="trade-name"><h2 id="trade-title">{id}</h2><span>{PAIRS[id].name}</span></div>
        <span class={`status ${s.feed.status}`} role="status"><i />{live ? (s.catching ? 'Catching up' : 'Live') : s.feed.status === 'offline' ? 'Offline' : 'Connecting'}</span>
      </header>
      <div class="trade-bar">
        <p class="trade-price"><b class="num big">{head ? price(head) : '…'}</b>{percent && <span class={`num ${tone(change! / 100)}`}>{percent} today</span>}</p>
        <Pick label="Timeframe" value={size} set={setSize} options={TIMEFRAMES} />
      </div>
      <div class="trade-legend num" aria-hidden="true">
        <p>{shown ? <><span>O {price(shown.o)}</span><span>H {price(shown.h)}</span><span>L {price(shown.l)}</span><span>C {price(shown.c)}</span></> : <span>&nbsp;</span>}</p>
        <p><span class="trade-key fast">EMA 50 <b>{value(fast, 49)}</b></span><span class="trade-key slow">EMA 200 <b>{value(slow, 199)}</b></span><span class="trade-key power">RSI <b>{value(power, 14, (v) => String(Math.round(v)))}</b></span></p>
      </div>
      {note}
      <div class="trade-stage">
        <div ref={stage} class="trade-canvas" tabIndex={0} role="application" aria-label={`${id} price chart. Left and right arrows read candles, plus and minus zoom.`} aria-describedby="trade-summary" onKeyDown={keys} />
        {cover && <div class="trade-cover" role="status">{cover}</div>}
      </div>
      {round && levels && (
        <dl class="trade-round">
          <div><dt>{round.dir > 0 ? 'Buying' : 'Selling'} now</dt><dd class={`num ${tone(s.bot.roundNow(id))}`}>{signed(s.bot.roundNow(id))}</dd></div>
          <div class="entry"><dt>Entry</dt><dd class="num">{price(levels.entry)}</dd></div>
          <div class="cash"><dt>Cash out</dt><dd class="num">{price(levels.cashOut)}</dd></div>
          <div class="loss"><dt>Stop loss</dt><dd class="num">{price(levels.maxLoss)}</dd></div>
        </dl>
      )}
      <p id="trade-summary" class="trade-sr">{summary}</p>
      <p class="trade-sr" aria-live="polite">{said}</p>
      <div class="toasts" role="status">{s.toast && <div key={s.toast.id} class={`toast ${s.toast.tone}`}>{s.toast.text}</div>}</div>
    </dialog>
  );
}
