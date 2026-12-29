/** Your broker account: connect Exness, let the bot trade it, watch and close what it does. */
import { useState } from 'preact/hooks';
import { nextWindow } from '../bot/clock';
import { LEGS, type Block, type PairId, type Settings } from '../bot/engine';
import type { LiveRound } from '../exness/trader';
import { cash, clock, dayName, signed, span, tone } from '../format';
import { LINKS } from '../guide';
import { canStayAwake, desktop, hasMt5, native, open, platform } from '../shell';
import { useStore } from '../store';
import { Card, Sheet, Switch } from '../ui/bits';
import { Icon } from '../ui/icons';
import { RoundList } from './rounds';
import './account.css';
import './broker.css';

const EXNESS = 'https://my.exness.com/';
const GUIDE = 'https://www.exness-api.com/';

const WAIT: Record<Block, (until: number, now: number, c: Settings) => string> = {
  off: () => 'Not watched', locked: () => 'Locked by the loss limit', paused: () => 'Off', balance: () => 'Balance too small for this stop loss',
  day: () => 'Daily limit hit, back tomorrow', resting: (until, now) => `Resting after a loss, ${span(until - now)}`,
  weekend: () => 'Closed for the weekend', daychange: () => 'Day change, prices are poor', hours: (_, now, c) => `Opens ${clock(nextWindow(now, c).from)}`,
};

/** What the bot is doing on the account, in a few words. */
export function brokerLine(s: ReturnType<typeof useStore>): string {
  const t = s.live;
  if (t.status === 'connecting') return 'Connecting…';
  if (t.status === 'trouble') return 'Not connected';
  if (t.real && !t.saved.unlocked) return 'Real money locked';
  return t.saved.auto ? 'Trading by itself' : 'Bot is off here';
}

const Badge = ({ demo }: { demo: boolean }) => <span class={`acc-badge ${demo ? 'demo' : 'real'}`}>{demo ? 'DEMO' : 'REAL'}</span>;

const Risk = () => (
  <section class="card acc-risk" aria-labelledby="br-risk">
    <h2 id="br-risk"><Icon n="alert" />Real money can be lost</h2>
    <p>In tests on past prices this strategy only about <b>broke even</b>. Use a <b>demo account for at least 3 months</b> first.</p>
  </section>
);

function Field({ id, label, hint, value, set, secret, numeric, placeholder }: { id: string; label: string; hint?: string; value: string; set: (v: string) => void; secret?: boolean; numeric?: boolean; placeholder?: string }) {
  const [show, setShow] = useState(false);
  // the input's kind is one of two words, which the typings want spelled out
  const kind = (secret && !show ? 'password' : 'text') as 'text';
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <div>
        <input id={id} type={kind} inputMode={numeric ? 'numeric' : 'text'} value={value} placeholder={placeholder} spellcheck={false} autocomplete="off" autocapitalize="off" autocorrect="off" aria-describedby={hint ? id + '-h' : undefined} onInput={(e) => set(e.currentTarget.value)} />
        {secret && <button type="button" class="plain small" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>}
      </div>
      {hint && <p id={id + '-h'} class="hint">{hint}</p>}
    </div>
  );
}

function ConnectForm() {
  const s = useStore();
  const [account, setAccount] = useState('');
  const [keyId, setKeyId] = useState('');
  const [key, setKey] = useState('');
  const [gateway, setGateway] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const full = account.trim() && keyId.trim() && key.trim() && gateway.trim();
  const go = async (e: Event) => {
    e.preventDefault();
    if (!full || busy) return;
    setBusy(true);
    setError('');
    try { await s.connectBroker({ account, keyId, key, gateway }); setKey(''); } catch (x) { setError(x instanceof Error ? x.message : 'Could not connect'); }
    setBusy(false);
  };
  return (
    <form class="br-form" onSubmit={go}>
      <Field id="br-account" label="Account number" value={account} set={setAccount} numeric placeholder="e.g. 141593265" />
      <Field id="br-keyid" label="API key" value={keyId} set={setKeyId} placeholder="exnsk-…" />
      <Field id="br-key" label="Private key" value={key} set={setKey} secret hint="128 letters and numbers. Exness shows it once, when you make the key." />
      <Field id="br-host" label="DNS Hostname (Main)" value={gateway} set={setGateway} placeholder="from your API key page" />
      {error && <p class="note warn" role="alert">{error}</p>}
      <button type="submit" class="main wide" disabled={!full || busy}><Icon n="power" size={20} />{busy ? 'Connecting…' : 'Connect'}</button>
      <p class="hint">Your key stays in this device’s protected storage and goes to Exness only. Guard it like a password: delete it in Exness if you lose this device.</p>
    </form>
  );
}

function Connect() {
  return (
    <>
      <Card title="Connect Exness" side={<span class="hint">{platform === 'windows' ? 'This computer' : 'This phone'}</span>}>
        <p class="hint">The bot trades your account from here, with no MetaTrader. It needs an account on the <b>Exness platform</b> (an MT4 or MT5 account will not work this way), in <b>US dollars</b>.</p>
        <ol class="steps">
          <li><div><b>Open a demo account.</b> In Exness, create a demo account on the <b>Exness platform</b>, in USD, with $1,000 or more. Exness must have verified your identity.</div></li>
          <li><div><b>Make an API key.</b> In your Personal Area open <b>API Management</b> and choose <b>Create API key</b>.</div></li>
          <li><div><b>Set it up.</b> Trading: <b>Full access</b>. Pick that demo account.</div></li>
          <li><div><b>Copy three things</b> from the key page: the <b>API key</b>, the <b>private key</b> and <b>DNS Hostname (Main)</b>. Paste them below.</div></li>
        </ol>
        <div class="two">
          <button type="button" class="plain" onClick={() => open(EXNESS)}><Icon n="open" size={18} />Open Exness</button>
          <button type="button" class="plain" onClick={() => open(GUIDE)}><Icon n="book" size={18} />API guide</button>
        </div>
        {native ? <ConnectForm /> : <p class="note warn">Connecting works in the installed Android, iPhone and Windows apps, not in a web browser.</p>}
        {!native && <button type="button" class="main" onClick={() => open(LINKS.releases)}>Get the app</button>}
      </Card>
      <Mt5Card />
    </>
  );
}

function Mt5Card() {
  const s = useStore();
  return (
    <Card title="Or use MetaTrader 5">
      <p class="hint">For an MT5 account at Exness or any other broker. The robot runs inside MetaTrader on a <b>Windows computer or VPS</b>. Phone MetaTrader apps cannot run robots, but they can watch.</p>
      <ol class="steps">
        <li><div>In Exness, create an <b>MT5</b> demo account. Note its <b>login</b>, <b>server</b> and password.</div></li>
        <li><div>On the computer, install MetaTrader 5 from Exness and sign in with them. Let it save the password.</div></li>
        <li><div>{hasMt5 ? <>Press <b>Set up MetaTrader 5</b> below, then <b>Start bot</b>.</> : <>Install <b>QuadBasket for Windows</b> there, open <b>Settings → MetaTrader 5</b> and press <b>Start bot</b>.</>}</div></li>
        <li><div>Exness names markets by account type: <b>GBPUSDm</b> on Standard, <b>GBPUSD</b> on Pro and Raw Spread.</div></li>
      </ol>
      {hasMt5
        ? <button type="button" class="main" onClick={() => s.openOver('mt5')}>Set up MetaTrader 5</button>
        : <button type="button" class="plain" onClick={() => open(LINKS.releases)}><Icon n="open" size={18} />Get the Windows app</button>}
    </Card>
  );
}

function Round({ r, ask }: { r: LiveRound; ask: (pair: PairId) => void }) {
  const s = useStore();
  const value = s.live.profit[r.pair];
  const open = r.legs.filter((l) => !l.closed).length;
  return (
    <article class="br-round">
      <div>
        <h3>{r.instrument} <span class="hint">{r.dir > 0 ? 'buying' : 'selling'} since {clock(r.opened)}</span></h3>
        <p class="hint">{r.settling != null ? 'Trades are closed. Waiting for Exness to report the result.' : r.status === 'opening' ? 'Opening the trades…' : r.status === 'closing' ? 'Closing…' : `${open} of ${LEGS} trades open. Target ${cash(r.target)}, max loss ${cash(r.maxLoss, 0)}.`}</p>
      </div>
      <b class={`num big ${tone(value ?? 0)}`}>{value == null ? '…' : signed(value)}</b>
      <button type="button" class="plain wide" disabled={r.status !== 'open' || s.live.status !== 'on'} onClick={() => ask(r.pair)}>Close now</button>
    </article>
  );
}

function RealLock() {
  const s = useStore();
  const [words, setWords] = useState('');
  return (
    <form class="br-lock" onSubmit={(e) => { e.preventDefault(); if (s.live.unlock(words)) setWords(''); else s.say('Type GO LIVE in capital letters to unlock'); }}>
      <p class="acc-real"><Icon n="alert" /><span><b>This is real money.</b> The bot opens nothing on this account until you unlock it. You can lose what you put in.</span></p>
      <Field id="br-golive" label="Type GO LIVE to unlock" value={words} set={setWords} />
      <button type="submit" class="main danger wide" disabled={words.trim() !== 'GO LIVE'}>Unlock real money</button>
    </form>
  );
}

function Account() {
  const s = useStore();
  const t = s.live;
  const a = t.account;
  const [ask, setAsk] = useState<PairId | 'leave' | null>(null);
  const locked = !!a && !a.demo && !t.saved.unlocked;
  const now = s.now();
  const need = a && s.settings.maxLoss > (a.balance * s.settings.riskPct) / 100 + 1e-9 ? Math.ceil((s.settings.maxLoss * 100) / s.settings.riskPct) : 0;
  const why = (pair: PairId) => {
    if (!t.markets[pair]) return 'Not offered on this account';
    if (t.saved.rounds[pair]) return t.saved.rounds[pair]!.settling != null ? 'Waiting for Exness to report' : 'Round running';
    if (t.settling) return 'Waiting for another result';
    if (!t.armed) return locked ? 'Locked' : 'Off';
    const block = t.blocked(pair);
    if (block) return WAIT[block](t.saved.books?.pauseUntil[pair] ?? now, now, s.settings);
    return t.passed[pair] ?? (s.feed.status !== 'live' ? 'Waiting for prices' : s.settings.entry === 'smart' ? 'Watching for a dip' : 'Ready');
  };
  const switchOn = (on: boolean) => {
    t.setAuto(on);
    // a phone or a closed window would stop the bot, so keep it running
    if (on && canStayAwake && !s.prefs.background) { s.setPrefs({ background: true }); s.say(desktop ? 'It now keeps running when you close the window' : 'It now keeps running with the screen off'); }
  };
  return (
    <>
      <section class={`card acc-account ${a && !a.demo ? 'is-real' : ''}`} aria-label="Broker account">
        <header>
          <div><h2>Exness · {t.saved.account}</h2><p class="hint" role="status">{t.status === 'on' ? (a?.name ?? 'Connected') : brokerLine(s)}</p></div>
          {a && <Badge demo={a.demo} />}
        </header>
        {a && !a.demo && t.saved.unlocked && <p class="acc-real"><Icon n="alert" /><span><b>REAL MONEY.</b> The bot trades with your money{t.saved.auto ? '' : ' when you switch it on'}.</span></p>}
        {t.note && <p class="note warn" role="status">{t.note}</p>}
        {a && (
          <dl class="acc-money">
            <div><dt>Balance</dt><dd class="num">{cash(a.balance)}</dd></div>
            <div><dt>Equity</dt><dd class="num">{cash(a.equity)}</dd></div>
          </dl>
        )}
        {a?.closeOnly && <p class="note warn">Exness only allows closing trades on this account right now.</p>}
        {need > 0 && <p class="note warn">One lost round could cost {cash(s.settings.maxLoss, 0)}, so the bot needs {cash(need, 0)} or more on the account.</p>}
        {a && (locked ? <RealLock /> : <Switch id="br-auto" on={t.saved.auto} set={switchOn} label="Trade by itself" hint={t.saved.auto ? 'It opens and closes rounds on this account' : 'Off: it opens nothing. Open rounds are still looked after.'} />)}
        {t.locked && <div class="note warn"><p>The loss limit locked the bot on this account. Look at the rounds below before you go on.</p><button type="button" class="plain small" onClick={() => t.unlockDrop()}>Unlock</button></div>}
      </section>

      {t.rounds.length > 0 && <Card title="Open now">{t.rounds.map((r) => <Round key={r.pair} r={r} ask={setAsk} />)}</Card>}

      {a && (
        <Card title="Markets" side={<button type="button" class="inline" onClick={() => s.go('settings')}>Bot settings</button>}>
          <ul class="per">{s.settings.pairs.map((p) => <li key={p}><b>{t.markets[p] ?? p}</b><span>{why(p)}</span></li>)}</ul>
          <p class="hint">{s.settings.lot.toFixed(2)} lot × 4 trades, {cash(s.settings.target)} target {s.settings.cash === 'each' ? 'each' : 'together'}, {cash(s.settings.maxLoss / 4)} stop loss each. The same settings as practice.</p>
        </Card>
      )}

      <Card title="Rounds on this account">
        {t.history.length ? <RoundList done={t.history} max={8} /> : <p class="hint">Finished rounds show here. The bot waits for a sharp dip, so the first can take days.</p>}
      </Card>

      <Card title="Good to know">
        <ul class="dots">
          <li>{platform === 'ios' ? <>On iPhone the bot works only while the app is <b>open on screen</b>.</> : <>Keep this {platform === 'windows' ? 'computer' : 'phone'} on and online. {canStayAwake ? 'Leave “Keep running” on in Settings.' : ''}</>}</li>
          <li>Every trade has its stop loss and target <b>at Exness</b>, so they work even when the app is closed. The time limit and Friday close need the app.</li>
          <li>Connect on <b>one device only</b>, and do not also run the MetaTrader robot on this account.</li>
        </ul>
        <button type="button" class="plain wide" onClick={() => setAsk('leave')}>Disconnect this account</button>
      </Card>
      <Mt5Card />

      {ask === 'leave' && (
        <Sheet title="Disconnect this account?" close={() => setAsk(null)}>
          <p>The app forgets your key and stops watching.{t.rounds.length ? ' Your open trades stay at Exness with their stop loss and target.' : ''}</p>
          <p class="hint">To switch the key off for good, delete it in Exness under API Management.</p>
          <div class="two"><button type="button" class="plain" onClick={() => setAsk(null)}>Stay connected</button><button type="button" class="main" onClick={() => { setAsk(null); void s.disconnectBroker(); }}>Disconnect</button></div>
        </Sheet>
      )}
      {ask && ask !== 'leave' && (
        <Sheet title={`Close the ${ask} round now?`} close={() => setAsk(null)}>
          {t.saved.rounds[ask]
            ? <p>All its open trades close at the current price. Right now it is at <b class={'num ' + tone(t.profit[ask] ?? 0)}>{signed(t.profit[ask] ?? 0)}</b>.</p>
            : <p>This round has already ended.</p>}
          <div class="two"><button type="button" class="plain" onClick={() => setAsk(null)}>Keep it open</button><button type="button" class={`main ${t.real ? 'danger' : ''}`} disabled={!t.saved.rounds[ask]} onClick={() => { void t.closeRound(ask); setAsk(null); }}>Close all trades</button></div>
        </Sheet>
      )}
    </>
  );
}

export function Broker() {
  const s = useStore();
  return (
    <div class="account">
      <header class="acc-head">
        <button type="button" class="inline acc-back" onClick={() => s.openOver(null)}><Icon n="back" size={18} />Back</button>
        <h1 class="page-title">Your broker</h1>
        <p class="hint">{s.live.saved.account ? 'The bot on your own account.' : 'Connect your account and the bot trades it by itself. Start with a demo.'}</p>
      </header>
      <div class="acc-cols">
        <Risk />
        <div class="acc-main">{s.live.saved.account ? <Account /> : <Connect />}</div>
      </div>
    </div>
  );
}

/** The line at the top of the screen while the broker screen is open. */
export function BrokerStatus() {
  const s = useStore();
  const t = s.live;
  const on = t.status === 'on';
  return <span class={`status ${on ? 'live' : t.status === 'trouble' ? 'offline' : ''}`} role="status"><i />{!t.saved.account ? 'No account' : on ? (t.real ? 'Real account' : 'Demo account') : t.status === 'connecting' ? 'Connecting' : 'Not connected'}</span>;
}

/** On the Home screen: the way in, and how the account is doing. */
export function BrokerCard() {
  const s = useStore();
  const t = s.live;
  const a = t.account;
  return (
    <Card class="br-home">
      <button type="button" class="link" onClick={() => s.openOver('broker')}>
        <Icon n="power" />
        {t.saved.account
          ? <span><b>Exness {a ? <>{a.demo ? 'demo' : 'REAL'} · <span class="num">{cash(a.balance)}</span></> : t.saved.account}</b>{brokerLine(s)}{t.rounds.length ? ` · ${t.rounds.length} round${t.rounds.length > 1 ? 's' : ''} open` : t.history.length ? ` · last round ${dayName(t.history[t.history.length - 1].closed)}` : ''}</span>
          : <span><b>Connect your broker</b>Let the bot trade your Exness account. Start with a demo</span>}
        <Icon n="right" size={18} />
      </button>
    </Card>
  );
}
