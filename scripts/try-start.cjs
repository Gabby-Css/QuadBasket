// Real Windows, real MetaTrader: does the app's "Start bot" code find it, add the robot and open it?
const fs = require('node:fs');
const path = require('node:path');
const { createMt5, foldersFor } = require('../desktop/mt5.js');
const m = createMt5({ ...foldersFor(process.env, 'win32'), source: path.resolve('web') });
const wait = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
(async () => {
  const list = m.terminals();
  console.log('TERMINALS', JSON.stringify(list));
  if (!list.length) process.exit(1);
  const t = list.find((x) => /program files/i.test(x.path)) || list[0];
  console.log('START', JSON.stringify(await m.start(t.id, 'EURUSD')));
  await wait(90);
  console.log('AGAIN', JSON.stringify(await m.start(t.id, 'EURUSD')));
  console.log('STATUS', JSON.stringify(m.status()));
  fs.writeFileSync('data.txt', path.join(process.env.APPDATA, 'MetaQuotes', 'Terminal', t.id));
})();
