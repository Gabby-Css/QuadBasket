// Opens the real app, talks to it over the DevTools protocol and checks the bridge.
// Usage: node test/smoke.mjs <executable> [arguments...]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const [exe, ...args] = process.argv.slice(2);
const shots = fileURLToPath(new URL('./shots/', import.meta.url));
fs.mkdirSync(shots, { recursive: true });
const port = 9333;
const env = { ...process.env, QB_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'qb-')) };
const child = spawn(exe, [...args, `--remote-debugging-port=${port}`], { stdio: 'inherit', env });
let exited = false;
child.on('exit', () => { exited = true; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, seconds = 40) => {
  for (let i = 0; i < seconds * 4; i++) { const v = await fn().catch(() => null); if (v) return v; await sleep(250); }
  throw new Error('Timed out waiting for ' + what);
};

try {
  const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${port}`), 'the app to start');
  const page = await until(async () => browser.contexts()[0].pages().find((p) => p.url().startsWith('app://quadbasket/')), 'the window');
  await page.waitForSelector('#app[data-ready="1"]', { state: 'attached', timeout: 30_000 });
  const title = await page.title();
  assert.match(title, /QuadBasket/);
  const shell = await page.evaluate(() => window.QB_SHELL);
  assert.ok(['windows', 'linux', 'mac'].includes(shell.platform), 'platform');
  assert.equal(await page.evaluate(() => typeof require + typeof process), 'undefinedundefined');

  await page.evaluate(() => {
    const before = window.qbEvent;
    window.__events = [];
    window.qbEvent = (e) => { window.__events.push(e); before?.(e); };
    window.QBNative.post(JSON.stringify({ type: 'ready' }));
  });
  await page.waitForFunction(() => window.__events.some((e) => e.type === 'state' && (e.notify === 'granted' || e.notify === 'denied')));
  await page.screenshot({ path: path.join(shots, 'window.png') });

  // Windows only: ask the window to close the way the X button does (a page's own window.close() skips that path).
  if (process.platform === 'win32') {
    const close = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${child.pid}).CloseMainWindow()`], { stdio: 'inherit' });
    const post = (m) => page.evaluate((x) => window.QBNative.post(x), JSON.stringify(m));
    const saw = (active) => page.waitForFunction((a) => window.__events.some((e) => e.type === 'state' && e.active === a), active);

    // With background on, closing only hides the window and the page keeps running.
    await page.evaluate(() => { window.__ticks = 0; setInterval(() => window.__ticks++, 100); });
    await post({ type: 'background', on: true, text: 'Smoke test' });
    await sleep(500);
    close();
    await saw(false);
    const before = await page.evaluate(() => window.__ticks);
    await sleep(3000);
    const after = await page.evaluate(() => window.__ticks);
    assert.equal(exited, false, 'app quit although background was on');
    assert.ok(after - before >= 20, `timers slowed while hidden: ${after - before} ticks in 3 s`);

    // Opening it again shows the same window (one instance only).
    await page.evaluate(() => { window.__events.length = 0; });
    spawn(exe, args, { stdio: 'ignore', env });
    await saw(true);

    // With background off, closing quits.
    await post({ type: 'background', on: false, text: '' });
    await sleep(500);
    close();
    await until(async () => exited, 'the app to quit', 15);
  }
  console.log(`smoke test passed: "${title}" ${shell.platform} ${shell.version}`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (!exited) child.kill();
  setTimeout(() => process.exit(), 1000);
}
