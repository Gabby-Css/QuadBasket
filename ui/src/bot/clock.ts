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

/** The next time the smart hours open, and when they close. Weekends are skipped. */
export function nextWindow(t: number): { from: number; to: number; open: boolean } {
  for (let d = 0; d < 5; d++) {
    const from = nyAt(t, 840, d);
    const dow = newYork(from).dow;
    if (dow === 0 || dow === 6) continue;
    const to = dow === 5 ? Math.min(nyAt(t, 960, d), Math.floor(from / DAY) * DAY + FRIDAY_LAST * 60) : nyAt(t, 1015, d);
    if (t < to) return { from, to, open: t >= from };
  }
  return { from: t, to: t, open: false };
}
