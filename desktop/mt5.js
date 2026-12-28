'use strict';
// The Windows side of docs/MT5-BRIDGE.md. Plain Node (no Electron), so it can be tested on its own.
// Everything that comes from the screen is checked here, and the screen never supplies a path:
// it can only name a terminal id that was listed here, a market name, a robot key and one of three commands.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const KEY = /^\d+_[A-Za-z0-9.#+_-]+_\d+$/; // digits at both ends, so "_" inside a market name is safe
const SYMBOL = /^[A-Za-z0-9.#+_-]{1,20}$/;
const COMMANDS = ['pause', 'resume', 'close'];
const FOLDER = 'QuadBasket';
const BIG = 64 * 1024; // more than any of the robot's files needs in one look

/** MetaTrader's data folder and where the start file goes, or null when this computer cannot have MetaTrader. */
function foldersFor(env, platform) {
  if (env.QB_MT5_ROOT) { // tests: a made-up folder tree
    const root = path.resolve(env.QB_MT5_ROOT);
    return { root, configDir: path.join(root, 'ProgramData', FOLDER) };
  }
  if (platform !== 'win32' || !env.APPDATA) return null;
  return { root: path.join(env.APPDATA, 'MetaQuotes', 'Terminal'), configDir: path.join(env.PROGRAMDATA || 'C:\\ProgramData', FOLDER) };
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

/** MetaTrader in the folder origin.txt names, or null. */
function findProgram(where) {
  if (!path.isAbsolute(where)) return null;
  const file = path.join(where, 'terminal64.exe');
  return isFile(file) ? file : null;
}

/** Is this very MetaTrader open? Rejects when Windows cannot be asked. */
function isOpenOnWindows(program, env = process.env, run = execFile) {
  const system = path.join(env.SystemRoot || 'C:\\Windows', 'System32');
  const ask = (exe, args) => new Promise((ok, no) => run(exe, args, { windowsHide: true, timeout: 15_000 }, (error, out) => (error ? no(error) : ok(String(out)))));
  const same = (p) => path.win32.normalize(p).toLowerCase();
  const script = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; "
    + "Get-CimInstance Win32_Process -Filter 'Name=''terminal64.exe''' | ForEach-Object { if ($_.ExecutablePath) { $_.ExecutablePath } else { '?' } }";
  return ask(path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script])
    // '?' is a MetaTrader whose folder Windows will not tell: it could be this one.
    .then((out) => out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).some((p) => p === '?' || same(p) === same(program)))
    // No PowerShell: any open MetaTrader counts.
    .catch(() => ask(path.join(system, 'tasklist.exe'), ['/FI', 'IMAGENAME eq terminal64.exe', '/NH']).then((out) => /terminal64\.exe/i.test(out)));
}

function launchDetached(program, args) {
  return new Promise((done) => {
    try {
      const child = spawn(program, args, { cwd: path.dirname(program), detached: true, stdio: 'ignore' });
      child.once('error', () => done(false));
      child.once('spawn', () => { child.unref(); done(true); });
    } catch {
      done(false);
    }
  });
}

/** The end of a text file, at most `limit` bytes. MetaTrader writes UTF-8 or ANSI, and UTF-16LE when not told otherwise. */
function readTail(file, limit = BIG) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const mark = Buffer.alloc(2);
    fs.readSync(fd, mark, 0, 2, 0);
    const wide = mark[0] === 0xff && mark[1] === 0xfe;
    let from = Math.max(0, size - limit);
    if (wide && from % 2) from += 1;
    const buffer = Buffer.alloc(size - from);
    const read = fs.readSync(fd, buffer, 0, buffer.length, from);
    return { text: buffer.toString(wide ? 'utf16le' : 'utf8', 0, read).replace(/^\uFEFF/, ''), cut: from > 0 };
  } finally {
    fs.closeSync(fd);
  }
}

/** origin.txt says where that MetaTrader is installed. UTF-16LE, usually with a byte order mark. */
function origin(dir) {
  try {
    const bytes = fs.readFileSync(path.join(dir, 'origin.txt')).subarray(0, 4096);
    const wide = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes.length > 1 && bytes[1] === 0);
    return bytes.toString(wide ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').split(/[\r\n\0]/)[0].trim().slice(0, 400);
  } catch {
    return '';
  }
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** A status file's content with every field made safe, or null if it is not one. */
function cleanStatus(x, key) {
  if (!x || typeof x !== 'object' || x.v !== 1) return null;
  if (!Number.isSafeInteger(x.at) || !Number.isSafeInteger(x.login) || !Number.isSafeInteger(x.magic) || typeof x.symbol !== 'string') return null;
  if (`${x.login}_${x.symbol}_${x.magic}` !== key) return null;
  return {
    v: 1, at: x.at, login: x.login, server: text(x.server, 100), company: text(x.company, 100), currency: text(x.currency, 8),
    demo: x.demo === true, // anything unclear is shown as real money
    realUnlocked: x.realUnlocked === true, symbol: text(x.symbol, 32), magic: x.magic,
    balance: num(x.balance), equity: num(x.equity), status: text(x.status, 200), ready: x.ready !== false,
    paused: x.paused === true, locked: x.locked === true, algo: x.algo === true, open: x.open === true,
    dir: Math.sign(num(x.dir)), legs: num(x.legs), net: num(x.net), target: num(x.target), maxLoss: num(x.maxLoss), since: num(x.since),
    today: num(x.today), total: num(x.total), rounds: num(x.rounds), wins: num(x.wins), bid: num(x.bid),
  };
}

const WHOLE = /^\d{1,15}$/;
const AMOUNT = /^-?\d{1,12}(\.\d+)?$/;

/** `<closed>;<symbol>;<magic>;<1|-1>;<result>;<reason>`, or null. */
function roundLine(line, login) {
  const f = line.split(';');
  if (f.length !== 6 || !WHOLE.test(f[0]) || !f[1] || f[1].length > 32 || !WHOLE.test(f[2]) || (f[3] !== '1' && f[3] !== '-1') || !AMOUNT.test(f[4])) return null;
  return { t: Number(f[0]), symbol: f[1], magic: Number(f[2]), dir: Number(f[3]), result: Number(f[4]), reason: f[5].slice(0, 80), login };
}

/**
 * @param {object} options
 * @param {string} options.root       MetaQuotes\Terminal
 * @param {string} options.source     folder holding the bundled QuadBasket.mq5 (and .ex5)
 * @param {string} options.configDir  folder for the start file, without spaces in its path
 * The other options are replaced by tests.
 */
function createMt5({
  root, source, configDir, now = () => Date.now(), find = findProgram, launch = launchDetached,
  // Only a test ever gets here without being on Windows.
  isOpen = process.platform === 'win32' ? isOpenOnWindows : async () => false,
}) {
  const common = path.join(root, 'Common', 'Files', FOLDER);
  const listed = new Map(); // id -> terminal folder, from the last listing
  const bots = new Map(); // key -> last status that could be read
  const logs = new Map(); // login -> last rounds that could be read
  let starting = false;

  function terminals() {
    listed.clear();
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
    const list = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === 'Common') continue;
      const dir = path.join(root, entry.name);
      if (!isDir(path.join(dir, 'MQL5', 'Experts'))) continue;
      const where = origin(dir);
      const robot = path.join(dir, 'MQL5', 'Experts', FOLDER);
      listed.set(entry.name, dir);
      list.push({
        id: entry.name,
        name: where.split(/[\\/]/).filter(Boolean).pop() || 'MetaTrader 5',
        path: where,
        installed: isFile(path.join(robot, 'QuadBasket.mq5')) || isFile(path.join(robot, 'QuadBasket.ex5')),
      });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  /** The Experts folder of a listed terminal, or null. */
  function experts(id) {
    const dir = typeof id === 'string' ? listed.get(id) : undefined;
    const folder = dir && path.join(dir, 'MQL5', 'Experts');
    return folder && isDir(folder) ? folder : null;
  }

  function install(id) {
    const answer = (ok, compiled, message) => ({ id: text(id, 100), ok, compiled, message });
    const folder = experts(id);
    if (!folder) return answer(false, false, 'That MetaTrader was not found. Wait a moment and try again.');
    let mq5;
    let ex5 = null;
    try { mq5 = fs.readFileSync(path.join(source, 'QuadBasket.mq5')); } catch { return answer(false, false, 'The robot file is missing from this app. Install the app again.'); }
    try { ex5 = fs.readFileSync(path.join(source, 'QuadBasket.ex5')); } catch { /* this build ships only the source */ }
    try {
      const target = path.join(folder, FOLDER);
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(path.join(target, 'QuadBasket.mq5'), mq5);
      if (ex5) fs.writeFileSync(path.join(target, 'QuadBasket.ex5'), ex5);
    } catch {
      return answer(false, false, 'Could not copy the robot. Close MetaTrader, then try again.');
    }
    return ex5
      ? answer(true, true, 'Robot added. In MetaTrader, right-click Expert Advisors in the Navigator and choose Refresh.')
      : answer(true, false, 'Robot added. One more thing: in MetaTrader press F4, open QuadBasket.mq5 and press F7.');
  }

  /** "Start bot": add the robot, then open that MetaTrader with the robot already on a chart. */
  async function start(id, symbol) {
    const answer = (ok, message) => ({ id: text(id, 100), ok, message });
    const folder = experts(id);
    // The id becomes part of a file name. MetaTrader's own are 32 letters and digits.
    if (!folder || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return answer(false, 'That MetaTrader was not found. Wait a moment and try again.');
    if (typeof symbol !== 'string' || !SYMBOL.test(symbol)) return answer(false, 'That market name does not look right. Type it exactly as your broker shows it, for example GBPUSD.');
    if (starting) return answer(false, 'MetaTrader 5 is already being started.');
    starting = true;
    try {
      const program = find(origin(listed.get(id)));
      if (!program) return answer(false, 'Could not find the MetaTrader 5 program for this entry. Use "Start it by hand instead" below.');
      const added = install(id);
      if (!added.ok) return answer(false, added.message);
      if (!isFile(path.join(folder, FOLDER, 'QuadBasket.ex5'))) {
        return answer(false, 'The robot needs one step by hand first. Open MetaTrader, press F4, open Experts, QuadBasket, QuadBasket.mq5 and press F7. Close MetaTrader, then press Start bot again.');
      }
      let open;
      try { open = await isOpen(program); } catch { return answer(false, 'Could not check whether MetaTrader 5 is open. Use "Start it by hand instead" below.'); }
      if (open) return answer(false, 'Close MetaTrader 5, then press Start bot again.');
      // No password is written: MetaTrader signs in to the account it already remembers.
      const file = path.join(configDir, `start-${id}.ini`);
      const lines = ['[Experts]', 'AllowLiveTrading=1', 'AllowDllImport=0', 'Enabled=1', '[StartUp]', 'Expert=QuadBasket\\QuadBasket', `Symbol=${symbol}`, 'Period=M5', ''];
      try {
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(file, lines.join('\r\n'));
      } catch {
        return answer(false, 'Could not write the start file. Use "Start it by hand instead" below.');
      }
      if (!(await launch(program, [`/config:${file}`]))) return answer(false, 'Windows did not let the app open MetaTrader 5. Use "Start it by hand instead" below.');
      return answer(true, 'MetaTrader 5 is opening with the robot. If it asks you to open an account, sign in with your demo account. It can take a minute to appear here.');
    } finally {
      starting = false;
    }
  }

  /** True when the order was written. The robot ignores it if it is older than 30 seconds. */
  function command(key, what) {
    if (typeof key !== 'string' || key.length > 100 || !KEY.test(key) || !COMMANDS.includes(what) || !isDir(common)) return false;
    const file = path.join(common, `cmd_${key}.txt`);
    const line = `${Math.floor(now() / 1000)} ${what}`;
    try {
      // Written aside and moved into place, so the robot never reads half a line.
      fs.writeFileSync(file + '.tmp', line);
      try {
        fs.renameSync(file + '.tmp', file);
      } catch {
        fs.writeFileSync(file, line);
        fs.rmSync(file + '.tmp', { force: true });
      }
      return true;
    } catch {
      return false;
    }
  }

  function status() {
    let names = [];
    try { names = fs.readdirSync(common); } catch { /* no robot has run yet */ }
    const keys = new Set();
    const logins = new Set();
    for (const name of names.slice(0, 500)) {
      const bot = /^status_(\d+_.+_\d+)\.json$/.exec(name);
      const log = /^rounds_(\d{1,15})\.csv$/.exec(name);
      if (bot) {
        const key = bot[1];
        keys.add(key);
        try {
          const read = readTail(path.join(common, name));
          const clean = read.cut ? null : cleanStatus(JSON.parse(read.text), key);
          if (clean) bots.set(key, clean);
        } catch { /* half written or busy: keep what was read last */ }
      } else if (log) {
        const login = Number(log[1]);
        logins.add(login);
        try {
          const read = readTail(path.join(common, name));
          const lines = read.text.split('\n');
          lines.pop(); // empty, or a line that is still being written
          if (read.cut) lines.shift();
          logs.set(login, lines.slice(-50).map((l) => roundLine(l.replace(/\r$/, ''), login)).filter(Boolean));
        } catch { /* busy: keep what was read last */ }
      }
    }
    for (const key of bots.keys()) if (!keys.has(key)) bots.delete(key);
    for (const login of logs.keys()) if (!logins.has(login)) logs.delete(login);
    return {
      bots: [...bots.values()].sort((a, b) => a.login - b.login || a.symbol.localeCompare(b.symbol) || a.magic - b.magic),
      // reversed first, so two rounds closed in the same second still come newest first
      rounds: [...logs.values()].flatMap((l) => [...l].reverse()).sort((a, b) => b.t - a.t).slice(0, 50),
    };
  }

  return { terminals, experts, install, start, command, status };
}

module.exports = { createMt5, foldersFor, findProgram, isOpenOnWindows };
