import { useState } from 'preact/hooks';
import type { Done } from '../bot/engine';
import { cash, clock, dayName, signed, tone } from '../format';
import { saveText } from '../shell';
import { useStore } from '../store';
import { Card, MoneyChart } from '../ui/bits';
import { Icon } from '../ui/icons';

export const WHY: Record<Done['reason'], string> = { 'cash out': 'Cashed out', 'profit kept': 'Kept the profit', 'max loss': 'Hit the stop loss', 'time limit': 'Ran out of time', weekend: 'Closed for the weekend', 'closed by you': 'Closed by you', 'could not open all 4 trades': 'Not all 4 opened', 'result not confirmed': 'Result not confirmed by Exness', 'one trade already closed': 'One trade had closed' };

export function RoundList({ done, show, max = 40 }: { done: Done[]; show?: (d: Done) => void; max?: number }) {
  const [n, setN] = useState(max);
  const list = [...done].reverse();
  let day = '';
  return (
    <>
      <ul class="rounds">
        {list.slice(0, n).map((d) => {
          const today = dayName(d.closed);
          const head = today !== day ? (day = today) : '';
          const row = <><i class={'mark-dot ' + tone(d.result)}><Icon n={d.result > 0 ? 'up' : 'fall'} size={16} /></i><span><b>{d.pair}</b>{WHY[d.reason]}, {clock(d.closed)}</span><b class={'num ' + tone(d.result)}>{signed(d.result)}</b></>;
          return <li key={d.n}>{head && <h3>{head}</h3>}{show ? <button type="button" onClick={() => show(d)}>{row}</button> : <div>{row}</div>}</li>;
        })}
      </ul>
      {list.length > n && <button type="button" class="plain wide" onClick={() => setN(n + 60)}>Show older rounds</button>}
    </>
  );
}

export function Stats({ done, start }: { done: Done[]; start: number }) {
  const won = done.filter((d) => d.result > 0).length;
  const net = done.reduce((a, d) => a + d.result, 0);
  let bal = start, best = start, drop = 0;
  for (const d of done) { bal += d.result; best = Math.max(best, bal); drop = Math.max(drop, best - bal); }
  return (
    <dl class="stats">
      <div><dt>Result</dt><dd class={'num ' + tone(net)}>{signed(net)}</dd></div>
      <div><dt>Rounds</dt><dd class="num">{done.length}</dd></div>
      <div><dt>Won</dt><dd class="num">{done.length ? Math.round((won / done.length) * 100) : 0}%</dd></div>
      <div><dt>Deepest drop</dt><dd class="num">{cash(drop)}</dd></div>
    </dl>
  );
}

export function Rounds() {
  const s = useStore();
  const done = s.state.done;
  if (!done.length) {
    return (
      <div class="page"><h1 class="page-title">Rounds</h1>
        <Card class="empty"><h2>No finished rounds yet</h2><p>Each round the bot finishes is listed here, wins and losses. In Smart mode that is about one a month on each market.</p>
          <button type="button" class="main" onClick={() => s.openTool('replay')}>Replay the last 60 days</button></Card></div>
    );
  }
  const first = done[0].balance - done[0].result;
  const csv = () => saveText('quadbasket-rounds.csv', 'text/csv', ['round,market,side,opened,closed,result,reason,balance', ...done.map((d) => [d.n, d.pair, d.dir > 0 ? 'buy' : 'sell', new Date(d.opened * 1000).toISOString(), new Date(d.closed * 1000).toISOString(), d.result.toFixed(2), d.reason, d.balance.toFixed(2)].join(','))].join('\n'));
  return (
    <div class="page">
      <h1 class="page-title">Rounds</h1>
      <Card>
        <Stats done={done} start={first} />
        <MoneyChart lines={[{ name: 'Balance', kind: 'main', values: [first, ...done.map((d) => d.balance)] }]} labels={['Start', ...done.map((d) => dayName(d.closed))]} base={first} summary={`Practice balance from ${cash(first)} to ${cash(s.state.balance)} over ${done.length} rounds`} />
      </Card>
      <Card title="All rounds" side={<button type="button" class="plain small" onClick={csv}><Icon n="save" size={18} />Export</button>}><RoundList done={done} show={(d) => s.show({ kind: 'round', done: d })} /></Card>
    </div>
  );
}
