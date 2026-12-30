/**
 * Public Solana token data for the research tools. Read only: no key, no wallet connection, no trading.
 * Sources: GeckoTerminal (lists and candles), DexScreener (price, liquidity, volume), RugCheck (risk report),
 * Jupiter (what a public address holds). A missing field stays undefined and is shown as unknown, never guessed.
 */
import type { Candle } from '../bot/engine';
import { http, native } from '../shell';

const GECKO = 'https://api.geckoterminal.com/api/v2/networks/solana';
const DEX = 'https://api.dexscreener.com/tokens/v1/solana/';
const RUG = 'https://api.rugcheck.xyz/v1/tokens/';
const JUP = 'https://lite-api.jup.ag/ultra/v1/holdings/';

export class DataError extends Error {}

const kept = new Map<string, { at: number; value: unknown }>();
export const forget = () => kept.clear();

export async function getJson(url: string, keep = 20_000): Promise<any> {
  const old = kept.get(url);
  if (old && Date.now() - old.at < keep) return old.value;
  let status: number, body: string;
  try {
    if (native) ({ status, body } = await http('GET', url, {}));
    else {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000), credentials: 'omit', referrerPolicy: 'no-referrer' });
      status = r.status;
      body = await r.text();
    }
  } catch {
    throw new DataError('No answer. Check your internet and try again.');
  }
  if (status === 429) throw new DataError('The free data service is busy. Wait a minute, then try again.');
  if (status === 400 || status === 404) throw new DataError('Nothing was found for that address.');
  if (status < 200 || status >= 300) throw new DataError(`The data service answered with error ${status}.`);
  try {
    const value = JSON.parse(body);
    if (kept.size > 60) kept.clear();
    kept.set(url, { at: Date.now(), value });
    return value;
  } catch {
    throw new DataError('The data service sent something unreadable.');
  }
}

const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
/** A Solana address: 32 to 44 characters of base58. */
export const isAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
/** Text from outside is shown as text only; this just keeps it short. */
const short = (s: unknown, max = 40) => String(s ?? '').slice(0, max);

/* ---------- Find tokens ---------- */

export interface TokenRow { mint: string; pool: string; name: string; price?: number; change1h?: number; change24h?: number; volume24h?: number; liquidity?: number; created?: number; buys24h?: number; sells24h?: number }

export function parsePools(json: any): TokenRow[] {
  const seen = new Set<string>();
  return (Array.isArray(json?.data) ? json.data : []).flatMap((p: any) => {
    const a = p?.attributes ?? {};
    const mint = String(p?.relationships?.base_token?.data?.id ?? '').replace(/^solana_/, '');
    if (!isAddress(mint) || seen.has(mint)) return [];
    seen.add(mint);
    const created = Date.parse(a.pool_created_at);
    return [{
      mint, pool: String(a.address ?? ''), name: short(a.name),
      price: num(a.base_token_price_usd), change1h: num(a.price_change_percentage?.h1), change24h: num(a.price_change_percentage?.h24),
      volume24h: num(a.volume_usd?.h24), liquidity: num(a.reserve_in_usd), created: Number.isFinite(created) ? created / 1000 : undefined,
      buys24h: num(a.transactions?.h24?.buys), sells24h: num(a.transactions?.h24?.sells),
    }];
  });
}
export const findTokens = async (kind: 'trending' | 'new') => parsePools(await getJson(`${GECKO}/${kind === 'new' ? 'new_pools' : 'trending_pools'}?page=1`, 60_000));

/* ---------- Price and liquidity ---------- */

export interface Quote { mint: string; symbol: string; name: string; price?: number; liquidity?: number; volume24h?: number; change24h?: number; created?: number; buys24h?: number; sells24h?: number; pool?: string; url?: string }

/** One row per token: the figures of its deepest pool, with liquidity added up over all pools. */
export function parseQuotes(json: any, wanted: string[]): Record<string, Quote> {
  const out: Record<string, Quote> = {};
  const best: Record<string, number> = {};
  for (const p of Array.isArray(json) ? json : []) {
    const mint = p?.baseToken?.address;
    if (!wanted.includes(mint)) continue;
    const liquidity = num(p.liquidity?.usd);
    const q = (out[mint] ??= { mint, symbol: short(p.baseToken.symbol, 16), name: short(p.baseToken.name) });
    if (liquidity !== undefined) q.liquidity = (q.liquidity ?? 0) + liquidity;
    const created = num(p.pairCreatedAt);
    if (created !== undefined) q.created = Math.min(q.created ?? Infinity, created / 1000);
    if ((liquidity ?? 0) >= (best[mint] ?? -1)) {
      best[mint] = liquidity ?? 0;
      Object.assign(q, {
        price: num(p.priceUsd), volume24h: num(p.volume?.h24), change24h: num(p.priceChange?.h24),
        buys24h: num(p.txns?.h24?.buys), sells24h: num(p.txns?.h24?.sells), pool: String(p.pairAddress ?? ''),
        url: /^https:\/\/dexscreener\.com\//.test(p.url) ? String(p.url) : undefined,
      });
    }
  }
  return out;
}
export async function quotes(mints: string[], keep = 20_000): Promise<Record<string, Quote>> {
  const out: Record<string, Quote> = {};
  const ask = async (some: string[]) => { Object.assign(out, parseQuotes(await getJson(DEX + some.join(','), keep), some)); };
  // SOL alone fills a whole answer, so it is asked for by itself
  if (mints.includes(SOL_MINT)) await ask([SOL_MINT]);
  const rest = mints.filter((m) => m !== SOL_MINT);
  for (let i = 0; i < rest.length; i += 30) await ask(rest.slice(i, i + 30));
  // one answer holds a limited number of markets: ask again, one by one, for tokens that were crowded out
  if (rest.length > 1) for (const m of rest.filter((x) => !out[x]).slice(0, 20)) await ask([m]).catch(() => {});
  return out;
}

/* ---------- Risk report ---------- */

export interface Report {
  /** null: nobody can do this any more. A string: this address still can. undefined: not known. */
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  topHolder?: number;
  top10?: number;
  holders?: number;
  rugged?: boolean;
  transferFee?: number;
  score?: number;
  creatorPct?: number;
  insiders?: number;
  /** The address that made the token. */
  creator?: string;
  risks: { name: string; level: string; text: string }[];
}

export function parseReport(json: any): Report {
  // the report gives this twice; if the two disagree, it counts as not known
  const authority = (key: 'mintAuthority' | 'freezeAuthority') => {
    const inner = json?.token?.[key], outer = json?.[key];
    if (inner !== undefined && outer !== undefined && inner !== outer) return undefined;
    const v = inner !== undefined ? inner : outer;
    return v === null ? null : typeof v === 'string' ? v : undefined;
  };
  // pools and exchanges hold tokens too; they are not "a big holder"
  const markets = new Set<string>();
  for (const [address, k] of Object.entries<any>(json?.knownAccounts ?? {})) if (k?.type === 'AMM') markets.add(address);
  for (const m of json?.markets ?? []) for (const a of [m?.pubkey, m?.liquidityA, m?.liquidityB]) if (a) markets.add(a);
  const list: any[] | undefined = Array.isArray(json?.topHolders) && json.topHolders.length ? json.topHolders : undefined;
  const people = list?.filter((h) => !markets.has(h.owner) && !markets.has(h.address));
  const figures = people?.map((h) => num(h.pct));
  const pcts = figures?.length && figures.every((v) => v !== undefined) ? (figures as number[]).sort((a, b) => b - a) : undefined;
  const supply = num(json?.token?.supply), made = num(json?.creatorBalance);
  return {
    mintAuthority: authority('mintAuthority'),
    freezeAuthority: authority('freezeAuthority'),
    topHolder: pcts?.[0],
    top10: pcts ? pcts.slice(0, 10).reduce((a, b) => a + b, 0) : undefined,
    holders: num(json?.totalHolders),
    rugged: typeof json?.rugged === 'boolean' ? json.rugged : undefined,
    transferFee: num(json?.transferFee?.pct),
    score: num(json?.score_normalised),
    creatorPct: supply && made !== undefined ? (made / supply) * 100 : undefined,
    insiders: list?.filter((h) => h.insider).length,
    creator: isAddress(String(json?.creator ?? '')) ? String(json.creator) : undefined,
    risks: (Array.isArray(json?.risks) ? [...json.risks] : []).sort((a: any, b: any) => Number(b?.level === 'danger') - Number(a?.level === 'danger')).filter((r: any, i: number) => i < 12 || r?.level === 'danger').map((r: any) => ({ name: short(r?.name, 60), level: short(r?.level, 12), text: short(r?.description, 160) })),
  };
}
export const report = async (mint: string) => parseReport(await getJson(`${RUG}${mint}/report`, 60_000));

/* ---------- What an address holds ---------- */

export interface Holding { mint: string; amount: number; frozen: boolean }
export interface Wallet { sol: number; tokens: Holding[] }

export function parseHoldings(json: any): Wallet {
  const sol = num(json?.uiAmount);
  if (sol === undefined) throw new DataError('Nothing was found for that address.');
  const tokens = Object.entries<any>(json.tokens ?? {}).flatMap(([mint, accounts]) => {
    if (!isAddress(mint) || !Array.isArray(accounts)) return [];
    const amount = accounts.reduce((a: number, x: any) => a + (num(x?.uiAmount) ?? 0), 0);
    return amount > 0 ? [{ mint, amount, frozen: accounts.some((x: any) => x?.isFrozen === true) }] : [];
  });
  return { sol, tokens };
}
export const holdings = async (address: string) => parseHoldings(await getJson(JUP + address));
export const SOL_MINT = 'So11111111111111111111111111111111111111112';

/* ---------- Candles ---------- */

export type Frame = '1m' | '5m' | '15m' | '1h' | '4h';
const FRAMES: Record<Frame, [string, number]> = { '1m': ['minute', 1], '5m': ['minute', 5], '15m': ['minute', 15], '1h': ['hour', 1], '4h': ['hour', 4] };

export function parseCandles(json: any): Candle[] {
  const list: unknown[][] = json?.data?.attributes?.ohlcv_list ?? [];
  const out = new Map<number, Candle>();
  for (const [t, o, h, l, c] of list) {
    const k = { t: Number(t), o: Number(o), h: Number(h), l: Number(l), c: Number(c) };
    if (k.t > 0 && k.o > 0 && k.h > 0 && k.l > 0 && k.c > 0) out.set(k.t, k);
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}
export const tokenCandles = async (pool: string, frame: Frame) =>
  parseCandles(await getJson(`${GECKO}/pools/${encodeURIComponent(pool)}/ohlcv/${FRAMES[frame][0]}?aggregate=${FRAMES[frame][1]}&limit=1000&currency=usd`, 60_000));
