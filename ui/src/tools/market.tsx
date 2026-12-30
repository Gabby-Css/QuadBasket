/** Find tokens, check one, and look up what a public address holds. All read only. */
import { useEffect, useState } from 'preact/hooks';
import { open } from '../shell';
import { useStore } from '../store';
import { Card, Pick } from '../ui/bits';
import { Icon } from '../ui/icons';
import { SOL_MINT, findTokens, holdings, isAddress, quotes, report, type Quote, type Report, type TokenRow, type Wallet } from './data';
import { aiPrompt, judge, warnings } from './logic';
import { Field, Page, Trouble, age, big, pct, price, useLoad } from './parts';
import { entry, keep, load } from './save';
import { tone } from '../format';

let kind: 'trending' | 'new' = 'trending';

export function Find() {
  const s = useStore();
  const [which, setWhich] = useState(kind);
  const list = useLoad<TokenRow[]>();
  const get = () => void list.run(() => findTokens(which));
  useEffect(() => { kind = which; get(); }, [which]);
  return (
    <Page title="Find tokens">
      <Card>
        <Pick label="Show" value={which} set={setWhich} options={[['trending', 'Trending'], ['new', 'Newest']]} />
        <p class="hint">Solana tokens from GeckoTerminal. Being on this list does not make a token safe or good. Many new tokens go to zero.</p>
        <button type="button" class="plain" disabled={list.busy} onClick={get}><Icon n="replay" size={18} />Refresh</button>
        <Trouble {...list} />
      </Card>
      {list.data && (
        <Card title={`${list.data.length} tokens`}>
          <ul class="token-list">
            {list.data.map((t) => (
              <li key={t.mint}>
                <button type="button" onClick={() => s.openTool('check', t.mint)}>
                  <span><b>{t.name}</b>{age(t.created, s.now())} old · liquidity {big(t.liquidity)} · volume {big(t.volume24h)}</span>
                  <span class="right"><b class="num">{price(t.price)}</b><em class={'num ' + tone((t.change24h ?? 0) / 100)}>{pct(t.change24h)}</em></span>
                </button>
              </li>
            ))}
          </ul>
          {!list.data.length && <p class="hint">The list is empty right now. Try Refresh in a minute.</p>}
        </Card>
      )}
    </Page>
  );
}

interface Checked { mint: string; q?: Quote; r?: Report; at: number; lost: string }

export function Check() {
  const s = useStore();
  const [text, setText] = useState(s.mint);
  const found = useLoad<Checked>();
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState('');
  const mint = text.trim();
  const look = (m: string) => {
    if (!isAddress(m)) return;
    s.mint = m;
    setCopied('');
    void found.run(async () => {
      const [q, r] = await Promise.allSettled([quotes([m], 0), report(m)]);
      if (q.status === 'rejected' && r.status === 'rejected') throw r.reason;
      return {
        mint: m, at: s.now(),
        q: q.status === 'fulfilled' ? q.value[m] : undefined,
        r: r.status === 'fulfilled' ? r.value : undefined,
        lost: q.status === 'rejected' ? 'The price service did not answer.' : r.status === 'rejected' ? 'The risk report did not answer.' : '',
      };
    });
  };
  useEffect(() => { if (s.mint) look(s.mint); }, []);
  const d = found.data;
  const j = d && judge(d.q, d.r);
  const warn = d ? warnings(d.q, d.r, d.at) : [];
  const save = () => {
    if (!d || !j) return;
    const k = load();
    k.journal = [entry(d.mint, d.q, d.r, j, note.trim(), d.at), ...k.journal].slice(0, 500);
    s.say(keep(k) ? 'Saved to your journal' : 'This device is out of storage', 'plain');
    setNote('');
  };
  const prompt = () => d && j ? aiPrompt({ token_address: d.mint, observed_utc: new Date(d.at * 1000).toISOString(), symbol: d.q?.symbol ?? 'UNKNOWN', price_usd: d.q?.price ?? 'UNKNOWN', liquidity_usd: d.q?.liquidity ?? 'UNKNOWN', volume_24h_usd: d.q?.volume24h ?? 'UNKNOWN', risk_report: d.r ?? 'UNKNOWN', app_label: j.verdict, app_reasons: [...j.bad, ...j.missing] }) : '';
  const copy = async () => {
    const t = prompt();
    try { await navigator.clipboard.writeText(t); setCopied('Copied. Paste it into Grok, Claude or any AI chat.'); }
    catch { setCopied(t); }
  };
  return (
    <Page title="Check a token">
      <Card>
        <Field id="mint" label="Token address (Solana mint)" value={text} set={setText} placeholder="Paste the full address" />
        <button type="button" class="main" disabled={!isAddress(mint) || found.busy} onClick={() => look(mint)}>Check it</button>
        {mint && !isAddress(mint) && <p class="error" role="alert">That is not a full Solana address.</p>}
        <p class="hint">Copy the address itself. Many fake tokens use the same name as a real one.</p>
        <Trouble {...found} />
      </Card>
      {d && j && !found.busy && (<>
        <Card title={d.q ? `${d.q.symbol} · ${d.q.name}` : 'Unknown token'}>
          <p class={'verdict v-' + j.verdict.split(' ')[0].toLowerCase()}><b>{j.verdict}</b><span>{j.verdict === 'REJECT' ? 'At least one serious problem was found.' : j.verdict === 'INCOMPLETE' ? 'Something important is unknown. Do not treat it as safe.' : 'No serious problem found by these checks. This is not a reason to buy.'}</span></p>
          {d.lost && <p class="note warn">{d.lost}</p>}
          {j.bad.length > 0 && <><h3>Problems</h3><ul class="marks bad">{j.bad.map((t) => <li key={t}><Icon n="alert" size={18} />{t}</li>)}</ul></>}
          {j.missing.length > 0 && <><h3>Unknown</h3><ul class="marks">{j.missing.map((t) => <li key={t}><Icon n="alert" size={18} />{t}</li>)}</ul></>}
          {warn.length > 0 && <><h3>Read carefully</h3><ul class="marks">{warn.map((t) => <li key={t}><Icon n="alert" size={18} />{t}</li>)}</ul></>}
          {j.fine.length > 0 && <><h3>Passed</h3><ul class="marks good">{j.fine.map((t) => <li key={t}><Icon n="check" size={18} />{t}</li>)}</ul></>}
          <dl class="facts">
            <div><dt>Price</dt><dd class="num">{price(d.q?.price)}</dd></div>
            <div><dt>Liquidity</dt><dd class="num">{big(d.q?.liquidity)}</dd></div>
            <div><dt>Volume, 24 hours</dt><dd class="num">{big(d.q?.volume24h)}</dd></div>
            <div><dt>Price change, 24 hours</dt><dd class="num">{pct(d.q?.change24h)}</dd></div>
            <div><dt>Market age</dt><dd>{age(d.q?.created, s.now())}</dd></div>
            <div><dt>Holders</dt><dd class="num">{d.r?.holders?.toLocaleString('en-US') ?? 'unknown'}</dd></div>
            <div><dt>Creator still holds</dt><dd class="num">{d.r?.creatorPct === undefined ? 'unknown' : d.r.creatorPct.toFixed(1) + '%'}</dd></div>
          </dl>
          <p class="hint">Price from DexScreener, report from RugCheck, read {new Date(d.at * 1000).toLocaleTimeString()}. Services can be wrong or late.</p>
        </Card>
        <Card title="Next">
          <Field id="note" label="Your note" value={note} set={setNote} placeholder="Why you looked at it" />
          <div class="two">
            <button type="button" class="main" onClick={save}><Icon n="save" size={18} />Save to journal</button>
            <button type="button" class="plain" onClick={() => s.openTool('paper', d.mint)}>Practice trade</button>
          </div>
          <div class="two">
            <button type="button" class="plain" onClick={() => void copy()}>Copy AI question</button>
            <button type="button" class="plain" onClick={() => open('https://rugcheck.xyz/tokens/' + d.mint)}>RugCheck<Icon n="open" size={15} /></button>
          </div>
          {d.r?.creator && <button type="button" class="plain" onClick={() => { s.wallet = d.r!.creator!; s.openTool('wallet'); }}>See the creator's wallet</button>}
          {copied && (copied.startsWith('You are') ? <textarea class="copy" readOnly rows={8} value={copied} aria-label="AI question, select all and copy" onFocus={(e) => (e.target as HTMLTextAreaElement).select()} /> : <p class="note good" role="status">{copied}</p>)}
        </Card>
      </>)}
    </Page>
  );
}

interface Looked { wallet: Wallet; rows: { mint: string; symbol: string; amount: number; value?: number; frozen: boolean; native?: boolean }[]; unpriced: number; lost: boolean }

export function WalletLook() {
  const s = useStore();
  const [text, setText] = useState(s.wallet);
  const found = useLoad<Looked>();
  const address = text.trim();
  const look = () => void found.run(async () => {
    const wallet = await holdings(address);
    const some = wallet.tokens.slice(0, 89);
    let lost = false;
    const q = await quotes([...new Set([SOL_MINT, ...some.map((t) => t.mint)])], 0).catch(() => { lost = true; return {} as Record<string, Quote>; });
    const rows: Looked['rows'] = [{ mint: SOL_MINT, symbol: 'SOL', amount: wallet.sol, frozen: false, native: true }, ...some.map((t) => ({ ...t, symbol: t.mint === SOL_MINT ? 'Wrapped SOL' : q[t.mint]?.symbol ?? t.mint.slice(0, 4) + '…', native: false }))]
      .map((t) => ({ ...t, value: q[t.mint]?.price === undefined ? undefined : t.amount * q[t.mint].price! }))
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    return { wallet, rows, lost, unpriced: rows.filter((r) => r.value === undefined).length + wallet.tokens.length - some.length };
  });
  // opened from a token's report: look straight away, and forget the address afterwards
  useEffect(() => { if (s.wallet) { s.wallet = ''; if (isAddress(address)) look(); } }, []);
  const d = found.data;
  const total = d?.rows.some((r) => r.value !== undefined) ? d.rows.reduce((a, r) => a + (r.value ?? 0), 0) : undefined;
  return (
    <Page title="Look up a wallet">
      <Card>
        <Field id="wallet" label="Public wallet address (Solana)" value={text} set={setText} placeholder="Paste a public address" />
        <button type="button" class="main" disabled={!isAddress(address) || found.busy} onClick={look}>Look it up</button>
        <p class="note warn">Only ever paste a <b>public address</b>. Never type a seed phrase or private key here or anywhere. Nobody honest asks for it.</p>
        <p class="hint">The address is sent to Jupiter (jup.ag) to read its balances.</p>
        <Trouble {...found} />
      </Card>
      {d && !found.busy && (
        <Card title="What it holds now">
          {d.lost && <p class="error" role="alert">The price service did not answer, so values are unknown. Try again in a minute.</p>}
          <dl class="stats"><div><dt>Priced value</dt><dd class="num">{big(total)}</dd></div><div><dt>Tokens</dt><dd class="num">{d.wallet.tokens.length}</dd></div></dl>
          <ul class="token-list">
            {d.rows.slice(0, 40).map((r) => (
              <li key={r.native ? 'sol' : r.mint}>
                <button type="button" disabled={r.mint === SOL_MINT} onClick={() => s.openTool('check', r.mint)}>
                  <span><b>{r.symbol}</b><i class="num">{r.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })}</i>{r.frozen && ' · frozen'}</span>
                  <span class="right"><b class="num">{r.value === undefined ? 'no price' : big(r.value)}</b></span>
                </button>
              </li>
            ))}
          </ul>
          {d.unpriced > 0 && <p class="hint">{d.unpriced} {d.unpriced === 1 ? 'holding has' : 'holdings have'} no price and {d.unpriced === 1 ? 'is' : 'are'} not in the total.</p>}
          <p class="hint">This shows balances only, not past profit. A big balance does not mean the owner is good at trading, and copying a wallet is a common way to get trapped.</p>
        </Card>
      )}
    </Page>
  );
}
