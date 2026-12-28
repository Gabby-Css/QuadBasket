const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
let n = 0; const waiting = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.req_id)?.(d); };
const ask = (msg) => new Promise((ok) => { const id = ++n; waiting.set(id, ok); ws.send(JSON.stringify({ ...msg, req_id: id })); setTimeout(() => ok({ timeout: true }), 15000); });
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
for (const s of ['frxAUDUSD', 'frxUSDCAD', 'frxEURUSD', 'frxGBPUSD']) {
  const p = await ask({ proposal: 1, amount: 5, basis: 'stake', contract_type: 'MULTUP', currency: 'USD', underlying_symbol: s, multiplier: 200, limit_order: { take_profit: 1, stop_loss: 3 } });
  console.log('PAIR', s, JSON.stringify(p.proposal ? { c: p.proposal.commission, spot: p.proposal.spot, tp: p.proposal.limit_order.take_profit.value, sl: p.proposal.limit_order.stop_loss.value, v: p.proposal.validation_params } : p.error || p));
}
ws.close();
