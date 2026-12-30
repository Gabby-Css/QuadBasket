import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataError, forget, getJson, isAddress, parseCandles, parseHoldings, parsePools, parseQuotes, parseReport, quotes } from '../src/tools/data';
import { aiPrompt, breakEven, freshPaper, judge, paperBuy, paperSell, paperStats, positionSize, warnings } from '../src/tools/logic';
import { KEY, cell, entry, keep, load, toCsv } from '../src/tools/save';
import { enter, exit, score, slice, start, step, SHOWN } from '../src/tools/train';

vi.mock('../src/shell', () => ({ native: false, http: async () => ({ status: 0, body: '' }) }));

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const OTHER = 'So11111111111111111111111111111111111111112';

describe('reading outside data', () => {
  it('accepts Solana addresses only', () => {
    expect(isAddress(MINT)).toBe(true);
    for (const bad of ['', 'abc', '0x' + 'a'.repeat(40), MINT + '/../x', 'O'.repeat(44)]) expect(isAddress(bad)).toBe(false);
  });
  it('lists each token once and skips rows without a real address', () => {
    const row = (id: string) => ({ attributes: { name: 'X / SOL', address: 'p', base_token_price_usd: '0.5', price_change_percentage: { h24: '-3' }, reserve_in_usd: '1000', volume_usd: { h24: null } }, relationships: { base_token: { data: { id } } } });
    const got = parsePools({ data: [row('solana_' + MINT), row('solana_' + MINT), row('solana_bad'), {}] });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ mint: MINT, price: 0.5, change24h: -3, liquidity: 1000, volume24h: undefined });
    expect(parsePools(null)).toEqual([]);
  });
  it('takes the deepest pool for the price and adds up liquidity', () => {
    const pair = (usd: number, p: string) => ({ baseToken: { address: MINT, symbol: 'B', name: 'Bee' }, priceUsd: p, liquidity: { usd }, url: 'javascript:alert(1)' });
    const q = parseQuotes([pair(100, '1'), pair(900, '2'), { baseToken: { address: OTHER } }], [MINT]);
    expect(q[MINT]).toMatchObject({ price: 2, liquidity: 1000, url: undefined });
    expect(q[OTHER]).toBeUndefined();
  });
  it('tells "no authority" apart from "not known", and ignores pool accounts as holders', () => {
    const r = parseReport({ token: { mintAuthority: null, freezeAuthority: 'abc', supply: 1000 }, creatorBalance: 50, markets: [{ liquidityA: 'vault' }], topHolders: [{ address: 'vault', pct: 80 }, { address: 'a', owner: 'o', pct: 6 }, { address: 'b', pct: 4 }] });
    expect(r).toMatchObject({ mintAuthority: null, freezeAuthority: 'abc', topHolder: 6, top10: 10, creatorPct: 5 });
    const none = parseReport({});
    expect(none.mintAuthority).toBeUndefined();
    expect(none.topHolder).toBeUndefined();
  });
  it('does not call hidden or blank holders safe, and never drops a danger', () => {
    expect(parseReport({ markets: [{ pubkey: 'p' }], topHolders: [{ address: 'p', pct: 90 }] }).topHolder).toBeUndefined();
    expect(parseReport({ topHolders: [{ address: 'a' }, { address: 'b', pct: 3 }] }).top10).toBeUndefined();
    const risks = [...Array.from({ length: 14 }, (_, i) => ({ name: 'w' + i, level: 'warn' })), { name: 'trap', level: 'danger' }];
    expect(parseReport({ risks }).risks[0].name).toBe('trap');
  });
  it('asks again for tokens crowded out of a shared answer', async () => {
    forget();
    const THIRD = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const list = url.split('/').pop()!.split(',');
      asked.push(list.join(','));
      return new Response(JSON.stringify([{ baseToken: { address: list[0] }, priceUsd: '1', liquidity: { usd: 5 } }]));
    });
    expect(Object.keys(await quotes([OTHER, MINT, THIRD])).sort()).toEqual([MINT, THIRD, OTHER].sort());
    expect(asked).toEqual([OTHER, MINT + ',' + THIRD, THIRD]);
    vi.unstubAllGlobals();
  });
  it('counts figures that disagree as not known', () => {
    expect(parseReport({ mintAuthority: 'abc', token: { mintAuthority: null } }).mintAuthority).toBeUndefined();
    expect(parseReport({ mintAuthority: null }).mintAuthority).toBeNull();
  });
  it('reads a wallet and candles', () => {
    expect(parseHoldings({ uiAmount: 1.5, tokens: { [MINT]: [{ uiAmount: 2, isFrozen: false }, { uiAmount: 3, isFrozen: true }], [OTHER]: [{ uiAmount: 0 }] } })).toEqual({ sol: 1.5, tokens: [{ mint: MINT, amount: 5, frozen: true }] });
    expect(() => parseHoldings({ error: 'x' })).toThrow(DataError);
    expect(parseCandles({ data: { attributes: { ohlcv_list: [[200, 2, 3, 1, 2], [100, 1, 2, 1, 1], [300, 0, 1, 1, 1]] } } }).map((c) => c.t)).toEqual([100, 200]);
  });
  it('turns server trouble into plain words', async () => {
    forget();
    for (const [status, body, words] of [[429, '', 'busy'], [404, '', 'Nothing was found'], [500, '', 'error 500'], [200, '<html>', 'unreadable']] as const) {
      vi.stubGlobal('fetch', async () => new Response(body, { status }));
      await expect(getJson('https://api.rugcheck.xyz/' + status)).rejects.toThrow(words);
    }
    vi.stubGlobal('fetch', async () => { throw new TypeError('no network'); });
    await expect(getJson('https://api.rugcheck.xyz/x')).rejects.toThrow('No answer');
    vi.unstubAllGlobals();
  });
});

const good = { mint: MINT, symbol: 'B', name: 'Bee', price: 2, liquidity: 100_000, created: 0 };
const clean = { mintAuthority: null, freezeAuthority: null, topHolder: 5, top10: 30, risks: [] };
describe('judging a token', () => {
  it('never says better than research only', () => expect(judge(good, clean).verdict).toBe('RESEARCH ONLY'));
  it('rejects the traps', () => {
    for (const r of [{ ...clean, mintAuthority: 'x' }, { ...clean, freezeAuthority: 'x' }, { ...clean, topHolder: 45 }, { ...clean, top10: 70 }, { ...clean, rugged: true }, { ...clean, transferFee: 5 }, { ...clean, risks: [{ name: 'Bad', level: 'danger', text: '' }] }])
      expect(judge(good, r).verdict).toBe('REJECT');
    expect(judge({ ...good, liquidity: 500 }, clean).verdict).toBe('REJECT');
  });
  it('calls missing facts incomplete, not safe', () => {
    expect(judge(good, undefined).verdict).toBe('INCOMPLETE');
    expect(judge(undefined, clean).verdict).toBe('INCOMPLETE');
    expect(judge(good, { ...clean, mintAuthority: undefined }).verdict).toBe('INCOMPLETE');
  });
  it('warns about a new market and few sells', () => expect(warnings({ ...good, buys24h: 500, sells24h: 3 }, clean, 100)).toHaveLength(2));
  it('asks an AI without asking for a key', () => expect(aiPrompt({ a: 1 })).toContain('never ask for a wallet, key or seed phrase'));
});

describe('paper trading', () => {
  it('costs money to buy and sell at the same price', () => {
    const bought = paperBuy(freshPaper(), good, 100, 'why', 10);
    if ('error' in bought) throw new Error(bought.error);
    expect(bought.price).toBeGreaterThan(2);
    const sold = paperSell(bought.paper, good, MINT, 1, 20);
    if ('error' in sold) throw new Error(sold.error);
    expect(sold.paper.open).toHaveLength(0);
    expect(sold.paper.cash).toBeLessThan(1000);
    expect(sold.paper.cash).toBeGreaterThan(995);
    expect(paperStats(sold.paper)).toMatchObject({ trades: 1, wins: 0 });
  });
  it('sells half and keeps half', () => {
    const b = paperBuy(freshPaper(), good, 100, '', 1) as { paper: ReturnType<typeof freshPaper> };
    const h = paperSell(b.paper, good, MINT, 0.5, 2) as { paper: ReturnType<typeof freshPaper> };
    expect(h.paper.open[0].cost).toBeCloseTo(50);
    expect(h.paper.open[0].units).toBeCloseTo(b.paper.open[0].units / 2);
  });
  it('refuses orders that could not happen', () => {
    for (const [q, amount] of [[good, 0], [good, 2000], [good, NaN], [{ ...good, liquidity: undefined }, 10], [{ ...good, price: undefined }, 10], [{ ...good, liquidity: 1000 }, 200]] as const)
      expect(paperBuy(freshPaper(), q, amount, '', 1)).toHaveProperty('error');
    const b = paperBuy(freshPaper(), good, 100, '', 1) as { paper: ReturnType<typeof freshPaper> };
    expect(paperSell(b.paper, undefined, MINT, 1, 2)).toHaveProperty('error');
  });
});

describe('trade size', () => {
  it('matches the money at risk', () => {
    expect(positionSize('XAUUSD', 1000, 1, 5)!.units).toBe('0.02 lot'); // $5 stop is $500 per lot
    expect(positionSize('EURUSD', 10_000, 1, 20)!.units).toBe('0.50 lot');
    expect(positionSize('USDCAD', 10_000, 1, 20, 1.25)!.units).toBe('0.62 lot');
    expect(positionSize('token', 1000, 1, 25)!.units).toBe('$40.00');
    expect(positionSize('XAUUSD', 100, 1, 5)!.units).toBe('No trade');
    expect(positionSize('EURUSD', 0, 1, 20)).toBeNull();
    expect(positionSize('EURUSD', 1000, 10, 20)!.warn).toContain('2%');
    expect(breakEven(2)).toBeCloseTo(1 / 3);
  });
});

describe('journal', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v) });
  });
  it('keeps records and survives broken storage', () => {
    expect(load().journal).toEqual([]);
    const k = load();
    k.journal = [entry(MINT, good, clean, judge(good, clean), 'n', 100)];
    expect(keep(k)).toBe(true);
    expect(load().journal[0]).toMatchObject({ mint: MINT, verdict: 'RESEARCH ONLY', mint_authority: 'off' });
    localStorage.setItem(KEY, '{nonsense');
    expect(load().paper.cash).toBe(1000);
  });
  it('writes UNKNOWN for missing values and defuses formulas', () => {
    expect(cell(undefined)).toBe('UNKNOWN');
    expect(cell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    const csv = toCsv([entry(MINT, undefined, undefined, judge(undefined, undefined), '', 100)]);
    expect(csv.split('\n')[1]).toContain('UNKNOWN');
  });
});

describe('chart trainer', () => {
  const bars = (n: number) => Array.from({ length: n }, (_, i) => ({ t: i * 900, o: 100, h: 101, l: 99, c: 100 }));
  it('takes a stretch and hides the rest', () => {
    expect(slice(bars(100), 0)).toBeNull();
    expect(slice(bars(1000), 0)!.length).toBe(320);
    expect(slice(bars(1000), 1)![319].t).toBe(999 * 900);
    expect(start(bars(320), 0).at).toBe(SHOWN - 1);
  });
  it('counts the stop first when one candle touches both, and fills gaps at the open', () => {
    const c = bars(320);
    c[SHOWN] = { t: c[SHOWN].t, o: 100, h: 120, l: 80, c: 100 };
    let s = step(enter(start(c, 0), 1));
    expect(s.done[0]).toMatchObject({ how: 'stop', r: -1 });
    c[SHOWN] = { t: c[SHOWN].t, o: 92, h: 93, l: 91, c: 92 };
    s = step(enter(start(c, 0), 1));
    expect(s.done[0].r).toBeCloseTo(-2);
  });
  it('pays the target and charges costs', () => {
    const c = bars(320);
    c[SHOWN] = { t: c[SHOWN].t, o: 100, h: 110, l: 99, c: 109 };
    const s = step(enter(start(c, 0.01), 1));
    expect(s.done[0].how).toBe('target');
    expect(s.done[0].r).toBeCloseTo(2 - 1 / 4);
    const flat = exit(enter(start(bars(320), 0.001), -1));
    expect(score(flat).total).toBeLessThan(0);
  });
});
