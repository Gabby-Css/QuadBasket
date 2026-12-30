/** What the tools keep on this device: the practice account and the research journal. Nothing is sent anywhere. */
import type { Report, Quote } from './data';
import { freshPaper, type Judgement, type Paper } from './logic';

export interface Entry { id: number; at: number; mint: string; symbol: string; source: string; liquidity?: number; mint_authority?: string; freeze_authority?: string; top_holder?: number; wallet_evidence?: string; verdict: string; reasons: string; note: string }
export interface Kept { paper: Paper; journal: Entry[] }
export const KEY = 'quadbasket.tools.v1';

export function load(): Kept {
  const fresh: Kept = { paper: freshPaper(), journal: [] };
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!x) return fresh;
    const p = x.paper;
    return {
      paper: p && Number.isFinite(p.cash) && Array.isArray(p.open) && Array.isArray(p.done) ? p : fresh.paper,
      journal: Array.isArray(x.journal) ? x.journal : [],
    };
  } catch { return fresh; }
}
/** False when the device would not store it. */
export function keep(k: Kept) {
  try { localStorage.setItem(KEY, JSON.stringify(k)); return true; } catch { return false; }
}

const authority = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? 'off' : 'ON');
export const entry = (mint: string, q: Quote | undefined, r: Report | undefined, j: Judgement, note: string, at: number): Entry => ({
  id: Date.now() * 1000 + Math.floor(Math.random() * 1000), at, mint, symbol: q?.symbol ?? '', source: 'https://rugcheck.xyz/tokens/' + mint,
  liquidity: q?.liquidity, mint_authority: authority(r?.mintAuthority), freeze_authority: authority(r?.freezeAuthority), top_holder: r?.topHolder,
  wallet_evidence: r?.creatorPct === undefined ? undefined : `creator holds ${r.creatorPct.toFixed(1)}%; insiders among top holders: ${r.insiders ?? 'UNKNOWN'}`,
  verdict: j.verdict, reasons: [...j.bad, ...j.missing.map((m) => 'Missing: ' + m)].join(' '), note,
});

/** Text from outside must not run as a spreadsheet formula. */
export const cell = (v: unknown) => {
  if (v === undefined || v === '') return 'UNKNOWN';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (list: Entry[]) => ['token_address,symbol,observed_utc,source_url,liquidity_usd,mint_authority,freeze_authority,top_holder_pct,wallet_evidence,decision,reasons,note',
  ...list.map((e) => [e.mint, e.symbol, new Date(e.at * 1000).toISOString(), e.source, e.liquidity === undefined ? undefined : Math.round(e.liquidity), e.mint_authority, e.freeze_authority, e.top_holder?.toFixed(2), e.wallet_evidence, e.verdict, e.reasons, e.note].map(cell).join(','))].join('\n');
