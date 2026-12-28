const full = await (await fetch('https://www.exness-api.com/llms-full.txt')).text();
console.log('SIZE', full.length);
const lines = full.split('\n');
let n = 0;
const want = /gateway|dns widget|cors|from a browser|browser code|trial account|demo|public key|private key|PEM|32-byte|seed|access-point\b|ap-[0-9a-f]{6}|servers:|url: https|requests per|per second|getRateLimits|rate-limits|\/limits/i;
for (let i = 0; i < lines.length && n < 140; i++) if (want.test(lines[i])) { console.log('DOC', i + ':', lines[i].trim().slice(0, 260)); n++; }
for (const host of ['ap-4decef67.exness.com', 'api.exness.com', 'gateway.exness.com']) {
  for (const origin of ['app://quadbasket', 'https://appassets.androidplatform.net']) {
    try {
      const p = await fetch(`https://${host}/v1/configuration/accounts/123456/account`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'exn-api-key,exn-data,exn-sign,exn-timestamp,exn-idempotency-key,exn-sign-version' } });
      console.log('CORS', host, origin, p.status, p.headers.get('access-control-allow-origin'), p.headers.get('access-control-allow-headers'));
    } catch (e) { console.log('CORS', host, 'fail', e.cause?.code || e.message); }
  }
}
