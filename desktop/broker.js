'use strict';
// The two things the page cannot do itself for a broker account: call Exness, and keep its key safe.
const fs = require('node:fs');

const HOSTS = /^[a-z0-9.-]+\.(exness\.com|exness-api\.com)$/;
// Public token data for the research tools. Read only: GET, no key, nothing about the user is sent.
const PUBLIC = new Set(['api.geckoterminal.com', 'api.dexscreener.com', 'api.rugcheck.xyz', 'lite-api.jup.ag']);

function allowed(address, method) {
  let url;
  try { url = new URL(address); } catch { return false; }
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && (HOSTS.test(url.hostname) ? ['GET', 'POST', 'PATCH', 'DELETE'].includes(method) : PUBLIC.has(url.hostname) && method === 'GET');
}

/** `fetch` must not be the page's: the server refuses web pages. `safe` is Electron's safeStorage. */
function createBroker({ fetch, safe, file }) {
  return {
    async http({ id, method, url, headers, body }) {
      const answer = { type: 'http', id };
      try {
        if (!allowed(url, method)) throw new Error('refused');
        const clean = {};
        for (const [name, value] of Object.entries(headers ?? {})) if (name.startsWith('EXN-') || name === 'Content-Type') clean[name] = String(value);
        // A redirect would carry the signed headers to another server.
        const reply = await fetch(url, { method, headers: clean, body: body == null ? undefined : String(body), redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
        answer.status = reply.status;
        answer.body = (await reply.text()).slice(0, 4_000_000);
      } catch (error) {
        answer.error = String(error.message || error).slice(0, 120);
      }
      return answer;
    },
    secret({ id, op, value }) {
      const answer = { type: 'secret', id, ok: false };
      try {
        if (op === 'clear') {
          fs.rmSync(file, { force: true });
          answer.ok = true;
        } else if (safe.isEncryptionAvailable()) {
          if (op === 'set') {
            fs.writeFileSync(file, safe.encryptString(String(value)), { mode: 0o600 });
            answer.ok = true;
          } else if (op === 'get') {
            if (fs.existsSync(file)) answer.value = safe.decryptString(fs.readFileSync(file));
            answer.ok = true; // without a value: nothing stored
          }
        }
      } catch { /* nothing stored, or it cannot be read */ }
      return answer;
    },
  };
}

module.exports = { allowed, createBroker };
