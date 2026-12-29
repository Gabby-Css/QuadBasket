/** New York wall clock from a UTC timestamp in seconds. Pure arithmetic, because it runs for every price. */

const DAY = 86_400;
const dowOf = (day: number) => (((day + 4) % 7) + 7) % 7; // 0 = Sunday
const firstOfMonth = (y: number, m: number) => Date.UTC(y, m - 1, 1) / 1000 / DAY;

const cache = new Map<number, [number, number]>();
/** US daylight saving: second Sunday of March 07:00 UTC to first Sunday of November 06:00 UTC (rule since 2007). */
function summer(year: number): [number, number] {
  let r = cache.get(year);
  if (!r) {
    if (year >= 2007) {
      const mar = firstOfMonth(year, 3);
      const nov = firstOfMonth(year, 11);
      r = [(mar + ((7 - dowOf(mar)) % 7) + 7) * DAY + 7 * 3600, (nov + ((7 - dowOf(nov)) % 7)) * DAY + 6 * 3600];
    } else {
      const apr = firstOfMonth(year, 4);
      const nov = firstOfMonth(year, 11);
      const lastOct = nov - 1 - dowOf(nov - 1);
      r = [(apr + ((7 - dowOf(apr)) % 7)) * DAY + 7 * 3600, lastOct * DAY + 6 * 3600];
    }
    cache.set(year, r);
  }
  return r;
}

/** Hours New York is behind UTC. */
export function nyOffset(t: number): 4 | 5 {
  const [a, b] = summer(new Date(t * 1000).getUTCFullYear());
  return t >= a && t < b ? 4 : 5;
}

export interface NY { minute: number; dow: number; brokerDay: number }

export function newYork(t: number): NY {
  const local = t - nyOffset(t) * 3600;
  const day = Math.floor(local / DAY);
  return {
    minute: Math.floor((local - day * DAY) / 60),
    dow: dowOf(day),
    // The trading day changes at 17:00 New York time
    brokerDay: Math.floor((local + 7 * 3600) / DAY),
  };
}

/** UTC time of a New York clock time on the New York date that contains t, moved by whole days. */
export function nyAt(t: number, minute: number, addDays = 0): number {
  const local = t - nyOffset(t) * 3600;
  const day = Math.floor(local / DAY) + addDays;
  const guess = day * DAY + minute * 60 + nyOffset(t) * 3600;
  return day * DAY + minute * 60 + nyOffset(guess) * 3600;
}

/** Friday in GMT minutes: no new round from 20:00, everything closed at 20:45. */
export const FRIDAY_LAST = 1200;
export const FRIDAY_OUT = 1245;
export const gmt = (t: number) => Math.floor((((t % DAY) + DAY) % DAY) / 60);

/** When rounds may open: any time, the tested New York evening, or the user's own hours on this device's clock. */
export interface Hours { hours: 'any' | 'evening' | 'own'; from: number; to: number }

export function inHours(h: Hours, t: number): boolean {
  if (h.hours === 'evening') { const { minute } = newYork(t); return minute >= 840 && minute < 1015; }
  if (h.hours !== 'own' || h.from === h.to) return true;
  const now = new Date(t * 1000).getHours();
  return h.from < h.to ? now >= h.from && now < h.to : now >= h.from || now < h.to; // over midnight
}

/** Why the market itself is no place to open a round, whatever hours were chosen. */
export function marketRest(t: number, earlyFriday: boolean): 'weekend' | 'daychange' | '' {
  const ny = newYork(t);
  if (ny.dow === 6 || ny.dow === 0 || (ny.dow === 5 && (ny.minute >= 960 || (earlyFriday && gmt(t) >= FRIDAY_LAST)))) return 'weekend';
  // Spreads are several times wider around 17:00 New York
  return ny.minute >= 1015 && ny.minute < 1140 ? 'daychange' : '';
}

/** The next time rounds may open (now, if they may), and when that stops. */
export function nextWindow(t: number, h: Hours): { from: number; to: number; open: boolean } {
  const STEP = 300; // every boundary falls on a 5 minute mark
  const may = (x: number) => !marketRest(x, true) && inHours(h, x);
  const WEEK = (8 * 86_400) / STEP;
  let from = t;
  let i = 0;
  while (!may(from) && i++ < WEEK) from = (Math.floor(from / STEP) + 1) * STEP;
  if (!may(from)) return { from: t, to: t, open: false };
  let to = (Math.floor(from / STEP) + 1) * STEP;
  while (may(to) && i++ < 2 * WEEK) to += STEP;
  return { from, to, open: from === t };
}
