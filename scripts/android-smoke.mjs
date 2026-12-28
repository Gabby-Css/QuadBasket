// Runs one expression in the app's page inside the emulator, over the debug port, and waits for it to be true.
// Usage: node scripts/android-smoke.mjs <expression> [seconds]
const [, , code, limit = '30'] = process.argv;
const end = Date.now() + Number(limit) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function once() {
  // The debug port of an emulator on this same machine; it has no https.
  const pages = await (await fetch('http://127.0.0.1:9222/json')).json();
  const ws = new WebSocket(pages.find((p) => p.url.includes('/web/index.html')).webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  try {
    return await new Promise((ok, no) => {
      ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) ok(d.result?.result?.value); };
      setTimeout(() => no(new Error('no answer')), 10_000);
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, returnByValue: true, awaitPromise: true } }));
    });
  } finally {
    ws.close();
  }
}

let value;
let failure = '';
do {
  try { value = await once(); } catch (e) { failure = e.message; }
  if (value) break;
  await sleep(500);
} while (Date.now() < end);
console.log(value ? JSON.stringify(value) : `not true: ${code} ${failure}`);
process.exit(value ? 0 : 1);
