// What does Deriv's new API really offer this robot? Public calls only, no sign-in.
const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
let n = 0; const waiting = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.req_id)?.(d); };
const ask = (msg) => new Promise((ok) => { const id = ++n; waiting.set(id, ok); ws.send(JSON.stringify({ ...msg, req_id: id })); setTimeout(() => ok({ timeout: true }), 15000); });
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
for (const s of ['frxEURUSD', 'frxGBPUSD', 'frxUSDJPY']) {
  const c = await ask({ contracts_for: s });
  console.log('CONTRACTS', s, JSON.stringify((c.contracts_for?.available || []).filter((x) => /^MULT/.test(x.contract_type))).slice(0, 900) || '', JSON.stringify(c.error || ''));
}
for (const [s, amount, multiplier] of [['frxEURUSD', 1, 100], ['frxEURUSD', 5, 100], ['frxEURUSD', 10, 100], ['frxGBPUSD', 10, 100], ['frxUSDJPY', 10, 100], ['frxEURUSD', 10, 500], ['frxEURUSD', 10, 1000]]) {
  const p = await ask({ proposal: 1, amount, basis: 'stake', contract_type: 'MULTUP', currency: 'USD', underlying_symbol: s, multiplier });
  console.log('PROPOSAL', s, amount, 'x' + multiplier, JSON.stringify(p.proposal || p.error || p));
}
const p = await ask({ proposal: 1, amount: 10, basis: 'stake', contract_type: 'MULTDOWN', currency: 'USD', underlying_symbol: 'frxEURUSD', multiplier: 100, limit_order: { take_profit: 1, stop_loss: 3 } });
console.log('LIMITS', JSON.stringify(p.proposal || p.error || p));
ws.close();

for (const f of ['proposal_request', 'proposal_response', 'buy_request', 'buy_response', 'sell_request', 'sell_response', 'proposal_open_contract_request', 'proposal_open_contract_response', 'balance_request', 'balance_response', 'portfolio_response', 'profit_table_request', 'profit_table_response', 'authorize_response']) {
  const r = await fetch(`https://developers.deriv.com/schemas/${f}.schema.json`);
  const t = r.ok ? JSON.stringify(shrink(await r.json())) : '';
  console.log('SCHEMA', f, r.status, t.slice(0, 2600));
}
function shrink(s) {
  if (Array.isArray(s)) return s.map(shrink);
  if (!s || typeof s !== 'object') return s;
  return Object.fromEntries(Object.entries(s).filter(([k]) => !['description', 'title', 'examples', '$schema', 'auth_required', 'auth_scopes', 'hidden', 'pattern'].includes(k)).map(([k, v]) => [k, shrink(v)]));
}
const base = 'https://api.derivws.com/trading/v1/options/accounts';
for (const origin of ['https://appassets.androidplatform.net', 'null', 'app://quadbasket']) {
  const r = await fetch(base, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization,deriv-app-id' } });
  console.log('PREFLIGHT', origin, r.status, JSON.stringify([...r.headers].filter(([k]) => k.startsWith('access-control'))));
}
for (const headers of [{}, { authorization: 'Bearer pat_not_a_real_token' }, { authorization: 'Bearer pat_not_a_real_token', 'deriv-app-id': 'not-a-real-app' }]) {
  const r = await fetch(base, { headers: { ...headers, origin: 'null' } });
  console.log('NOAUTH', r.status, r.headers.get('access-control-allow-origin'), (await r.text()).slice(0, 400));
}
