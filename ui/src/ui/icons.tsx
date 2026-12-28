import type { JSX } from 'preact';
const P: Record<string, JSX.Element> = {
  basket: <><path d="M4 10h16l-1.8 8.2a2 2 0 0 1-2 1.6H7.800a2 2 0 0 1-2-1.600z" /><path d="M7.500 10a4.500 5.500 0 0 1 9 0" /><path d="m9.500 13.500.5 3M14.500 13.500l-.5 3" /></>,
  list: <><path d="M8.500 6.500H20M8.500 12H20M8.500 17.500H20" /><path d="M4 6.500h.010M4 12h.010M4 17.500h.010" /></>,
  replay: <><path d="M3.500 12a8.500 8.500 0 1 0 2.600-6.100L3.500 8.400" /><path d="M3.500 3.800v4.600h4.600" /><path d="M12 7.800V12l3 1.800" /></>,
  book: <><path d="M12 6.200C10.400 5 8 4.500 4 4.500v13.600c4 0 6.400.500 8 1.700 1.600-1.200 4-1.700 8-1.700V4.500c-4 0-6.400.500-8 1.700z" /><path d="M12 6.200v13.600" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  down: <path d="m6 9.500 6 6 6-6" />,
  right: <path d="m9.500 6 6 6-6 6" />,
  back: <path d="m14.500 6-6 6 6 6" />,
  check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
  alert: <><path d="M12 4 2.800 19.500h18.400z" /><path d="M12 10v4.500M12 17.200h.010" /></>,
  save: <><path d="M12 4v11M7.500 11l4.500 4.500L16.500 11" /><path d="M4.500 19.500h15" /></>,
  open: <><path d="M14 4.500h5.500V10M19.500 4.500 11 13" /><path d="M18 14v5.500H4.500V6H10" /></>,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  fall: <path d="M12 5v14M6 13l6 6 6-6" />,
  power: <><path d="M12 3.500v8" /><path d="M6.800 7a7.500 7.500 0 1 0 10.400 0" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3" /></>,
  moon: <path d="M19.500 14A8 8 0 0 1 10 4.500a8 8 0 1 0 9.500 9.500z" />,
};
export type IconName = keyof typeof P;
export const Icon = ({ n, size = 22 }: { n: string; size?: number }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{P[n]}</svg>
);
/** The mark: one woven basket with its fill showing. */
export const Mark = ({ size = 30 }: { size?: number }) => <img src="./icon.svg" width={size} height={size} alt="" class="mark" />;
