// Exness: can an app page call it, and what do the official docs say?
for (const origin of ['qb://quadbasket', 'app://quadbasket', 'https://appassets.androidplatform.net']) {
  for (const url of ['https://api.exness.com/v1/trading/access-point', 'https://api.exness.com/v1/configuration/accounts/1/account']) {
    try {
      const p = await fetch(url, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'exn-api-key,exn-signature,exn-timestamp' } });
      const r = await fetch(url, { headers: { Origin: origin } });
      console.log('CORS', origin, url.slice(22), 'preflight', p.status, p.headers.get('access-control-allow-origin'), p.headers.get('access-control-allow-headers'), 'get', r.status, r.headers.get('access-control-allow-origin'), (await r.text()).slice(0, 200));
    } catch (e) { console.log('CORS', origin, url, 'fail', e.cause?.code || e.message); }
  }
}
const seen = new Set();
const text = (h) => h.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<\/(p|li|h\d|tr|pre|div)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
for (const path of ['/llms.txt', '/authentication/request-signing', '/authentication/api-key-and-host-setup', '/documentation/core-concepts', '/documentation/send-first-request', '/documentation/api-configuration-and-limits', '/sitemap.xml']) {
  try {
    const r = await fetch('https://www.exness-api.com' + path);
    const b = await r.text();
    console.log('PAGE', path, r.status, b.length);
    const t = path.endsWith('.xml') || path.endsWith('.txt') ? b : text(b);
    for (const line of t.slice(0, 6000).split('\n')) console.log('DOC', line);
  } catch (e) { console.log('PAGE', path, e.message); }
}
