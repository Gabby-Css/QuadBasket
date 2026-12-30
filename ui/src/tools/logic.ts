/** The rules behind the tools: judging a token, paper trading, position size. Pure functions, no screen, no network. */
import type { Quote, Report } from './data';

/* ---------- Judging a token ---------- */

export type Verdict = 'REJECT' | 'INCOMPLETE' | 'RESEARCH ONLY';
export interface Judgement { verdict: Verdict; bad: string[]; missing: string[]; fine: string[] }
export const LIMITS = { liquidity: 10_000, topHolder: 20, top10: 50, age: 24 * 3600 };

const money = (v: number) => '$' + Math.round(v).toLocaleString('en-US');

/** A high score is never treated as a reason to buy. The best a token can get is "research only". */
export function judge(q: Quote | undefined, r: Report | undefined): Judgement {
  const bad: string[] = [], missing: string[] = [], fine: string[] = [];
  if (r?.rugged) bad.push('RugCheck marks it as already rugged.');
  if (r?.mintAuthority === undefined) missing.push('Whether new tokens can still be printed (mint authority).');
  else if (r.mintAuthority) bad.push('Someone can still print new tokens (mint authority is on).');
  else fine.push('No new tokens can be printed.');
  if (r?.freezeAuthority === undefined) missing.push('Whether your tokens can be frozen (freeze authority).');
  else if (r.freezeAuthority) bad.push('Someone can freeze your tokens so you cannot sell (freeze authority is on).');
  else fine.push('Tokens cannot be frozen.');
  if (q?.liquidity === undefined) missing.push('Liquidity (how much money is in the pools).');
  else if (q.liquidity < LIMITS.liquidity) bad.push(`Very thin market: only ${money(q.liquidity)} of liquidity. Selling may be impossible.`);
  else fine.push(`Liquidity ${money(q.liquidity)}.`);
  if (r?.topHolder === undefined) missing.push('Who holds the most tokens.');
  else if (r.topHolder > LIMITS.topHolder) bad.push(`One holder owns ${r.topHolder.toFixed(1)}% of all tokens.`);
  else if (r.top10! > LIMITS.top10) bad.push(`The 10 biggest holders own ${r.top10!.toFixed(0)}% together.`);
  else fine.push(`Biggest holder ${r.topHolder.toFixed(1)}%, biggest ten ${r.top10!.toFixed(0)}%.`);
  if (r?.transferFee) bad.push(`It takes a ${r.transferFee}% fee every time the token moves.`);
  for (const k of r?.risks ?? []) if (k.level === 'danger') bad.push(`${k.name}. ${k.text}`.trim());
  if (q?.price === undefined) missing.push('A current price.');
  if (q?.created === undefined) missing.push('How old the market is.');
  return { verdict: bad.length ? 'REJECT' : missing.length ? 'INCOMPLETE' : 'RESEARCH ONLY', bad, missing, fine };
}
/** Things to read carefully that do not decide the verdict. */
export function warnings(q: Quote | undefined, r: Report | undefined, now: number): string[] {
  const out: string[] = [];
  if (q?.created !== undefined && now - q.created < LIMITS.age) out.push('The market is less than one day old.');
  if (q?.buys24h !== undefined && q.sells24h !== undefined && q.buys24h > 50 && q.sells24h < q.buys24h * 0.1) out.push('Many buys but very few sells. Check that selling really works.');
  if (r?.insiders) out.push(`${r.insiders} of the biggest holders are marked as insiders.`);
  for (const k of r?.risks ?? []) if (k.level !== 'danger') out.push(`${k.name}. ${k.text}`.trim());
  return out;
}

/** A question to paste into any AI chat. It holds only public figures. */
export function aiPrompt(record: object) {
  return [
    'You are my read-only token research helper. Use only the data below.',
    'Keep facts separate from guesses. Say what is missing or does not match.',
    'Label it REJECT, INCOMPLETE or RESEARCH ONLY and explain why. A good score is not proof of profit.',
    'Do not invent data, do not promise returns, do not tell me to buy, and never ask for a wallet, key or seed phrase.',
    'End with three things I should test in a practice account first.',
    '',
    JSON.stringify(record, null, 2),
  ].join('\n');
}

/* ---------- Paper trading ---------- */

export interface Position { mint: string; symbol: string; units: number; cost: number; opened: number; note: string }
export interface Fill { id: number; mint: string; symbol: string; opened: number; closed: number; cost: number; got: number; note: string }
export interface Paper { cash: number; start: number; open: Position[]; done: Fill[] }
export const freshPaper = (start = 1000): Paper => ({ cash: start, start, open: [], done: [] });
export const FEE = 0.01;

/**
 * What a simulated order gives. Price impact follows a simple two-sided pool: half the liquidity is money,
 * so an order of size a moves the average price by about a / (liquidity / 2). Plus a 1% fee.
 */
export function impact(amount: number, liquidity: number | undefined) {
  if (liquidity === undefined || liquidity <= 0) return undefined;
  return amount / (liquidity / 2);
}
export const MAX_IMPACT = 0.15;

export function paperBuy(p: Paper, q: Quote, amount: number, note: string, now: number): { paper: Paper; price: number } | { error: string } {
  if (!(amount >= 1)) return { error: 'Enter at least $1.' };
  if (amount > p.cash + 1e-9) return { error: 'Not enough practice money.' };
  const slip = impact(amount, q.liquidity);
  if (q.price === undefined || !(q.price > 0) || slip === undefined) return { error: 'No price or liquidity right now, so the order was not filled.' };
  if (slip > MAX_IMPACT) return { error: `This order would move the price ${Math.round(slip * 100)}%. Not filled. Try a smaller amount.` };
  const price = q.price * (1 + slip);
  const units = (amount * (1 - FEE)) / price;
  const old = p.open.find((x) => x.mint === q.mint);
  const pos: Position = old ? { ...old, units: old.units + units, cost: old.cost + amount } : { mint: q.mint, symbol: q.symbol, units, cost: amount, opened: now, note };
  return { paper: { ...p, cash: p.cash - amount, open: [pos, ...p.open.filter((x) => x.mint !== q.mint)] }, price };
}

export function paperSell(p: Paper, q: Quote | undefined, mint: string, part: number, now: number): { paper: Paper; got: number } | { error: string } {
  const pos = p.open.find((x) => x.mint === mint);
  if (!pos) return { error: 'Nothing to sell.' };
  if (!q || q.price === undefined || q.liquidity === undefined || !(q.liquidity > 0)) return { error: 'No price or liquidity right now, so the order was not filled. Real tokens can get stuck like this too.' };
  const share = Math.max(0, Math.min(1, part));
  const units = pos.units * share;
  const value = units * q.price;
  const got = (value / (1 + impact(value, q.liquidity)!)) * (1 - FEE);
  const cost = pos.cost * share;
  const fill: Fill = { id: now * 1000 + p.done.length, mint, symbol: pos.symbol, opened: pos.opened, closed: now, cost, got, note: pos.note };
  const open = share >= 0.999 ? p.open.filter((x) => x.mint !== mint) : p.open.map((x) => (x.mint === mint ? { ...x, units: x.units - units, cost: x.cost - cost } : x));
  return { paper: { ...p, cash: p.cash + got, open, done: [fill, ...p.done].slice(0, 300) }, got };
}

export function paperStats(p: Paper) {
  const net = p.done.reduce((a, f) => a + f.got - f.cost, 0);
  const wins = p.done.filter((f) => f.got > f.cost).length;
  return { trades: p.done.length, wins, net };
}

/* ---------- Position size ---------- */

export type SizeMarket = 'EURUSD' | 'GBPUSD' | 'AUDUSD' | 'USDCAD' | 'XAUUSD' | 'token';
export interface Size { risk: number; units: string; detail: string; warn?: string }

/**
 * How big a trade may be, so that hitting the stop loses only the chosen share of the account.
 * stop: pips for currencies, dollars of price for gold, percent for a token.
 */
export function positionSize(market: SizeMarket, balance: number, riskPct: number, stop: number, usdcad = 1.36): Size | null {
  if (!(balance > 0) || !(riskPct > 0) || !(stop > 0)) return null;
  const risk = (balance * riskPct) / 100;
  const high = riskPct > 2 ? 'More than 2% on one trade empties an account quickly after a bad run.' : undefined;
  if (market === 'token') {
    const amount = Math.min(balance, risk / (stop / 100));
    return { risk, units: '$' + amount.toFixed(2), detail: `Buy this much. If the price falls ${stop}%, you lose about $${((amount * stop) / 100).toFixed(2)}.`, warn: high ?? 'A memecoin can fall past your stop or become impossible to sell. Only risk what you can lose completely.' };
  }
  // money lost per 1.00 lot when the stop is hit
  const perLot = market === 'XAUUSD' ? stop * 100 : market === 'USDCAD' ? (stop * 10) / usdcad : stop * 10;
  const lots = Math.floor((risk / perLot) * 100 + 1e-9) / 100;
  if (lots < 0.01) return { risk, units: 'No trade', detail: `Even the smallest size (0.01 lot) would lose $${(perLot * 0.01).toFixed(2)}, more than your $${risk.toFixed(2)}.`, warn: 'Use a closer stop, or do not take this trade.' };
  return { risk, units: `${lots.toFixed(2)} lot`, detail: `Losing at the stop costs about $${(perLot * lots).toFixed(2)}, before spread and slippage.`, warn: high };
}
/** The share of trades that must win to break even, when a win is `reward` times a loss. */
export const breakEven = (reward: number) => (reward > 0 ? 1 / (1 + reward) : 1);
