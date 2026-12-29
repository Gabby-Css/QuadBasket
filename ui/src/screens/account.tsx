/** Real account (MetaTrader 5): start the robot, watch it, pause or close it. Windows app only. */
import { useState } from 'preact/hooks';
import { clock, dayName, tone } from '../format';
import { addRobot, commandable, keyOf, mt5, openFolder, order, running, startBot, symbolOk, useMt5, useWatch, type Command, type Robot, type Round, type Terminal } from '../mt5';
import { saveAsset } from '../shell';
import { Baskets } from '../ui/baskets';
import { Card, Sheet } from '../ui/bits';
import { Icon } from '../ui/icons';
import './account.css';

type Ask = { kind: 'start'; id: string; symbol: string } | { kind: 'order'; key: string; command: Command };

const REASONS: Record<string, string> = {
  'cash out': 'Cashed out', 'profit kept': 'Kept the profit', 'max loss': 'Hit the stop loss', 'time limit': 'Ran out of time', weekend: 'Closed for the weekend',
  'closed by you': 'Closed by you', 'closed by hand': 'Closed by hand', 'one trade already closed': 'One trade had closed',
  'too many trades': 'Closed for safety', 'could not open all 4 trades': 'Not all 4 opened', 'leftover trades': 'Left-over trades',
};

/** Money in the account's own currency. */
function money(v: number, currency = '', sign = false) {
  const n = Math.abs(v);
  let out: string;
  try { out = new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n); }
  catch { out = (n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currency).trim(); }
  return (v <= -0.005 ? '−' : sign && v >= 0.005 ? '+' : '') + out;
}

export const AccountIcon = ({ size = 24 }: { size?: number }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3.500" y="8" width="17" height="11.500" rx="2.500" /><path d="M8.500 8V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2M3.500 13h17" />
  </svg>
);

/** Replaces the price feed's "Live" at the top, which would be misread next to a real account. */
export function AccountStatus() {
  const on = useMt5().robots.some(running);
  return <span class={`status ${on ? 'live' : ''}`} role="status"><i />{on ? 'Robot running' : 'Robot not running'}</span>;
}

const Risk = () => (
  <section class="card acc-risk" aria-labelledby="acc-risk-h">
    <h2 id="acc-risk-h"><Icon n="alert" />Real money can be lost</h2>
    <p>In tests from 2020 to 2025 this strategy only <b>broke even</b>. Practise on a <b>demo account for at least 3 months</b> first.</p>
    <p class="hint">Real-money trading stays locked inside MetaTrader until you type <b>GO LIVE</b> in the robot’s own settings. This app cannot do that.</p>
  </section>
);

function TerminalStart({ t, ask }: { t: Terminal; ask: (a: Ask) => void }) {
  const a = mt5.attempts[t.id];
  const [symbol, setSymbol] = useState(a?.symbol ?? 'GBPUSD');
  const ok = symbolOk(symbol);
  // the market without the letter some account types add
  const base = symbol.replace(/[a-z]$/, '');
  const waiting = a && !a.busy && a.ok;
  const late = waiting && Date.now() - a.at > 60_000;
  const id = 'sym-' + t.id;
  return (
    <form class="acc-term" onSubmit={(e) => { e.preventDefault(); if (ok && !a?.busy) ask({ kind: 'start', id: t.id, symbol }); }}>
      <div class="acc-term-name"><b>{t.name}</b>{t.path && <span class="hint">{t.path}</span>}</div>
      <div class="acc-go">
        <label for={id}>Market
          <input id={id} value={symbol} maxLength={20} spellcheck={false} autocomplete="off" autocapitalize="off" aria-invalid={!ok} aria-describedby={id + '-h'} onInput={(e) => setSymbol(e.currentTarget.value.trim())} />
        </label>
        <button type="submit" class="main" disabled={!ok || a?.busy}><Icon n="power" size={20} />{a?.busy ? 'Starting…' : 'Start bot'}</button>
      </div>
      <div class="acc-kinds" role="group" aria-label="Exness account type">
        <span class="hint">Exness account type:</span>
        {([['Standard', 'm'], ['Pro or Raw', '']] as const).map(([name, end]) => <button key={name} type="button" class="plain small" aria-pressed={symbol === base + end} onClick={() => setSymbol(base + end)}>{name}</button>)}
      </div>
      <p id={id + '-h'} class={ok ? 'hint' : 'error'}>{ok ? 'Type it exactly as your broker shows it, for example GBPUSD, GBPUSDm or XAUUSD (gold).' : 'Use letters, numbers and . # + - _ only.'}</p>
      {a?.message && <p class={`note ${a.ok ? '' : 'warn'}`} role="status">{a.message}</p>}
      {waiting && <p class="acc-wait" role="status"><i />Waiting for the robot to say hello…</p>}
      {late && <p class="hint">Nothing yet? In MetaTrader, check that the account is signed in, the market name is right and a QuadBasket panel is on the chart. If not, start it by hand below.</p>}
    </form>
  );
}

function ByHand() {
  return (
    <details class="acc-hand">
      <summary>Start it by hand instead</summary>
      <ol class="steps">
        <li><div><b>Add the robot.</b>
          {mt5.terminals?.map((t) => (
            <div key={t.id} class="acc-add">
              <button type="button" class="plain small" onClick={() => addRobot(t.id)}><Icon n="save" size={18} />Add robot to MetaTrader</button>
              <button type="button" class="inline" onClick={() => openFolder(t.id)}>Open folder</button>
              <span class="hint">{t.name}{t.installed ? ' · robot added' : ''}</span>
              {mt5.added[t.id] && <p class={`note ${mt5.added[t.id].ok ? '' : 'warn'}`} role="status">{mt5.added[t.id].message}</p>}
            </div>
          ))}
          {!mt5.terminals?.length && <div class="acc-add"><button type="button" class="plain small" onClick={() => saveAsset('QuadBasket.mq5', 'QuadBasket.mq5', 'text/plain')}><Icon n="save" size={18} />Save the robot file</button><span class="hint">In MetaTrader click File → Open Data Folder, then put it in MQL5 → Experts.</span></div>}
        </div></li>
        <li><div><b>Not in MetaTrader’s list?</b> Press <b>F4</b>, double-click <b>QuadBasket.mq5</b> and press <b>F7</b>. It should say 0 errors.</div></li>
        <li><div>Open a <b>GBPUSD</b> chart and click <b>M5</b> at the top.</div></li>
        <li><div>Press <b>Ctrl+N</b>. Drag <b>QuadBasket</b> from Expert Advisors onto the chart, tick <b>Allow Algo Trading</b> and press OK.</div></li>
        <li><div>Click the <b>Algo Trading</b> button at the top so that it turns green.</div></li>
      </ol>
    </details>
  );
}

function StartPanel({ ask }: { ask: (a: Ask) => void }) {
  const found = !!mt5.terminals?.length;
  return (
    <>
      <ol class="steps">
        <li class={found ? 'done' : ''}><div><b>Install MetaTrader 5</b> from your broker and open it once.</div></li>
        <li><div><b>Sign in with a DEMO account</b> (File → Open an Account). Choose the <b>Hedge</b> type with $1,000 or more, and let MetaTrader save the password.</div></li>
        <li><div><b>Close MetaTrader</b>, then press <b>Start bot</b>. It opens again with the robot already trading.</div></li>
      </ol>
      {mt5.terminals === null && <p class="acc-wait" role="status"><i />Looking for MetaTrader 5…</p>}
      {mt5.terminals?.length === 0 && <p class="note warn" role="status">MetaTrader 5 was not found on this computer. Install it and open it once. It shows up here by itself.</p>}
      {mt5.terminals?.map((t) => <TerminalStart key={t.id} t={t} ask={ask} />)}
      <ByHand />
    </>
  );
}

function RobotView({ r, many, ask }: { r: Robot; many: boolean; ask: (a: Ask) => void }) {
  const on = running(r);
  const key = keyOf(r);
  const busy = mt5.pending[key];
  const can = on && commandable(r) && !busy;
  const send = (command: Command) => (command === 'close' || !r.demo ? ask({ kind: 'order', key, command }) : order(r, command));
  const fill = r.open && r.target > 0 ? { value: r.net, target: r.target, limit: r.maxLoss || r.target } : null;
  return (
    <article class={`acc-bot ${on ? '' : 'off'}`}>
      <header><h3>{r.symbol}{many ? ` · bot ${r.magic}` : ''}</h3><span class={`acc-run ${on ? 'on' : ''}`}><i />{on ? (r.paused ? 'Paused' : 'Running') : 'Not running'}</span></header>
      {!on && <p class="note warn">Last heard from: {dayName(r.at)}, {clock(r.at)}. Open MetaTrader 5 to see why. These are the last numbers.</p>}
      {!r.ready ? <p class="note warn" role="status"><b>The robot cannot start yet.</b> {r.status}</p> : <p class="acc-says" role="status">{r.status}</p>}
      {on && r.ready && !r.algo && <p class="note warn">Algo Trading is off. In MetaTrader, click the <b>Algo Trading</b> button so it turns green.</p>}
      {r.locked && <p class="note warn">Locked by the total loss limit. Only the <b>Unlock</b> button on the chart in MetaTrader can unlock it.</p>}
      {r.open && (
        <div class="acc-round">
          <div class="acc-baskets" aria-hidden="true"><Baskets fills={[fill, fill, fill, fill]} /></div>
          <div class="acc-net"><b class={`num huge ${tone(r.net)}`}>{money(r.net, r.currency, true)}</b><span>of {money(r.target, r.currency)} target</span></div>
          <progress value={Math.max(0, r.net)} max={r.target || 1} aria-label="Progress to the target" />
          <p class="hint">{r.dir > 0 ? 'Buying' : 'Selling'}{r.since > 0 ? ` since ${clock(r.since)}` : ''} · {r.legs} of 4 trades open · round stop loss {money(r.maxLoss, r.currency)}. The baskets show the whole round.</p>
        </div>
      )}
      <dl class="stats">
        <div><dt>Today</dt><dd class={`num ${tone(r.today)}`}>{money(r.today, r.currency, true)}</dd></div>
        <div><dt>Total</dt><dd class={`num ${tone(r.total)}`}>{money(r.total, r.currency, true)}</dd></div>
        <div><dt>Rounds won</dt><dd class="num">{r.wins} of {r.rounds}</dd></div>
      </dl>
      {commandable(r) ? (
        <div class="two">
          <button type="button" class="plain" disabled={!can || !r.ready} onClick={() => send(r.paused ? 'resume' : 'pause')}>{r.paused ? 'Resume' : 'Pause'}</button>
          <button type="button" class="plain" disabled={!can || !r.open} onClick={() => send('close')}>Close now</button>
        </div>
      ) : <p class="hint">Because of the “_” in this market name, use the Pause and Close buttons on the chart in MetaTrader.</p>}
      {busy && <p class="acc-wait" role="status"><i />Sent. Waiting for the robot…</p>}
    </article>
  );
}

function AccountCard({ robots, ask }: { robots: Robot[]; ask: (a: Ask) => void }) {
  const a = robots.reduce((x, y) => (y.at > x.at ? y : x));
  const real = robots.some((r) => !r.demo);
  const unlocked = robots.some((r) => r.realUnlocked);
  return (
    <section class={`card acc-account ${real ? 'is-real' : ''}`} aria-label={`${real ? 'Real' : 'Demo'} account ${a.login}`}>
      {real && <p class="acc-real"><Icon n="alert" /><span><b>REAL MONEY ACCOUNT.</b> {unlocked ? 'The robot is unlocked: it trades with your money, and you can lose it.' : 'The robot is locked and opens no new rounds.'}</span></p>}
      <header>
        <div><h2>{a.company || a.server}</h2><p class="hint">{a.server} · account {a.login}</p></div>
        <span class={`acc-badge ${real ? 'real' : 'demo'}`}>{real ? 'REAL' : 'DEMO'}</span>
      </header>
      <dl class="acc-money">
        <div><dt>Balance</dt><dd class="num huge">{money(a.balance, a.currency)}</dd></div>
        <div><dt>Equity</dt><dd class="num huge">{money(a.equity, a.currency)}</dd></div>
      </dl>
      {robots.map((r) => <RobotView key={keyOf(r)} r={r} many={robots.filter((x) => x.symbol === r.symbol).length > 1} ask={ask} />)}
    </section>
  );
}

function RecentRounds({ rounds }: { rounds: Round[] }) {
  const [n, setN] = useState(8);
  const several = new Set(rounds.map((r) => r.login)).size > 1;
  return (
    <Card title="Recent rounds">
      {!rounds.length && <p class="hint">Finished rounds show here. The robot waits for a sharp dip, so the first one can take weeks.</p>}
      <ul class="rounds">
        {rounds.slice(0, n).map((r, i) => (
          <li key={`${r.login}-${r.t}-${r.magic}-${i}`}><div>
            <i class={'mark-dot ' + tone(r.result)}><Icon n={r.result > 0 ? 'up' : 'fall'} size={16} /></i>
            <span><b>{r.symbol} {r.dir > 0 ? 'buy' : 'sell'}</b>{REASONS[r.reason] ?? r.reason}, {dayName(r.t)} {clock(r.t)}{several ? ` · ${r.login}` : ''}</span>
            <b class={'num ' + tone(r.result)}>{money(r.result, mt5.currency[r.login], true)}</b>
          </div></li>
        ))}
      </ul>
      {rounds.length > n && <button type="button" class="plain wide" onClick={() => setN(n + 20)}>Show older rounds</button>}
    </Card>
  );
}

function Confirm({ ask, close }: { ask: Ask; close: () => void }) {
  if (ask.kind === 'start') {
    return (
      <Sheet title={`Start the bot on ${ask.symbol}?`} close={close}>
        <p>MetaTrader 5 opens with <b>automatic trading switched on</b>. The robot can then open and close trades by itself, on the account MetaTrader signs in to.</p>
        <p>Use a demo account first. On a real account the robot stays locked until you type GO LIVE in its own settings.</p>
        <p class="hint">Any other robot already on your MetaTrader charts can trade too.{ask.symbol.includes('_') ? ' With this market name, Pause and Close now only work on the chart in MetaTrader.' : ''}</p>
        <div class="two"><button type="button" class="plain" onClick={close}>Not now</button><button type="button" class="main" onClick={() => { startBot(ask.id, ask.symbol); close(); }}>Start bot</button></div>
      </Sheet>
    );
  }
  const r = mt5.robots.find((x) => keyOf(x) === ask.key);
  // the round can end, or the robot stop, while the question is on screen
  const gone = !r || !running(r) || (ask.command === 'close' && !r.open);
  const real = !!r && !r.demo;
  const [title, yes] = ask.command === 'close' ? ['Close this round now?', 'Close all trades'] : ask.command === 'pause' ? ['Pause the robot?', 'Pause'] : ['Resume the robot?', 'Resume'];
  return (
    <Sheet title={title} close={close}>
      {real && <p class="acc-real"><Icon n="alert" /><span><b>REAL MONEY ACCOUNT {r.login}</b></span></p>}
      {gone ? <p>There is nothing to do any more: the {ask.command === 'close' ? 'round has ended' : 'robot has stopped'}.</p>
        : ask.command === 'close' ? <p>All open trades of the {r.symbol} round close at the current price. Right now the round is at <b class={'num ' + tone(r.net)}>{money(r.net, r.currency, true)}</b>.</p>
          : ask.command === 'pause' ? <p>It opens no new rounds. A round that is already open keeps running to its target or its limit.</p>
            : <p>The robot may open new trades on this account again.</p>}
      <div class="two">
        <button type="button" class="plain" onClick={close}>{ask.command === 'close' ? 'Keep it open' : 'Cancel'}</button>
        <button type="button" class={`main ${real ? 'danger' : ''}`} disabled={gone} onClick={() => { order(r!, ask.command); close(); }}>{yes}</button>
      </div>
    </Sheet>
  );
}

export function Account({ back }: { back: () => void }) {
  useWatch();
  const m = useMt5();
  const [ask, setAsk] = useState<Ask | null>(null);
  const seen = m.robots.filter((r) => Date.now() / 1000 - r.at < 7 * 86_400);
  const live = seen.some(running);
  const accounts = [...new Set(seen.map((r) => `${r.login}|${r.server}`))].map((id) => seen.filter((r) => `${r.login}|${r.server}` === id));
  // a real account is never below a demo one
  accounts.sort((a, b) => Number(a[0].demo) - Number(b[0].demo));
  return (
    <div class="account">
      <header class="acc-head">
        <button type="button" class="inline acc-back" onClick={back}><Icon n="back" size={18} />Your broker</button>
        <h1 class="page-title">MetaTrader 5</h1>
        <p class="hint">The same robot, inside MetaTrader 5 on your own broker account, Exness or another. Demo or real.</p>
      </header>
      <div class="acc-cols">
        <Risk />
        <div class="acc-main">
          {!live && <Card title="Start the bot"><StartPanel ask={setAsk} /></Card>}
          {accounts.map((robots) => <AccountCard key={`${robots[0].login}|${robots[0].server}`} robots={robots} ask={setAsk} />)}
          {live && <details class="card acc-more"><summary>Start the bot on another market or MetaTrader</summary><StartPanel ask={setAsk} /></details>}
        </div>
        <div class="acc-side">
          <RecentRounds rounds={m.rounds} />
          <Card title="Good to know">
            <ul class="dots">
              <li>Keep this computer on and online, with MetaTrader open. The robot runs there, so you may close this app.</li>
              <li>This app never sees your password. It can pause, resume and close. It cannot open a trade itself.</li>
              <li>The practice settings here do not change the MetaTrader robot. Its own settings open with F7 on its chart.</li>
            </ul>
          </Card>
        </div>
      </div>
      {ask && <Confirm ask={ask} close={() => setAsk(null)} />}
    </div>
  );
}
