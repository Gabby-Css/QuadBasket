/** Real accounts through MetaTrader 5 (Windows app only). The robot inside MetaTrader does all trading. See docs/MT5-BRIDGE.md */
import { useEffect, useState } from 'preact/hooks';
import { mt5Post, shell } from './shell';
import { store } from './store';

export interface Terminal { id: string; name: string; path: string; installed: boolean }
export interface Robot {
  at: number; login: number; server: string; company: string; currency: string; demo: boolean; realUnlocked: boolean;
  symbol: string; magic: number; balance: number; equity: number; status: string; ready: boolean; paused: boolean; locked: boolean;
  algo: boolean; open: boolean; dir: number; legs: number; net: number; target: number; maxLoss: number; since: number;
  today: number; total: number; rounds: number; wins: number;
}
export interface Round { t: number; symbol: string; magic: number; dir: number; result: number; reason: string; login: number }
export type Command = 'pause' | 'resume' | 'close';
/** `had` = robots that were already running when Start was pressed */
export interface Attempt { symbol: string; at: number; busy: boolean; had: string[]; ok?: boolean; message?: string }

export const symbolOk = (s: string) => /^[A-Za-z0-9.#+_-]{1,20}$/.test(s);
export const keyOf = (r: Robot) => `${r.login}_${r.symbol}_${r.magic}`;
/** The app can only send orders for these names. Others have the buttons on the chart. */
export const commandable = (r: Robot) => /^\d+_[A-Za-z0-9.#+_-]+_\d+$/.test(keyOf(r));
/** A status older than 10 seconds means the robot is not running. */
export const running = (r: Robot) => Date.now() / 1000 - r.at <= 10;

export const mt5 = {
  terminals: null as Terminal[] | null,
  robots: [] as Robot[],
  rounds: [] as Round[],
  currency: {} as Record<number, string>,
  /** results of "Add robot to MetaTrader", by terminal id */
  added: {} as Record<string, { ok: boolean; message: string }>,
  /** results of "Start bot", by terminal id */
  attempts: {} as Record<string, Attempt>,
  /** orders sent and not yet seen to work, by robot key */
  pending: {} as Record<string, { command: Command; at: number }>,
};

const subs = new Set<() => void>();
const emit = () => { for (const f of subs) f(); };

function settle() {
  for (const [key, p] of Object.entries(mt5.pending)) {
    const r = mt5.robots.find((x) => keyOf(x) === key);
    const done = r && (p.command === 'pause' ? r.paused : p.command === 'resume' ? !r.paused : !r.open);
    if (done) delete mt5.pending[key];
    else if (Date.now() - p.at > 8000) {
      delete mt5.pending[key];
      store.say('The robot did not answer. Look in MetaTrader', 'loss');
    }
  }
  for (const a of Object.values(mt5.attempts)) {
    if (a.busy && Date.now() - a.at > 45_000) Object.assign(a, { busy: false, ok: false, message: 'No answer. Please try again.' });
    // the robot has said hello: that Start is finished, and stays finished if it stops later
    if (a.ok && mt5.robots.some((r) => running(r) && r.symbol === a.symbol && !a.had.includes(keyOf(r)))) Object.assign(a, { ok: undefined, message: undefined });
  }
}

shell.onMt5 = (e) => {
  if (e.type === 'mt5Terminals' && Array.isArray(e.list)) mt5.terminals = e.list;
  else if (e.type === 'mt5Status' && Array.isArray(e.bots) && Array.isArray(e.rounds)) {
    mt5.robots = e.bots;
    mt5.rounds = e.rounds;
    for (const r of mt5.robots) mt5.currency[r.login] = r.currency;
    settle();
  } else if (e.type === 'mt5Installed') {
    mt5.added[e.id] = { ok: !!e.ok, message: String(e.message) };
    mt5Post('find');
  } else if (e.type === 'mt5Started') {
    const a = mt5.attempts[e.id];
    if (a) Object.assign(a, { busy: false, at: Date.now(), ok: !!e.ok, message: String(e.message) });
  } else if (e.type === 'mt5Sent' && !e.ok) {
    delete mt5.pending[e.key];
    store.say('Could not send that to MetaTrader', 'loss');
  }
  emit();
};

export const addRobot = (id: string) => mt5Post('install', { id });
export const openFolder = (id: string) => mt5Post('folder', { id });
export function startBot(id: string, symbol: string) {
  if (!symbolOk(symbol) || mt5.attempts[id]?.busy) return;
  mt5.attempts[id] = { symbol, at: Date.now(), busy: true, had: mt5.robots.filter(running).map(keyOf) };
  mt5Post('start', { id, symbol });
  emit();
}
export function order(r: Robot, command: Command) {
  const key = keyOf(r);
  if (mt5.pending[key]) return;
  mt5.pending[key] = { command, at: Date.now() };
  mt5Post('command', { key, command });
  emit();
}

/** Redraws when MetaTrader says something new. */
export function useMt5() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return mt5;
}

/** While the screen is open the app reads the robot's files every second. */
export function useWatch() {
  useEffect(() => {
    mt5Post('watch', { on: true });
    mt5Post('find');
    // also notices a new MetaTrader, and a robot that has gone quiet
    const t = setInterval(() => { mt5Post('find'); settle(); emit(); }, 4000);
    return () => { clearInterval(t); mt5Post('watch', { on: false }); };
  }, []);
}
