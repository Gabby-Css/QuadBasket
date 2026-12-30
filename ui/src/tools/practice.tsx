/** Paper trading of real tokens with pretend money, the research journal and the trade size calculator. */
import { useEffect, useState } from 'preact/hooks';
import { saveText } from '../shell';
import { useStore } from '../store';
import { cash, signed, tone } from '../format';
import { Card, Pick } from '../ui/bits';
import { Icon } from '../ui/icons';
import { isAddress, quotes, type Quote } from './data';
import { FEE, breakEven, freshPaper, paperBuy, paperSell, paperStats, positionSize, type Paper, type SizeMarket } from './logic';
import { Field, Page, Trouble, big, price, useLoad } from './parts';
import { keep, load, toCsv, type Entry } from './save';

export function PaperTrade() {
  const s = useStore();
  const [paper, setPaper] = useState<Paper>(() => load().paper);
  const [text, setText] = useState(s.mint);
  const [amount, setAmount] = useState('50');
  const [note, setNote] = useState('');
  const [said, setSaid] = useState('');
  const [working, setWorking] = useState(false);
  const live = useLoad<Record<string, Quote>>();
  const mint = text.trim();
  const update = () => {
    const wanted = [...new Set([...paper.open.map((p) => p.mint), ...(isAddress(mint) ? [mint] : [])])];
    if (wanted.length) void live.run(() => quotes(wanted));
  };
  useEffect(() => {
    update();
    const t = setInterval(update, 30_000);
    return () => clearInterval(t);
  }, [mint, paper.open.length]);
  const change = (next: Paper) => {
    const k = load();
    if (!keep({ ...k, paper: next })) s.say('This device is out of storage', 'loss');
    setPaper(next);
  };
  // every order reads a fresh price first
  const order = async (make: (held: Paper, q: Quote | undefined) => { paper: Paper; done: string } | { error: string }, of: string) => {
    setWorking(true); setSaid('');
    try {
      const q = (await quotes([of], 0))[of];
      const r = make(load().paper, q);
      if ('error' in r) setSaid(r.error);
      else { change(r.paper); setSaid(r.done); setNote(''); }
    } catch (e) { setSaid(e instanceof Error ? e.message : 'The order was not filled.'); }
    setWorking(false);
  };
  const buy = () => void order((held, q) => {
    if (!q) return { error: 'No market was found for that token, so the order was not filled.' };
    const r = paperBuy(held, q, Number(amount), note.trim(), Math.round(s.now()));
    return 'error' in r ? r : { paper: r.paper, done: `Bought ${q.symbol} at ${price(r.price)}, costs included.` };
  }, mint);
  const sell = (of: string, part: number) => void order((held, q) => {
    const r = paperSell(held, q, of, part, Math.round(s.now()));
    return 'error' in r ? r : { paper: r.paper, done: `Sold for ${cash(r.got)}.` };
  }, of);
  const now = live.data?.[mint];
  const stats = paperStats(paper);
  const value = (p: Paper['open'][number]) => (live.data?.[p.mint]?.price === undefined ? undefined : p.units * live.data[p.mint].price!);
  return (
    <Page title="Paper trading">
      <Card>
        <dl class="stats">
          <div><dt>Practice cash</dt><dd class="num">{cash(paper.cash)}</dd></div>
          <div><dt>Closed result</dt><dd class={'num ' + tone(stats.net)}>{signed(stats.net)}</dd></div>
          <div><dt>Wins</dt><dd class="num">{stats.wins} of {stats.trades}</dd></div>
        </dl>
        <p class="hint">Pretend money, real prices. No wallet is used and nothing real is bought.</p>
      </Card>
      <Card title="Buy">
        <Field id="pmint" label="Token address" value={text} set={setText} placeholder="Paste an address, or pick from Find tokens" />
        {now && <p class="hint">{now.symbol}: {price(now.price)}, liquidity {big(now.liquidity)}</p>}
        <Field id="amount" label="Amount in practice dollars" value={amount} set={setAmount} mode="decimal" />
        <Field id="why" label="Why are you buying?" value={note} set={setNote} placeholder="Write it before you buy" />
        <button type="button" class="main" disabled={working || !isAddress(mint)} onClick={buy}>{working ? 'Working…' : 'Practice buy'}</button>
        {said && <p class="note" role="status">{said}</p>}
        <Trouble error={live.error} busy={false} />
        <p class="hint">Each order pays a {FEE * 100}% fee plus price impact. Real trades can be worse: delays, bots and failed transactions are not simulated.</p>
      </Card>
      {paper.open.length > 0 && (
        <Card title="Holding">
          {paper.open.map((p) => {
            const v = value(p);
            return (
              <div class="hold" key={p.mint}>
                <div class="row"><div><span>{p.symbol}</span><p>Paid {cash(p.cost)}{p.note && ` · ${p.note}`}</p></div><b class={'num ' + (v === undefined ? '' : tone(v - p.cost))}>{v === undefined ? 'no price' : signed(v - p.cost)}</b></div>
                <div class="two">
                  <button type="button" class="plain small" disabled={working} onClick={() => sell(p.mint, 0.5)}>Sell half</button>
                  <button type="button" class="plain small" disabled={working} onClick={() => sell(p.mint, 1)}>Sell all</button>
                </div>
              </div>
            );
          })}
        </Card>
      )}
      {paper.done.length > 0 && (
        <Card title="Closed trades">
          <ul class="per">{paper.done.slice(0, 30).map((f) => <li key={f.id}><span>{f.symbol}{f.note && ` · ${f.note}`}</span><b class={'num ' + tone(f.got - f.cost)}>{signed(f.got - f.cost)}</b></li>)}</ul>
        </Card>
      )}
      {(paper.done.length > 0 || paper.open.length > 0) && <button type="button" class="plain" disabled={working} onClick={() => { if (confirm('Start again with $1,000 of practice money? Your practice trades will be removed.')) change(freshPaper()); }}>Start again with $1,000</button>}
    </Page>
  );
}

export function Journal() {
  const s = useStore();
  const [list, setList] = useState<Entry[]>(() => load().journal);
  const drop = (id: number) => {
    const k = load();
    k.journal = k.journal.filter((e) => e.id !== id);
    keep(k);
    setList(k.journal);
  };
  return (
    <Page title="Journal">
      <Card side={<button type="button" class="plain small" disabled={!list.length} onClick={() => saveText('quadbasket-research.csv', 'text/csv', toCsv(list))}><Icon n="save" size={18} />Export</button>} title={`${list.length} ${list.length === 1 ? 'record' : 'records'}`}>
        <p class="hint">What you saw, when you saw it and what you decided. Export opens in Excel or Google Sheets.</p>
        {!list.length && <><p class="lead">Nothing saved yet. Check a token, then tap Save to journal.</p><button type="button" class="main" onClick={() => s.openTool('check')}>Check a token</button></>}
      </Card>
      {list.map((e) => (
        <Card key={e.id} title={e.symbol || e.mint.slice(0, 6)}>
          <p class={'verdict v-' + e.verdict.split(' ')[0].toLowerCase()}><b>{e.verdict}</b><span>{new Date(e.at * 1000).toLocaleString()}</span></p>
          {e.reasons && <p class="hint">{e.reasons}</p>}
          {e.note && <p>{e.note}</p>}
          <div class="two">
            <button type="button" class="plain small" onClick={() => s.openTool('check', e.mint)}>Check again</button>
            <button type="button" class="plain small" onClick={() => drop(e.id)}>Remove</button>
          </div>
        </Card>
      ))}
    </Page>
  );
}

export function SizeCalc() {
  const s = useStore();
  const [market, setMarket] = useState<SizeMarket>('XAUUSD');
  const [balance, setBalance] = useState(String(Math.round(s.prefs.startBalance)));
  const [risk, setRisk] = useState('1');
  const [stop, setStop] = useState('5');
  const [reward, setReward] = useState('2');
  const usdcad = s.recent.USDCAD?.at(-1)?.c;
  const r = positionSize(market, Number(balance), Number(risk), Number(stop), usdcad);
  const stopName = market === 'token' ? 'Stop distance, percent below entry' : market === 'XAUUSD' ? 'Stop distance, dollars of gold price' : 'Stop distance, pips';
  const pick = (m: SizeMarket) => { setMarket(m); setStop(m === 'token' ? '25' : m === 'XAUUSD' ? '5' : '20'); };
  return (
    <Page title="Trade size">
      <Card>
        <Pick label="Market" value={market} set={pick} options={[['XAUUSD', 'Gold'], ['EURUSD', 'EURUSD'], ['GBPUSD', 'GBPUSD'], ['AUDUSD', 'AUDUSD'], ['USDCAD', 'USDCAD'], ['token', 'Token']]} />
        <Field id="bal" label="Account size, dollars" value={balance} set={setBalance} mode="decimal" />
        <Field id="risk" label="Risk per trade, percent" value={risk} set={setRisk} mode="decimal" hint="Many careful traders use 1% or less." />
        <Field id="stop" label={stopName} value={stop} set={setStop} mode="decimal" />
      </Card>
      <Card title="Result">
        {r ? <>
          <dl class="stats"><div><dt>Trade size</dt><dd class="num">{r.units}</dd></div><div><dt>Money at risk</dt><dd class="num">{cash(r.risk)}</dd></div></dl>
          <p>{r.detail}</p>
          {r.warn && <p class="note warn">{r.warn}</p>}
        </> : <p class="hint">Fill in all three numbers.</p>}
        <p class="hint">This is for your own trades. The robot uses its own settings.</p>
      </Card>
      <Card title="How often must you win?">
        <Field id="reward" label="A win is this many times a loss" value={reward} set={setReward} mode="decimal" />
        <p>Just to break even, before costs, you need to win <b class="num">{Math.round(breakEven(Number(reward)) * 100)}%</b> of trades.</p>
      </Card>
    </Page>
  );
}
