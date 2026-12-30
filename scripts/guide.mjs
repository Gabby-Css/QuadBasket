// Makes docs/QuadBasket-Guide.pdf from ui/src/guide.ts and docs/shots/*.png. Needs Chrome and playwright-core.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GUIDE } from '../ui/src/guide.ts';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(process.env.PW_FROM ?? path.join(root, 'desktop', 'package.json'));
const { chromium } = require('playwright-core');
const b64 = (f, t) => `data:${t};base64,${readFileSync(path.join(root, f)).toString('base64')}`;
const font = (n, f) => `@font-face{font-family:'${n}';font-weight:200 800;src:url(${b64(`ui/node_modules/@fontsource-variable/${f}`, 'font/woff2')}) format('woff2')}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rich = (s) => esc(s).replace(/−\$/g, '−\u2060$').split('**').map((x, i) => (i % 2 ? `<b>${x}</b>` : x)).join('').replace(/(github\.com\/[\w./-]*[\w-]|sideloadly\.io|metatrader5\.com)/g, '<a href="https://$1">$1</a>');
const block = (b) => 'p' in b ? `<p>${rich(b.p)}</p>` : 'h' in b ? `<h3>${esc(b.h)}</h3>` : 'steps' in b ? `<ol class="steps">${b.steps.map((t) => `<li><span>${rich(t)}</span></li>`).join('')}</ol>`
  : 'list' in b ? `<ul>${b.list.map((t) => `<li>${rich(t)}</li>`).join('')}</ul>` : 'terms' in b ? `<dl>${b.terms.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${rich(v)}</dd></div>`).join('')}</dl>`
  : 'note' in b ? `<p class="note">${rich(b.note)}</p>` : 'table' in b ? `<table><thead><tr>${b.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  : '';
const chapter = (c, i) => {
  const shots = c.blocks.filter((b) => 'shot' in b && existsSync(path.join(root, 'docs/shots', b.shot + '.png')));
  const late = c.blocks.some((b) => 'table' in b);
  const fig = shots.map((b) => `<figure><img src="${b64(`docs/shots/${b.shot}.png`, 'image/png')}" alt="${esc(b.alt)}"><figcaption>${esc(b.alt)}. Example, your numbers will differ.</figcaption></figure>`).join('');
  return `<section id="${c.id}" class="${fig ? 'pic' : ''}"><header><i>${i + 1}</i><div><h2>${esc(c.title)}</h2><p>${esc(c.blurb)}</p></div></header>${fig && !late ? `<aside>${fig}</aside>` : ''}<div class="text">${c.blocks.map(block).join('')}</div>${fig && late ? `<aside class="after">${fig}</aside>` : ''}</section>`;
};
const body = 'M9 30h82l-9.5 58a9 9 0 0 1-8.900 7.500H27.400a9 9 0 0 1-8.900-7.500z';
const basket = (k, n) => `<svg viewBox="0 0 100 100"><defs><clipPath id="c${n}"><path d="${body}"/></clipPath><pattern id="w${n}" width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(45 50 60)"><path d="M-1 6.500h15" stroke="#f2c14e" stroke-width="4.200"/><path d="M6.500-1v5M6.500 9v5" stroke="#c98a22" stroke-width="4.200"/></pattern></defs><path d="M27 29a23 25 0 0 1 46 0" fill="none" stroke="#c98a22" stroke-width="5.500"/><g clip-path="url(#c${n})"><rect y="26" width="100" height="72" fill="#0f0d22"/><rect y="${98 - 68 * k}" width="100" height="72" fill="#35c48e"/><rect y="26" width="100" height="72" fill="url(#w${n})"/></g><path d="${body}" fill="none" stroke="#f2c14e" stroke-width="4"/><rect x="4" y="25" width="92" height="9.500" rx="4.750" fill="#f2c14e"/></svg>`;
const version = readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>QuadBasket: the beginner's guide</title><style>
${font('Head', 'bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2')}${font('Body', 'instrument-sans/files/instrument-sans-latin-wght-normal.woff2')}
@page{size:A4;margin:18mm 18mm 20mm}@page:first{margin:0}
*{box-sizing:border-box;margin:0;padding:0}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:400 12.5pt/1.5 Body;color:#1b1738}
h1,h2,h3,i,dt.big{font-family:Head;font-style:normal;line-height:1.12;letter-spacing:-.01em}a{color:#4a34b8}
.cover{height:297mm;width:210mm;background:#14122b;color:#f7f4ff;padding:26mm 22mm;display:flex;flex-direction:column;break-after:page}.cover b{font:700 15pt Head}.cover .row{display:grid;grid-template-columns:repeat(4,1fr);gap:7mm;margin:34mm 0 20mm}.cover h1{font-size:44pt;font-weight:750;line-height:1.02}.cover p{font-size:15pt;color:#bab4da;margin-top:9mm;max-width:140mm;line-height:1.45}.cover small{margin-top:auto;font-size:10.5pt;color:#bab4da}
.toc{break-after:page}.toc h2{font-size:24pt;margin-bottom:8mm}.toc a{display:grid;grid-template-columns:11mm 1fr;gap:4mm;align-items:center;text-decoration:none;color:inherit;padding:2.000mm 0;border-bottom:.3mm solid #dcd6ee}.toc b{font:700 12.5pt Head;display:block}.toc span{color:#5a5480;font-size:10.5pt}.toc i,section header i{font-weight:700;background:#f2c14e;color:#231a05;border-radius:3mm;width:11mm;height:11mm;display:grid;place-items:center;font-size:13pt}
section{break-before:page}section header{display:flex;gap:5mm;align-items:center;margin-bottom:7mm;padding-bottom:5mm;border-bottom:.6mm solid #f2c14e}section h2{font-size:21pt}section header p{color:#5a5480}
aside{float:right;width:70mm;margin:0 0 5mm 9mm}aside.after{float:none;width:42mm;margin:5mm 0 0}aside.after figcaption{width:80mm}#settings aside,#tools aside,#forex aside{display:none}#fix dl div{margin-bottom:2.2mm}#settings td,#settings th{padding-top:1.4mm;padding-bottom:1.4mm}figure+figure{margin-top:6mm}figure img{width:100%;border-radius:4.500mm;display:block;border:.8mm solid #14122b}figcaption{font-size:9.5pt;line-height:1.35;color:#5a5480;margin-top:2mm}
.text>*{margin-bottom:4.500mm}h3{font-size:16pt;break-after:avoid}.text h3~h3{break-before:page}li,dl div,tr,.note,figure{break-inside:avoid}
.steps{list-style:none;counter-reset:s}.steps li{counter-increment:s;display:flex;gap:4mm;margin-bottom:3.200mm}.steps li::before{content:counter(s);flex:none;font:700 10.5pt/7mm Head;width:7mm;height:7mm;text-align:center;border-radius:50%;background:#ebe7f7}
ul{list-style:none}ul li{padding-left:6mm;position:relative;margin-bottom:2.800mm}ul li::before{content:'';position:absolute;left:0;top:2mm;width:2.600mm;height:2.600mm;border-radius:.9mm;background:#f2c14e}
dl div{margin-bottom:3.400mm}dt{font-weight:650}dd{color:#3d3763}.note{background:#f6f1df;border-left:1.200mm solid #f2c14e;border-radius:0 3mm 3mm 0;padding:3.500mm 5mm;overflow:hidden}
table{width:100%;border-collapse:collapse;font-size:11.5pt}td:first-child{font-weight:650;white-space:nowrap;padding-right:6mm}th{text-align:left;color:#5a5480;font-size:9.5pt}th,td{padding:2.400mm 3mm 2.400mm 0;border-bottom:.3mm solid #dcd6ee;vertical-align:top}.pic table{clear:right}
</style></head><body>
<div class="cover"><b>QuadBasket</b><div class="row">${[0.25, 0.5, 0.75, 1].map(basket).join('')}</div><h1>The beginner’s guide</h1><p>From installing the app to understanding every word on the screen. Written for people who have never traded before.</p><small>Version ${version}, December 2026. Starts in practice mode with pretend money. This is not financial advice.</small></div>
<div class="toc"><h2>What is inside</h2>${GUIDE.map((c, i) => `<a href="#${c.id}"><i>${i + 1}</i><div><b>${esc(c.title)}</b><span>${esc(c.blurb)}</span></div></a>`).join('')}</div>
${GUIDE.map(chapter).join('')}</body></html>`;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: path.join(root, 'docs/QuadBasket-Guide.pdf'), preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;font:8pt sans-serif;color:#5a5480;padding:0 18mm;display:flex;justify-content:space-between"><span>QuadBasket, the beginner’s guide</span><span class="pageNumber"></span></div>' });
await browser.close();
console.log('docs/QuadBasket-Guide.pdf');
process.exit(0);
