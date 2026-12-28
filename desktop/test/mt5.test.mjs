// The MetaTrader 5 side of the Windows app, against a made-up folder tree. Usage: node --test test/mt5.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { createMt5, foldersFor, findProgram, isOpenOnWindows } = createRequire(import.meta.url)('../mt5.js');

const ID = 'D0E8209F77C8CF37AD8BF550E51FF075';
const NOW = 1_800_000_000;
const utf16 = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };

/** A fake MetaQuotes\Terminal folder, a fake installed MetaTrader and the app's bundled web folder. */
function world({ ex5 = true, program = true, where, ...options } = {}) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'qb mt5 '));
  const root = path.join(top, 'Terminal');
  const source = path.join(top, 'web');
  const installed = path.join(top, 'Program Files', 'MetaTrader 5');
  const configDir = path.join(top, 'ProgramData', 'QuadBasket');
  put(path.join(source, 'QuadBasket.mq5'), 'source');
  if (ex5) put(path.join(source, 'QuadBasket.ex5'), 'compiled');
  fs.mkdirSync(installed, { recursive: true });
  if (program) put(path.join(installed, 'terminal64.exe'), 'MZ');
  fs.mkdirSync(path.join(root, ID, 'MQL5', 'Experts'), { recursive: true });
  put(path.join(root, ID, 'origin.txt'), utf16((where ?? installed) + '\r\n'));
  const launched = [];
  const mt5 = createMt5({
    root, source, configDir, now: () => NOW * 1000, isOpen: async () => false,
    launch: async (p, args) => { launched.push([p, args]); return true; }, ...options,
  });
  const common = path.join(root, 'Common', 'Files', 'QuadBasket');
  const experts = path.join(root, ID, 'MQL5', 'Experts');
  return { top, root, source, installed, configDir, common, experts, launched, mt5 };
}

const status = (over = {}) => ({
  v: 1, at: NOW, login: 123, server: 'Broker-Demo', company: 'Broker Ltd', currency: 'USD', demo: true, realUnlocked: false,
  symbol: 'GBPUSD', magic: 440011, balance: 1000, equity: 1000, status: 'Waiting', ready: true, paused: false, locked: false, algo: true,
  open: false, dir: 0, legs: 0, net: 0, target: 4, maxLoss: 12, since: 0, today: 0, total: 0, rounds: 0, wins: 0, bid: 1.27001, ...over,
});
const writeStatus = (w, over, name) => {
  const s = status(over);
  put(path.join(w.common, name ?? `status_${s.login}_${s.symbol}_${s.magic}.json`), JSON.stringify(s));
};

test('folders: Windows only, unless a test names one', () => {
  assert.equal(foldersFor({ APPDATA: 'C:\\x' }, 'linux'), null);
  assert.equal(foldersFor({}, 'win32'), null);
  assert.equal(foldersFor({ APPDATA: '/a', PROGRAMDATA: '/p' }, 'win32').configDir, path.join('/p', 'QuadBasket'));
  assert.equal(foldersFor({ QB_MT5_ROOT: '/tmp/t' }, 'linux').root, path.resolve('/tmp/t'));
});

test('finds terminals, reading origin.txt as UTF-16LE', () => {
  const w = world({ where: 'C:\\Program Files\\Pepperstone MetaTrader 5' });
  fs.mkdirSync(path.join(w.root, 'Common', 'MQL5', 'Experts'), { recursive: true }); // never a terminal
  fs.mkdirSync(path.join(w.root, 'Community'), { recursive: true });
  put(path.join(w.root, 'a-file'), 'x');
  fs.mkdirSync(path.join(w.root, 'NOORIGIN', 'MQL5', 'Experts'), { recursive: true });
  assert.deepEqual(w.mt5.terminals(), [
    { id: 'NOORIGIN', name: 'MetaTrader 5', path: '', installed: false },
    { id: ID, name: 'Pepperstone MetaTrader 5', path: 'C:\\Program Files\\Pepperstone MetaTrader 5', installed: false },
  ]);
  assert.deepEqual(createMt5({ root: path.join(w.top, 'nothing'), source: w.source, configDir: w.configDir }).terminals(), []);
});

test('install copies the robot only into a terminal that was listed', () => {
  const w = world();
  assert.equal(w.mt5.install(ID).ok, false, 'not listed yet');
  w.mt5.terminals();
  for (const id of ['..', '../..', ID + '/..', w.root, '__proto__', 'constructor', '', undefined, 5, [ID]]) {
    assert.equal(w.mt5.install(id).ok, false, String(id));
    assert.equal(w.mt5.experts(id), null, String(id));
  }
  assert.deepEqual(fs.readdirSync(w.experts), []);
  const done = w.mt5.install(ID);
  assert.deepEqual([done.id, done.ok, done.compiled], [ID, true, true]);
  assert.equal(fs.readFileSync(path.join(w.experts, 'QuadBasket', 'QuadBasket.mq5'), 'utf8'), 'source');
  assert.equal(fs.readFileSync(path.join(w.experts, 'QuadBasket', 'QuadBasket.ex5'), 'utf8'), 'compiled');
  assert.equal(w.mt5.terminals()[0].installed, true);
});

test('install without a compiled robot says what is left to do', () => {
  const w = world({ ex5: false });
  w.mt5.terminals();
  const done = w.mt5.install(ID);
  assert.deepEqual([done.ok, done.compiled], [true, false]);
  assert.match(done.message, /F7/);
});

test('status: cleaned, half-written files keep the previous value, gone files are forgotten', () => {
  const w = world();
  assert.deepEqual(w.mt5.status(), { bots: [], rounds: [] });
  writeStatus(w, { balance: 500, demo: 'yes', at: NOW - 3600, status: 'x'.repeat(999), extra: '<script>' });
  let [bot] = w.mt5.status().bots;
  assert.equal(bot.balance, 500);
  assert.equal(bot.demo, false, 'anything but true is shown as real money');
  assert.equal(bot.at, NOW - 3600, 'a stale file is passed on; the screen says it is not running');
  assert.equal(bot.status.length, 200);
  assert.equal('extra' in bot, false);
  const file = path.join(w.common, 'status_123_GBPUSD_440011.json');
  for (const broken of ['{"v":1,"at":18', '', 'null', '[]', '{"v":2}', JSON.stringify(status({ login: 999 })), 'x'.repeat(70_000)]) {
    fs.writeFileSync(file, broken);
    assert.equal(w.mt5.status().bots[0]?.balance, 500, broken.slice(0, 30));
  }
  writeStatus(w, { balance: 600 });
  assert.equal(w.mt5.status().bots[0].balance, 600);
  fs.rmSync(file);
  assert.deepEqual(w.mt5.status().bots, []);
  // never read before and broken: nothing to show
  fs.writeFileSync(file, '{');
  assert.deepEqual(w.mt5.status().bots, []);
  // a file whose name does not match what it says is not believed
  writeStatus(w, {}, 'status_1_EURUSD_2.json');
  assert.deepEqual(w.mt5.status().bots, []);
});

test('rounds: newest first, bad and unfinished lines left out, at most 50', () => {
  const w = world();
  put(path.join(w.common, 'rounds_123.csv'), [
    `${NOW - 20};GBPUSD;440011;1;4.00;cash out`,
    'nonsense',
    `${NOW - 15};GBPUSD;440011;2;4.00;cash out`,
    `${NOW - 14};GBPUSD;440011;1;;cash out`,
    `${NOW - 10};GBPUSD;440011;-1;-12.30;max loss\r`,
    `${NOW};GBPUSD;440011;1;4.0`,
  ].join('\n'));
  put(path.join(w.common, 'rounds_456.csv'), utf16(`${NOW - 12};EURUSD;7;1;1.50;time limit\n`));
  put(path.join(w.common, 'rounds_abc.csv'), `${NOW};X;1;1;1;x\n`);
  assert.deepEqual(w.mt5.status().rounds, [
    { t: NOW - 10, symbol: 'GBPUSD', magic: 440011, dir: -1, result: -12.3, reason: 'max loss', login: 123 },
    { t: NOW - 12, symbol: 'EURUSD', magic: 7, dir: 1, result: 1.5, reason: 'time limit', login: 456 },
    { t: NOW - 20, symbol: 'GBPUSD', magic: 440011, dir: 1, result: 4, reason: 'cash out', login: 123 },
  ]);
  // a long file: only the end is read
  put(path.join(w.common, 'rounds_123.csv'), Array.from({ length: 5000 }, (_, i) => `${NOW + i};GBPUSD;440011;1;1.00;cash out\n`).join(''));
  const many = w.mt5.status().rounds;
  assert.equal(many.length, 50);
  assert.equal(many[0].t, NOW + 4999);
  assert.equal(many[49].t, NOW + 4950);
});

test('commands: one line, only the three words, only well-formed keys', () => {
  const w = world();
  const key = '123_GBPUSD_440011';
  assert.equal(w.mt5.command(key, 'pause'), false, 'no robot has ever run here');
  writeStatus(w);
  for (const what of ['pause', 'resume', 'close']) {
    assert.equal(w.mt5.command(key, what), true);
    assert.equal(fs.readFileSync(path.join(w.common, `cmd_${key}.txt`), 'utf8'), `${NOW} ${what}`);
  }
  assert.equal(w.mt5.command('1_GBPUSD.a#+-_2', 'close'), true);
  const before = fs.readdirSync(w.common).sort();
  const hostile = [
    '../../evil', '1_../../x_2', '1_..\\x_2', '1_a/b_2', 'a_GBPUSD_1', '1_GBPUSD_', '1__2', '1_GBP USD_2', '1_GBPUSD_2\n', '1_GBPUSD_2/../x',
    `1_${'A'.repeat(200)}_2`, '', undefined, null, 5, [key], { toString: () => key },
  ];
  for (const bad of hostile) assert.equal(w.mt5.command(bad, 'close'), false, String(bad));
  for (const bad of ['open', 'buy', 'unlock', 'PAUSE', 'close\nopen', '', undefined, ['close']]) assert.equal(w.mt5.command(key, bad), false, String(bad));
  assert.deepEqual(fs.readdirSync(w.common).sort(), before);
  assert.equal(before.some((n) => n.endsWith('.tmp')), false);
});

test('start: writes the start file and launches the program origin.txt names', async () => {
  const w = world();
  w.mt5.terminals();
  const done = await w.mt5.start(ID, 'GBPUSDm');
  assert.equal(done.ok, true, done.message);
  const ini = path.join(w.configDir, `start-${ID}.ini`);
  assert.deepEqual(w.launched, [[path.join(w.installed, 'terminal64.exe'), [`/config:${ini}`]]]);
  assert.equal(fs.readFileSync(ini, 'utf8'), '[Experts]\r\nAllowLiveTrading=1\r\nAllowDllImport=0\r\nEnabled=1\r\n[StartUp]\r\nExpert=QuadBasket\\QuadBasket\r\nSymbol=GBPUSDm\r\nPeriod=M5\r\n');
  assert.equal(fs.existsSync(path.join(w.experts, 'QuadBasket', 'QuadBasket.ex5')), true);
});

test('start: market names', async () => {
  const w = world();
  w.mt5.terminals();
  for (const good of ['GBPUSD', 'GBPUSD.a', 'EURUSD#', 'GBPUSD+', 'GBPUSD_i', 'gbpusd-ecn', 'A'.repeat(20)]) assert.equal((await w.mt5.start(ID, good)).ok, true, good);
  w.launched.length = 0;
  fs.rmSync(w.configDir, { recursive: true });
  for (const bad of ['', 'A'.repeat(21), 'GBP USD', 'GBP/USD', '..\\x', 'GBPUSD\n', 'GBPUSD\r\nAllowDllImport=1', 'A=B', '[Common]', 'GBPUSD;', undefined, null, 7, ['GBPUSD']]) {
    const done = await w.mt5.start(ID, bad);
    assert.equal(done.ok, false, String(bad));
    assert.match(done.message, /market name/);
  }
  assert.equal(w.launched.length, 0);
  assert.equal(fs.existsSync(w.configDir), false);
});

test('start: refuses without a listed terminal, a program, a compiled robot or a closed MetaTrader', async () => {
  const refused = async (w, expected, symbol = 'GBPUSD', id = ID) => {
    const done = await w.mt5.start(id, symbol);
    assert.equal(done.ok, false);
    assert.match(done.message, expected);
    assert.equal(w.launched.length, 0);
    assert.equal(fs.existsSync(path.join(w.configDir, `start-${ID}.ini`)), false);
  };
  const unlisted = world();
  await refused(unlisted, /not found/);
  unlisted.mt5.terminals();
  for (const id of ['..', unlisted.installed, null]) await refused(unlisted, /not found/, 'GBPUSD', id);

  for (const options of [{ program: false }, { where: 'relative\\folder' }, { where: '' }]) {
    const w = world(options);
    w.mt5.terminals();
    await refused(w, /Could not find the MetaTrader 5 program/);
  }

  const source = world({ ex5: false });
  source.mt5.terminals();
  await refused(source, /press F7/);
  // compiled by hand earlier: that will do
  put(path.join(source.experts, 'QuadBasket', 'QuadBasket.ex5'), 'mine');
  assert.equal((await source.mt5.start(ID, 'GBPUSD')).ok, true);

  const open = world({ isOpen: async () => true });
  open.mt5.terminals();
  await refused(open, /^Close MetaTrader 5, then press Start bot again\.$/);

  const unknown = world({ isOpen: async () => { throw new Error('no'); } });
  unknown.mt5.terminals();
  await refused(unknown, /Could not check/);

  const blocked = world({ launch: async () => false });
  blocked.mt5.terminals();
  assert.match((await blocked.mt5.start(ID, 'GBPUSD')).message, /did not let/);
});

test('start: a second press while the first is still working is refused', async () => {
  let go;
  const w = world({ isOpen: () => new Promise((r) => { go = r; }) });
  w.mt5.terminals();
  const first = w.mt5.start(ID, 'GBPUSD');
  assert.match((await w.mt5.start(ID, 'GBPUSD')).message, /already being started/);
  go(false);
  assert.equal((await first).ok, true);
  assert.equal(w.launched.length, 1);
});

test('the real program lookup wants terminal64.exe in an absolute folder', () => {
  const w = world();
  assert.equal(findProgram(w.installed), path.join(w.installed, 'terminal64.exe'));
  assert.equal(findProgram(w.top), null);
  // a relative folder is refused even when it would lead to a real program
  const before = process.cwd();
  process.chdir(path.dirname(w.installed));
  try { assert.equal(findProgram(path.basename(w.installed)), null); } finally { process.chdir(before); }
  assert.equal(findProgram(''), null);
});

test('the Windows "is it open" check', async () => {
  const program = 'C:\\Program Files\\MetaTrader 5\\terminal64.exe';
  const env = { SystemRoot: 'C:\\Windows' };
  const answers = (powershell, tasklist) => (exe, args, _o, done) => {
    const out = /powershell/i.test(exe) ? powershell : tasklist;
    assert.equal(args.join(' ').includes('MetaTrader 5'), false, 'no path goes into the command');
    done(out === null ? new Error('failed') : null, out);
  };
  const ask = (ps, tl = null) => isOpenOnWindows(program, env, answers(ps, tl));
  assert.equal(await ask(''), false);
  assert.equal(await ask('c:\\program files\\metatrader 5\\TERMINAL64.EXE\r\n'), true);
  assert.equal(await ask('D:\\Other\\terminal64.exe\r\n'), false);
  assert.equal(await ask('D:\\Other\\terminal64.exe\r\n?\r\n'), true);
  assert.equal(await ask(null, 'INFO: No tasks are running which match the specified criteria.\r\n'), false);
  assert.equal(await ask(null, 'terminal64.exe   4242 Console  1  90,000 K\r\n'), true);
  await assert.rejects(ask(null, null));
});
