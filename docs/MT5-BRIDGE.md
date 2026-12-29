# Real accounts: how the Windows app talks to MetaTrader 5

The robot inside MT5 (`mt5/QuadBasket.mq5`) does all trading. The app never sees a broker password and cannot open trades.
They exchange small files in `%APPDATA%\MetaQuotes\Terminal\Common\Files\QuadBasket\`.

`key` = `<login>_<symbol>_<magic>`, one per chart the robot runs on.

## status_<key>.json  (robot -> app, rewritten every second, UTF-8)
```
{"v":1,"at":<unix UTC seconds>,"login":123,"server":"Broker-Demo","company":"Broker Ltd","currency":"USD",
 "demo":true,"realUnlocked":false,"symbol":"GBPUSD","magic":440011,"balance":1000.0,"equity":1000.0,
 "status":"Waiting for 14:00-16:55 New York time","ready":true,"paused":false,"locked":false,"algo":true,
 "open":false,"dir":0,"legs":0,"net":0.0,"target":4.0,"maxLoss":40.0,"since":0,
 "today":0.0,"total":0.0,"rounds":0,"wins":0,"bid":1.27001}
```
A file whose `at` is more than 10 s old means that robot is not running. A half-written file fails to parse: keep the previous value.

## cmd_<key>.txt  (app -> robot)
One line: `<unix UTC seconds> <pause|resume|close>`. The robot reads it, deletes it, and ignores it if older than 30 s.
There is no command that opens a trade, unlocks real money or unlocks after the total loss limit.

## rounds_<login>.csv  (robot -> app, appended)
One line per finished round, no header: `<closed unix UTC>;<symbol>;<magic>;<1|-1>;<result>;<reason>`

## Windows app <-> screen (only `window.QB_SHELL.mt5 === true`)
UI -> shell, `{type:'mt5', action, ...}`:
| action | fields | shell does |
|---|---|---|
| `watch` | `on` | while on, send `mt5Status` every second |
| `find` | | send `mt5Terminals` |
| `install` | `id` | copy `QuadBasket.mq5` (and `.ex5` if bundled) into that terminal's `MQL5\Experts\QuadBasket\`, send `mt5Installed` |
| `command` | `key`, `command` | write `cmd_<key>.txt`, send `mt5Sent` |
| `folder` | `id` | open that terminal's Experts folder in Explorer |
| `start` | `id`, `symbol` | **Start bot**: install the robot, then launch that MT5 with it already attached and trading; send `mt5Started` |

shell -> UI (`window.qbEvent`):
- `{type:'mt5Terminals', list:[{id, name, path, installed}]}` from `%APPDATA%\MetaQuotes\Terminal\<id>\` folders that have `MQL5\Experts`; `path` from `origin.txt` (UTF-16LE).
- `{type:'mt5Installed', id, ok, compiled, message}` (`compiled` = the .ex5 was copied too)
- `{type:'mt5Status', bots:[status...], rounds:[{t,symbol,magic,dir,result,reason,login}] (newest first, max 50)}`
- `{type:'mt5Sent', key, ok}`
- `{type:'mt5Started', id, ok, message}` (`message` is shown to the person as it is)

The shell accepts only ids it listed itself, keys matching `^\d+_[A-Za-z0-9.#+_-]+_\d+$` and the three commands.

## Start bot
1. `symbol` must match `^[A-Za-z0-9.#+_-]{1,20}$` (brokers may add letters, e.g. `GBPUSDm`). Default `GBPUSD`.
2. Program = `terminal64.exe` in the folder named by that terminal's `origin.txt`. Missing: `ok:false`.
3. No `QuadBasket.ex5` (neither bundled nor compiled): `ok:false`, say how to add the robot by hand.
4. That MT5 already open (only one copy per folder can run, and it would ignore the settings): `ok:false`,
   "Close MetaTrader 5, then press Start bot again."
5. Write `%PROGRAMDATA%\QuadBasket\start-<id>.ini` (a path without spaces):
```
[Experts]
AllowLiveTrading=1
AllowDllImport=0
Enabled=1
[StartUp]
Expert=QuadBasket\QuadBasket
Symbol=GBPUSD
Period=M5
```
6. Run `terminal64.exe /config:<that file>` detached. `ok:true` means MT5 was launched; the app only says the robot is
   running once its status file arrives. No password is written or read: MT5 logs in to the account it already remembers.

The screen asks for confirmation before Start: it turns on automatic trading. On a real account the robot still stays
locked until the person types GO LIVE in the robot's settings inside MT5.
Tests may replace the program lookup and process check (`QB_MT5_ROOT` set); never launch anything from a screen-supplied path.
