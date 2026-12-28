// Fetch Deriv's published message formats, one JSON per line.
const names = ['buy_request', 'buy_response', 'sell_request', 'sell_response', 'proposal_request', 'proposal_response', 'proposal_open_contract_request', 'proposal_open_contract_response', 'balance_request', 'balance_response', 'portfolio_request', 'portfolio_response', 'profit_table_request', 'profit_table_response', 'ticks_history_request', 'ping_request', 'forget_request', 'contract_update_request', 'statement_response'];
for (const f of names) {
  const r = await fetch(`https://developers.deriv.com/schemas/${f}.schema.json`);
  console.log('SCHEMA', f, r.status, r.ok ? JSON.stringify(await r.json()) : '');
}
for (const f of ['websocket', 'get-accounts', 'oauth']) {
  const r = await fetch(`https://developers.deriv.com/llms/${f}.md`);
  console.log('DOC', f, r.status, JSON.stringify(r.ok ? await r.text() : ''));
}
