import { useEffect, useRef, useState } from 'preact/hooks';
import { replay, type LabResult } from '../bot/lab';
import { cash, dayName, signed, tone } from '../format';
import { RECORD } from '../record';
import { useStore } from '../store';
import { Card, MoneyChart, Pick } from '../ui/bits';
import { RoundList, Stats } from './rounds';

let kept: { days: number; result: LabResult; mode: string } | null = null;

export function Replay() {
  const s = useStore();
  const [picked, setDays] = useState(kept?.days ?? 60);
  const [res, setRes] = useState(kept);
  const [busy, setBusy] = useState<{ p: number; note: string } | null>(null);
  const [err, setErr] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const mode = `${s.settings.entry === 'smart' ? 'Smart' : 'Non-stop'}, ${cash(s.settings.target)} on ${s.settings.cash === 'each' ? 'each trade' : 'all four together'}, ${s.settings.pairs.join(', ')}`;
  const smart = s.settings.entry === 'smart';
  const n = s.settings.pairs.length;
  const days = smart ? picked : Math.min(picked, 60);
  const long = days > 60;
  const run = async () => {
    setErr(''); setBusy({ p: 0, note: 'Starting' }); s.replaying = true;
    try {
      const r = await replay(s.feed, s.settings, s.prefs.startBalance, days, (p, note) => setBusy({ p, note }), () => alive.current);
      if (r) { kept = { days, result: r, mode }; setRes(kept); }
    } catch { setErr(s.feed.status === 'live' ? 'The price server did not answer. Please try again.' : 'You are offline. Connect to the internet and try again.'); }
    s.replaying = false;
    if (alive.current) setBusy(null);
  };
  const r = res?.result;
  const R = RECORD;
  return (
    <div class="page">
      <h1 class="page-title">Replay</h1>
      <Card>
        <p class="lead">Let the bot trade real past prices, right now. Your own practice balance does not change.</p>
        <Pick label="Days to replay" value={days} set={setDays} options={smart ? [[7, '7'], [30, '30'], [60, '60'], [180, '180']] : [[7, '7'], [30, '30'], [60, '60']]} />
        <p class="hint">Uses your settings: {mode}.{s.settings.stopAfterWins ? ' The replay does not switch off after winning.' : ''}{` Downloads about ${Math.max(1, Math.round((days + 7) * n * (smart ? 0.021 : 0.1)))} MB.`}</p>
        {long && <p class="hint">The first time takes about {Math.ceil(n * 2.2)} minutes, because the price server hands out old prices slowly. Keep the app open. After that it is quick.</p>}
        {busy ? <div class="busy" role="status"><progress max={1} value={busy.p} aria-label="Replay progress" /><span>{busy.note} <b class="num">{Math.round(busy.p * 100)}%</b></span></div>
          : <button type="button" class="main wide" disabled={s.feed.status !== 'live'} onClick={() => void run()}>{s.feed.status === 'live' ? 'Replay' : 'Waiting for a connection'}</button>}
        {err && <p class="error" role="alert">{err}</p>}
      </Card>
      {r && !busy && (
        <Card title={`The last ${res.days} days`}>
          <p class="hint">{res.mode}</p>
          {r.done.length ? <>
            <Stats done={r.done} start={r.start} />
            <MoneyChart lines={[{ name: 'Balance', kind: 'main', values: [r.start, ...r.done.map((d) => d.balance)] }]} labels={[dayName(r.from), ...r.done.map((d) => dayName(d.closed))]} base={r.start} summary={`Replay from ${cash(r.start)} to ${cash(r.end)}`} />
            {r.stopped && <p class="note warn">{r.stopped === 'locked' ? 'The bot locked itself during this replay, because the total loss limit was reached.' : 'The balance became too small to go on with these settings.'}</p>}
            {Object.keys(r.perPair).length > 1 && <ul class="per">{Object.entries(r.perPair).map(([k, v]) => <li key={k}><span>{k}</span><b class={'num ' + tone(v)}>{signed(v)}</b></li>)}</ul>}
            <details><summary>See the {r.done.length} rounds</summary><RoundList done={r.done} /></details>
          </> : <p class="lead">The bot opened no rounds in this time. In Smart mode that can happen. Try a longer time.</p>}
          <p class="note">A good replay does not promise a good future.</p>
        </Card>
      )}
      <Card title="The long test">
        <p class="lead">More than 15 years, 3 markets, smallest trade size, $4 take profit and $10 stop loss on each trade, stop moved to +$0.50 once a trade is $1 up, spread and estimated overnight fees taken off. The bot never switched itself off in this test.</p>
        <MoneyChart plus lines={[{ name: 'Evening hours', kind: 'main', values: R.evening.line }, { name: 'Any time', kind: 'soft', values: R.any.line }]} labels={R.years.map(String)} summary={`Profit added up from 2005 to 2020. The evening hours end at ${signed(R.evening.net)}. Any time ends at ${signed(R.any.net)}.`} />
        <table><caption>What happened after that, on EURUSD, May 2020 to 2025</caption><thead><tr><th>Trading hours</th><th>Rounds</th><th>Won</th><th>Result</th></tr></thead>
          <tbody><tr><td>Evening</td><td class="num">{R.recent.evening.rounds}</td><td class="num">{R.recent.evening.won}%</td><td class="num">{signed(R.recent.evening.net)}</td></tr><tr><td>Any time</td><td class="num">{R.recent.any.rounds}</td><td class="num">{R.recent.any.won}%</td><td class="num">{signed(R.recent.any.net)}</td></tr></tbody></table>
        <p class="note warn">Winning often is not the same as making money. Any time won {R.recent.any.won}% of its rounds there and still lost.</p>
      </Card>
    </div>
  );
}
