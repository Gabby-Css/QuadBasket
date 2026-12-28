for (const origin of ['qb://quadbasket', 'app://quadbasket', 'https://appassets.androidplatform.net', 'null']) {
  const r = await fetch('https://api.derivws.com/trading/v1/options/accounts', { headers: { Origin: origin, Authorization: 'Bearer pat_bad', 'Deriv-App-ID': 'x1' } });
  console.log('CORS', origin, r.status, 'acao=', r.headers.get('access-control-allow-origin'), (await r.text()).slice(0, 160));
  const p = await fetch('https://api.derivws.com/trading/v1/options/accounts/DOT1/otp', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,deriv-app-id' } });
  console.log('CORS preflight', origin, p.status, p.headers.get('access-control-allow-origin'), p.headers.get('access-control-allow-methods'));
}
