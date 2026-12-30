// Run inside the real app on each platform. Asks the shell to reach Exness with a made-up key (the example
// from Exness's own documents), to reach another site, and to keep and forget a secret. Then it asks for public
// token data: sending anything there must be refused; the last word only reports whether the data arrived.
(async () => {
  let n = 1000;
  const ask = (m) => new Promise((done) => {
    const before = window.qbEvent;
    const id = ++n + Math.floor(Math.random() * 1e6);
    window.qbEvent = (e) => { if (e.id === id && e.type === m.type) { window.qbEvent = before; done(e); } else before?.(e); };
    window.QBNative.post(JSON.stringify({ ...m, id }));
  });
  const reply = await ask({
    type: 'http', method: 'GET', url: 'https://api.exness.com/v1/trading/access-point?account_id=123456',
    headers: {
      'EXN-API-KEY': 'exnsk-synthetic-example', 'EXN-IDEMPOTENCY-KEY': '', 'EXN-TIMESTAMP': '1773656070123', 'EXN-SIGN-VERSION': '1',
      'EXN-DATA': 'eyJhcGlfa2V5IjoiZXhuc2stc3ludGhldGljLWV4YW1wbGUiLCJpZGVtcG90ZW5jeV9rZXkiOiIiLCJ0aW1lc3RhbXAiOjE3NzM2NTYwNzAxMjMsInNpZ25fdmVyc2lvbiI6MSwibWV0aG9kIjoiR0VUIiwicGF0aCI6Ii92MS90cmFkaW5nL2FjY2Vzcy1wb2ludD9hY2NvdW50X2lkPTEyMzQ1NiIsImJvZHlfaGFzaCI6IjQ3REVRcGo4SEJTYS1fVEltVy01SkNldVFlUmttNU5NcEpXWkczaFN1RlUifQ',
      'EXN-SIGN': 'l-H_Acia8YoTjKFMg-3fon3NOEX8TalNVA7c01DQ9dHb7pVBJC4y06qC-DbpETzh1KToiOprqEV6uzN3t69ICQ',
    },
  });
  // moving a stop loss needs PATCH: any answer from the server shows the app can send it
  const patch = await ask({ type: 'http', method: 'PATCH', url: 'https://api.exness.com/v1/trading/accounts/123456/orders/1', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const other = await ask({ type: 'http', method: 'GET', url: 'https://example.com/', headers: {} });
  const set = await ask({ type: 'secret', op: 'set', value: 'smoke-secret' });
  const got = await ask({ type: 'secret', op: 'get' });
  await ask({ type: 'secret', op: 'clear' });
  const gone = await ask({ type: 'secret', op: 'get' });
  const post = await ask({ type: 'http', method: 'POST', url: 'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools', headers: {}, body: '{}' });
  const data = [];
  for (const url of ['https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1', 'https://api.dexscreener.com/tokens/v1/solana/So11111111111111111111111111111111111111112', 'https://api.rugcheck.xyz/v1/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/report/summary', 'https://lite-api.jup.ag/ultra/v1/holdings/5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1']) {
    const r = await ask({ type: 'http', method: 'GET', url, headers: {} });
    data.push(r.status || r.error);
  }
  return `exness:${reply.status || reply.error}:${String(reply.body).includes('AUTH_INVALID_API_KEY')} patch:${patch.status > 0} other-site-refused:${!!other.error} secret:${set.ok}:${got.value === 'smoke-secret'}:${gone.ok === true && gone.value == null} public-post-refused:${!!post.error} public:${data.join(',')}`;
})()
