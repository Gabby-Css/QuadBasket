'use strict';
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, protocol, safeStorage, session, shell, Tray } = require('electron');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { createMt5, foldersFor } = require('./mt5');
const { createBroker } = require('./broker');

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const HOME = 'app://quadbasket/';
const BG = '#14122B';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.mq5': 'text/plain; charset=utf-8',
};
const web = path.join(__dirname, 'web');

app.setName('QuadBasket');
if (process.env.QB_DATA) app.setPath('userData', process.env.QB_DATA);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

let win = null;
let tray = null;
let ready = false;
let background = false;
let quitting = false;
const notices = new Map();
// Real accounts through MetaTrader 5 (docs/MT5-BRIDGE.md). Windows only; QB_MT5_ROOT points tests at a made-up folder.
const mt5Folders = foldersFor(process.env, process.platform);
const mt5 = mt5Folders ? createMt5({ ...mt5Folders, source: web }) : null;
let watcher = null;
let broker = null;
/** A real Exness account: web requests and the key (docs/BRIDGE.md). */
const account = () => (broker ??= createBroker({ fetch: (url, options) => net.fetch(url, options), safe: safeStorage, file: path.join(app.getPath('userData'), 'broker.bin') }));

/** A file inside the bundled web folder, or null for anything that tries to leave it. */
function bundled(name) {
  const file = path.join(web, path.normalize(String(name)));
  return file.startsWith(web + path.sep) ? file : null;
}

function send(event) {
  if (!ready || !win || win.isDestroyed()) return;
  win.webContents.executeJavaScript(`window.qbEvent && window.qbEvent(${JSON.stringify(event)})`).catch(() => {});
}
const sendState = () => {
  if (!win || win.isDestroyed()) return;
  send({ type: 'state', notify: Notification.isSupported() ? 'granted' : 'denied', active: win.isVisible() && !win.isMinimized() });
};

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

const openOutside = (url) => { if (/^(https|mailto):/i.test(url)) shell.openExternal(url).catch(() => {}); };

async function saveAs(name, contents) {
  const safe = String(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(-100) || 'file.txt';
  const choice = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), safe) });
  if (!choice.canceled && choice.filePath) await fsp.writeFile(choice.filePath, contents);
}

function watchMt5(on) {
  clearInterval(watcher);
  watcher = null;
  if (!on) return;
  const tick = () => {
    try { send({ type: 'mt5Status', ...mt5.status() }); } catch (error) { console.error('mt5:', error.message); }
  };
  watcher = setInterval(tick, 1000);
  tick();
}

const mt5Actions = {
  watch({ on }) { watchMt5(on === true); },
  find() { send({ type: 'mt5Terminals', list: mt5.terminals() }); },
  install({ id }) { send({ type: 'mt5Installed', ...mt5.install(id) }); },
  async start({ id, symbol }) { send({ type: 'mt5Started', ...(await mt5.start(id, symbol)) }); },
  command({ key, command }) { send({ type: 'mt5Sent', key: String(key), ok: mt5.command(key, command) }); },
  async folder({ id }) {
    const dir = mt5.experts(id);
    if (dir) await shell.openPath(dir);
  },
};

const actions = {
  ready() { ready = true; watchMt5(false); sendState(); },
  theme({ bar }) {
    // nativeTheme is left on "system": forcing it would also change what the page sees as the computer's own setting.
    if (/^#[\da-f]{6}$/i.test(bar)) win.setBackgroundColor(bar);
  },
  notify({ id, title, body }) {
    if (!Notification.isSupported()) return;
    const key = String(id);
    notices.get(key)?.close();
    const n = new Notification({ title: String(title), body: String(body) });
    n.on('click', show);
    notices.set(key, n);
    n.show();
  },
  askNotify() { sendState(); },
  background({ on, text }) {
    background = on === true;
    tray?.setToolTip((background && text ? String(text) : 'QuadBasket').slice(0, 127));
  },
  open({ url }) { openOutside(String(url)); },
  async save({ name, text }) { await saveAs(name, String(text)); },
  async copyAsset({ path: from, name }) {
    const file = bundled(from);
    if (file) await saveAs(name, await fsp.readFile(file));
  },
  haptic() {},
  async http(message) { send(await account().http(message)); },
  secret(message) { send(account().secret(message)); },
  async mt5(message) {
    if (mt5 && Object.hasOwn(mt5Actions, message.action)) await mt5Actions[message.action](message);
  },
};

ipcMain.on('qb', async (e, json) => {
  if (!win || e.sender !== win.webContents || !e.senderFrame?.url.startsWith(HOME)) return;
  try {
    const message = JSON.parse(json);
    if (Object.hasOwn(actions, message.type)) await actions[message.type](message);
  } catch (error) {
    console.error('bridge:', error.message);
  }
});

function createWindow() {
  const file = path.join(app.getPath('userData'), 'window.json');
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first start */ }
  const size = (v, min, usual) => (Number.isInteger(v) && v >= min ? v : usual);
  win = new BrowserWindow({
    width: size(saved.width, 380, 1180), height: size(saved.height, 640, 780), minWidth: 380, minHeight: 640,
    show: false, backgroundColor: BG, title: 'QuadBasket', autoHideMenuBar: true,
    icon: WIN || MAC ? undefined : path.join(__dirname, 'tray.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      spellcheck: false, backgroundThrottling: false, additionalArguments: [`--qb-version=${app.getVersion()}`, ...(mt5 ? ['--qb-mt5'] : [])],
    },
  });
  if (!MAC) win.removeMenu();
  if (saved.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    const { width, height } = win.getNormalBounds();
    try { fs.writeFileSync(file, JSON.stringify({ width, height, maximized: win.isMaximized() })); } catch { /* not worth stopping for */ }
    if (background && !quitting) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { watchMt5(false); win = null; });
  for (const event of ['show', 'hide', 'minimize', 'restore', 'focus']) win.on(event, sendState);

  const contents = win.webContents;
  contents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  const stay = (e, url) => { if (!url.startsWith(HOME)) { e.preventDefault(); openOutside(url); } };
  contents.on('will-navigate', stay);
  contents.on('will-redirect', stay);
  contents.on('render-process-gone', () => { ready = false; background = false; watchMt5(false); win?.reload(); });
  void win.loadURL(HOME + 'index.html');
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('QuadBasket');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open', click: show }, { label: 'Quit', click: () => app.quit() }]));
  tray.on('click', show);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => app.quit());
  app.on('activate', show);
  app.on('web-contents-created', (_e, c) => c.on('will-attach-webview', (e) => e.preventDefault()));

  app.whenReady().then(() => {
    if (WIN) app.setAppUserModelId('com.gabbycss.quadbasket');
    const own = (permission) => permission === 'clipboard-sanitized-write';
    session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(own(permission)));
    session.defaultSession.setPermissionCheckHandler((_w, permission) => own(permission));
    session.defaultSession.on('will-download', (e) => e.preventDefault());
    protocol.handle('app', async (request) => {
      const url = new URL(request.url);
      const name = decodeURIComponent(url.pathname);
      const file = url.host === 'quadbasket' ? bundled(name === '/' ? 'index.html' : name) : null;
      try {
        if (!file) throw new Error('outside');
        return new Response(await fsp.readFile(file), {
          headers: { 'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' },
        });
      } catch {
        return new Response('', { status: 404 });
      }
    });
    createTray();
    createWindow();
  });
}
