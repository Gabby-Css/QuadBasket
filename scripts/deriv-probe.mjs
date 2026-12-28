const L = (await (await fetch('https://www.exness-api.com/llms-full.txt')).text()).split('\n');
const show = (a, b) => { for (let i = a; i < b && i < L.length; i++) if (L[i].trim()) console.log('DOC', i + ':', L[i].trim().slice(0, 420)); };
show(1027, 1031); show(2092, 2116); show(7008, 7024); show(7150, 7176);
