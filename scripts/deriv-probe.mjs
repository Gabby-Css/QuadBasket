// What does Exness answer to a correctly signed request with a made-up key, and to broken ones?
import crypto from 'node:crypto';
const seed = Buffer.from('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'hex');
const key = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
const b64 = (b) => Buffer.from(b).toString('base64url');
async function go(name, { host = 'api.exness.com', drop = [], method = 'GET', path = '/v1/trading/access-point?account_id=123456', stamp = Date.now() } = {}) {
  const data = Buffer.from(JSON.stringify({ api_key: 'exnsk-synthetic-example', idempotency_key: '', timestamp: stamp, sign_version: 1, method, path, body_hash: '47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU' }));
  const headers = { 'EXN-API-KEY': 'exnsk-synthetic-example', 'EXN-IDEMPOTENCY-KEY': '', 'EXN-TIMESTAMP': String(stamp), 'EXN-SIGN-VERSION': '1', 'EXN-DATA': b64(data), 'EXN-SIGN': b64(crypto.sign(null, data, key)) };
  for (const d of drop) delete headers[d];
  try {
    const r = await fetch(`https://${host}${path}`, { method, headers, redirect: 'manual' });
    console.log('RESULT', name, r.status, r.headers.get('content-type'), (await r.text()).slice(0, 200).replace(/\n/g, ' '));
  } catch (e) { console.log('RESULT', name, 'ERR', e.cause?.code ?? e.message); }
}
await go('signed');
await go('no-idempotency-header', { drop: ['EXN-IDEMPOTENCY-KEY'] });
await go('no-signature', { drop: ['EXN-SIGN'] });
await go('old-timestamp', { stamp: 1773656070123 });
await go('second-host', { host: 'api.exness-api.com' });
await go('unsigned', { drop: ['EXN-API-KEY', 'EXN-IDEMPOTENCY-KEY', 'EXN-TIMESTAMP', 'EXN-SIGN-VERSION', 'EXN-DATA', 'EXN-SIGN'] });
