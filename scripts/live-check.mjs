// Asks the real price server the same questions as the app, with the address of each app version. Prints PASS or FAIL.
const URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const origins = { android: 'https://appassets.androidplatform.net', ios: 'qb://app', windows: 'app://quadbasket', web: 'https://gabby-css.github.io' };
let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', text); };
for (const [name, origin] of Object.entries(origins)) {
  try {
    const ws = new WebSocket(URL, { headers: { origin } });
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = (e) => no(new Error(e.message ?? 'refused')); setTimeout(() => no(new Error('timeout')), 15000); });
    let n = 0; const wait = new Map(); let ticks = 0;
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.msg_type === 'ohlc') { ticks++; return; } wait.get(m.req_id)?.(m); };
    const ask = (m) => new Promise((ok, no) => { const id = ++n; wait.set(id, ok); ws.send(JSON.stringify({ ...m, req_id: id })); setTimeout(() => no(new Error('no answer')), 20000); });
    say(true, `${name}: connected`);
    if (name !== 'android') { const m = await ask({ ping: 1 }); say(m.ping === 'pong', `${name}: ping`); ws.close(); continue; }
    const now = Math.floor(Date.now() / 1000);
    for (const p of ['GBPUSD', 'AUDUSD', 'EURUSD', 'USDCAD']) {
      const five = await ask({ ticks_history: 'frx' + p, style: 'candles', granularity: 300, adjust_start_time: 1, count: 1500, end: 'latest' });
      say(five.candles?.length >= 1000, `${p}: ${five.candles?.length ?? five.error?.message} five-minute candles`);
      const from = now - 20 * 86400; const one = await ask({ ticks_history: 'frx' + p, style: 'candles', granularity: 60, adjust_start_time: 1, count: 5000, start: from, end: String(from + 4900 * 60) });
      const t = (one.candles ?? []).map((c) => c.epoch); say(t.length > 2000 && t.every((x, i) => !i || x > t[i - 1]), `${p}: ${t.length || one.error?.message} one-minute candles from 20 days ago, first ${t[0] - from}s after the start`);
      const live = await ask({ ticks_history: 'frx' + p, style: 'candles', granularity: 60, adjust_start_time: 1, count: 90, end: 'latest', subscribe: 1 }); say(!!live.subscription?.id, `${p}: live stream`);
    }
    await new Promise((r) => setTimeout(r, 8000)); const d = new Date().getUTCDay(); console.log(`${ticks} live prices in 8 seconds${d === 0 || d === 6 ? ' (weekend)' : ''}`); if (d > 0 && d < 5) say(ticks > 3, 'prices are moving');
    ws.close();
  } catch (e) { say(false, `${name}: ${e.message}`); }
}
process.exit(bad ? 1 : 0);
