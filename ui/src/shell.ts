/** The small bridge to Android, iPhone and Windows. In a plain browser it falls back to web features. See docs/BRIDGE.md */
export type Platform = 'android' | 'ios' | 'windows' | 'mac' | 'linux' | 'web';
declare global {
  interface Window {
    QB_SHELL?: { platform: Platform; version: string; mt5?: boolean };
    QBNative?: { post(json: string): void };
    qbEvent?: (e: any) => void;
    qbBack?: () => boolean;
  }
}
export const VERSION: string = __APP_VERSION__;
export const platform: Platform = window.QB_SHELL?.platform ?? 'web';
export const native = !!window.QBNative;
export const desktop = platform === 'windows' || platform === 'mac' || platform === 'linux';
export const canStayAwake = native && platform !== 'ios';
/** Real accounts through MetaTrader 5: only the Windows app can. */
export const hasMt5 = window.QB_SHELL?.mt5 === true;

const post = (m: object) => { try { window.QBNative?.post(JSON.stringify(m)); } catch { /* the shell went away */ } };

export type NotifyState = 'granted' | 'denied' | 'ask';
export const shell = {
  notify: (native ? 'ask' : 'Notification' in window ? (Notification.permission === 'default' ? 'ask' : Notification.permission) : 'denied') as NotifyState,
  onState: (_: { notify: NotifyState; active?: boolean }) => {},
  onMt5: (_: any) => {},
};

/** Questions to the shell that get an answer back with the same number. */
let seq = Date.now() % 1_000_000_000;
const waiting = new Map<number, (e: any) => void>();
function request(message: object, ms: number): Promise<any> {
  return new Promise((resolve, reject) => {
    if (!native) { reject(new Error('This needs the installed app')); return; }
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('no answer in time')); }, ms);
    waiting.set(id, (e) => { clearTimeout(timer); waiting.delete(id); resolve(e); });
    post({ ...message, id });
  });
}
/** A web request made by the shell: Exness, and read-only public token data (see the shells' allow lists). */
export async function http(method: string, url: string, headers: Record<string, string>, body?: string): Promise<{ status: number; body: string }> {
  const e = await request({ type: 'http', method, url, headers, ...(body != null && { body }) }, 30_000);
  if (e.error || !e.status) throw new Error(String(e.error || 'no answer'));
  return { status: Number(e.status), body: String(e.body ?? '') };
}
/** One secret (the broker key) in the device's protected storage. */
export const secret = {
  set: (value: string) => request({ type: 'secret', op: 'set', value }, 15_000).then((e) => e.ok === true, () => false),
  /** The secret, null when none is stored, undefined when it could not be read just now. */
  get: () => request({ type: 'secret', op: 'get' }, 15_000).then((e): string | null | undefined => (e.ok !== true ? undefined : typeof e.value === 'string' ? e.value : null), () => undefined),
  clear: () => request({ type: 'secret', op: 'clear' }, 15_000).then((e) => e.ok === true, () => false),
};

window.qbEvent = (e) => {
  if (e?.type === 'http' || e?.type === 'secret') {
    waiting.get(e.id)?.(e);
  } else if (e?.type === 'state') {
    if (e.notify) shell.notify = e.notify;
    shell.onState({ notify: shell.notify, active: e.active });
  } else if (typeof e?.type === 'string' && e.type.startsWith('mt5')) {
    shell.onMt5(e);
  } else if (e?.type === 'insets') {
    for (const k of ['top', 'bottom', 'left', 'right']) document.documentElement.style.setProperty('--in-' + k, (Number(e[k]) || 0) + 'px');
  }
};
if (!native) document.addEventListener('visibilitychange', () => shell.onState({ notify: shell.notify, active: !document.hidden }));

export const ready = () => post({ type: 'ready' });
export const theme = (dark: boolean, bar: string) => post({ type: 'theme', dark, bar });
export const background = (on: boolean, text: string, awake: boolean, wakeAt: number) => post({ type: 'background', on, text, awake, wakeAt });
export const haptic = (kind: 'tap' | 'win' | 'loss') => post({ type: 'haptic', kind });
/** See docs/MT5-BRIDGE.md */
export const mt5Post = (action: 'watch' | 'find' | 'install' | 'command' | 'folder' | 'start', fields: object = {}) => post({ type: 'mt5', action, ...fields });

export function askNotify() {
  if (native) return post({ type: 'askNotify' });
  if ('Notification' in window) void Notification.requestPermission().then((p) => { shell.notify = p === 'default' ? 'ask' : p; shell.onState({ notify: shell.notify }); });
}
export function notify(id: string, title: string, body: string) {
  if (native) return post({ type: 'notify', id, title, body });
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) { try { new Notification(title, { body, tag: id }); } catch { /* not allowed on this browser */ } }
}
export function open(url: string) {
  if (native) return post({ type: 'open', url });
  window.open(url, '_blank', 'noopener,noreferrer');
}
const download = (href: string, name: string) => { const a = document.createElement('a'); a.href = href; a.download = name; document.body.append(a); a.click(); a.remove(); };
export function saveText(name: string, mime: string, text: string) {
  if (native) return post({ type: 'save', name, mime, text });
  const u = URL.createObjectURL(new Blob([text], { type: mime }));
  download(u, name);
  setTimeout(() => URL.revokeObjectURL(u), 5000);
}
export function saveAsset(path: string, name: string, mime: string) {
  if (native) return post({ type: 'copyAsset', path, name, mime });
  download(path, name);
}
