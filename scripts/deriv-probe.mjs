const L = (await (await fetch('https://www.exness-api.com/llms-full.txt')).text()).split('\n');
const show = (a, b) => { for (let i = a; i < b && i < L.length; i++) if (L[i].trim()) console.log('DOC', i + ':', L[i].trim().slice(0, 300)); };
show(96, 130); show(598, 640); show(680, 715);
let n = 0;
for (let i = 0; i < L.length && n < 70; i++) if (/MetaTrader|MT4|MT5|Exness Terminal|hedg|netting|"timeframe"|timeframe=|M1\b|price_type|same idempotency|reuse the|commission": |"profit"|sessions.*trial|is_demo/i.test(L[i]) && !(i > 96 && i < 130)) { console.log('DOC', i + ':', L[i].trim().slice(0, 240)); n++; }
