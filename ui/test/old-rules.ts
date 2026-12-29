/** The rules before 1.3 and 1.4. Tests and MT5 reference results recorded under them say so. */
export const OLD = { maxLoss: 12, maxMinutes: 480, riskPct: 2, dayLossPct: 2, target: 1, lockAt: 0, stopAfterWins: 0 } as const;
/** Before 1.3 the Smart mode opened rounds in the New York evening only. */
export const OLD_SMART = { ...OLD, hours: 'evening' } as const;
