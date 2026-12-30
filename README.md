# QuadBasket

A practice trading robot for Android, iPhone and Windows, and the same robot for MetaTrader 5.

It opens 4 trades as one round, aims for $4 on each trade, moves the stop loss into profit once a trade is $1 up, and switches off after a winning round until you switch it on. The app starts in **practice mode**: real prices, pretend money.

- **Live chart** for every market (TradingView Lightweight Charts).
- **Your Exness account (phone or PC):** paste your own API key and the app trades it by itself, 4 trades with stop loss and take profit held at Exness. Needs an Exness-platform account (not MT4/MT5) in US dollars. Demo or real; real money stays locked until you type GO LIVE.
- **MetaTrader 5 (Windows):** press **Start bot** and the robot runs inside MetaTrader 5, shown live in the app, at Exness or another broker.
- **Gold (XAUUSD)** can be switched on in Settings, next to the currency pairs.
- **Tools tab:** Solana token checks (REJECT, INCOMPLETE or RESEARCH ONLY), wallet look-up, paper trading, a candle-by-candle chart trainer, a trade size calculator and a journal. Read only: no wallet, no keys, no real orders.
- **TradingView:** [tradingview/QuadBasket.pine](tradingview/QuadBasket.pine) shows the same setups on a 5 minute forex chart and tests them on past prices. Paste it into the Pine Editor. **It still uses the earlier rules ($1 target, no moved stop, no switching off).** It cannot place trades at a broker. An earlier version was checked with an open-source Pine runner on made-up prices; it has not been run inside TradingView itself.

<p>
  <img src="docs/shots/home.png" width="220" alt="Home screen with four baskets filling up">
  <img src="docs/shots/exness.png" width="220" alt="A demo Exness account with trades open">
  <img src="docs/shots/replay.png" width="220" alt="Result of a 60 day replay">
  <img src="docs/shots/settings.png" width="220" alt="Settings">
  <img src="docs/shots/tools.png" width="220" alt="The Tools tab">
  <img src="docs/shots/check.png" width="220" alt="A token check that says REJECT, on example data">
  <img src="docs/shots/train.png" width="220" alt="The chart trainer">
</p>

**[Download](https://github.com/Gabby-Css/QuadBasket/releases/latest)** · **[Beginner's guide (PDF)](docs/QuadBasket-Guide.pdf)** · [Privacy](ui/src/legal/privacy.txt) · [Terms and risk notice](ui/src/legal/terms.txt)

## Honest results

MT5 robot in a simulated broker, 0.01 lot, $4 take profit and $10 stop loss on each trade, stop moved to +$0.50 once $1 up, never switching off, spread and estimated overnight fees included.

| Test | Rounds | Won | Result |
|---|---|---|---|
| Evening hours, 3 markets, 2005 to May 2020 | 555 | 86% | +$473 |
| Evening hours, EURUSD, May 2020 to 2025 | 72 | 86% | +$90 |
| Any time, 3 markets, 2005 to May 2020 | 3,727 | 88% | +$638 |
| Any time, EURUSD, May 2020 to 2025 | 520 | 82% | −$573 |

Trading at any time lost money from May 2020 to 2025. About 3 rounds in 4 end near +$2 on the moved stop, about 1 in 9 reaches +$16, and a lost round can be −$40. A good past does not promise a good future. This is a learning tool, not financial advice.

## How it is built

| Folder | What it is |
|---|---|
| `ui/` | The app itself: Preact and TypeScript. `ui/src/bot/engine.ts` is the robot, with no screen and no network |
| `android/` `ios/` `desktop/` | Thin shells that show `ui/` on each device. They talk to it as described in `docs/BRIDGE.md` |
| `mt5/` | The MetaTrader 5 robot. The Windows app talks to it as described in `docs/MT5-BRIDGE.md` |
| `docs/` | The PDF guide, pictures and release notes |

```bash
cd ui
npm ci
npm run dev        # open the app in a browser
npm test           # includes a check against rounds made by the MT5 code
npm run build
```

Practice prices and the trading signal come from Deriv's public price server; a connected Exness account is traded at Exness's own prices. QuadBasket is independent and not connected to Deriv, Exness or MetaQuotes.

The Exness connection (`ui/src/exness/`) is tested against a stand-in server (`ui/test/mock-exness.ts`), including lost replies, refused orders and restarts. It has **not** yet traded on a real Exness account.

**Releasing:** change `VERSION`, push to `main` and wait for "Build all apps". Then push the same commit to the `release` branch, or run the "Release" workflow.
