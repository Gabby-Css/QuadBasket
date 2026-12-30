import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { allowed, createBroker } = createRequire(import.meta.url)('../broker.js');
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('locked:' + s), decryptString: (b) => b.toString().slice(7) };

test('only Exness, only https, only the three methods', () => {
  for (const ok of ['https://api.exness.com/v1/x', 'https://ap-12.exness.com/v1/x', 'https://api.exness-api.com/']) assert.ok(allowed(ok, 'GET'), ok);
  for (const no of ['http://api.exness.com/', 'https://exness.com.evil.example/', 'https://evilexness.com/', 'https://api.exness.com:8443/', 'https://me@api.exness.com/', 'https://example.com/?h=.exness.com', 'file:///etc/passwd', 'nonsense']) assert.ok(!allowed(no, 'GET'), no);
  assert.ok(!allowed('https://api.exness.com/', 'PUT'));
  // public token data: read only, exact host names
  for (const host of ['api.geckoterminal.com', 'api.dexscreener.com', 'api.rugcheck.xyz', 'lite-api.jup.ag']) {
    assert.ok(allowed(`https://${host}/x`, 'GET'), host);
    for (const method of ['POST', 'PATCH', 'DELETE']) assert.ok(!allowed(`https://${host}/x`, method), host + method);
    assert.ok(!allowed(`https://x.${host}/`, 'GET'));
    assert.ok(!allowed(`https://${host}.evil.example/`, 'GET'));
  }
  assert.ok(allowed('https://api.exness.com/', 'PATCH'));
});

test('passes on only its own headers and never follows a redirect', async () => {
  let seen;
  const broker = createBroker({ safe, file: '', fetch: async (url, options) => { seen = { url, options }; return { status: 401, text: async () => '{"code":1000}' }; } });
  const answer = await broker.http({ id: 7, method: 'POST', url: 'https://api.exness.com/v1/x', headers: { 'EXN-API-KEY': 'k', 'Content-Type': 'application/json', Cookie: 'no', Host: 'no' }, body: '{}' });
  assert.deepEqual(answer, { type: 'http', id: 7, status: 401, body: '{"code":1000}' });
  assert.deepEqual(Object.keys(seen.options.headers), ['EXN-API-KEY', 'Content-Type']);
  assert.equal(seen.options.redirect, 'error');
  assert.equal((await broker.http({ id: 8, method: 'GET', url: 'https://example.com/' })).error, 'refused');
});

test('keeps one secret, encrypted, and forgets it', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qb-')), 'broker.bin');
  const broker = createBroker({ safe, file, fetch: null });
  assert.deepEqual(broker.secret({ id: 1, op: 'get' }), { type: 'secret', id: 1, ok: true }); // nothing stored yet
  assert.equal(broker.secret({ id: 2, op: 'set', value: 'abc' }).ok, true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'locked:abc');
  assert.equal(broker.secret({ id: 3, op: 'get' }).value, 'abc');
  assert.equal(broker.secret({ id: 4, op: 'clear' }).ok, true);
  assert.equal(broker.secret({ id: 5, op: 'get' }).value, undefined);
});
