**Four trades. Four baskets. One robot.** QuadBasket starts in practice mode: real currency prices, pretend money, no sign-up.

## New in 1.5.0

- **New Tools tab** for crypto, forex and gold traders: find Solana tokens, check a token for traps, look up what a public wallet holds, paper trade with $1,000 of pretend money, practise on old charts candle by candle, work out your trade size, and keep a journal you can export.
- **Tools never place real orders**, use no wallet and no keys, and the robot does not use them.
- **Token labels are REJECT, INCOMPLETE or RESEARCH ONLY.** None of them means buy.
- Replay moved into Tools (Robot replay).
- The guide has new how-to chapters and a seven-day practice plan.
- Inspired by a list of seven open-source crypto tools. Their code is not inside the app: these are our own, simpler versions on free public data. Whale and influencer buy feeds and past wallet profit rankings need a paid data key and are not included.

## New in 1.4.0

- **Each trade now aims for $4** and stops at a $10 loss.
- **Profit protection:** once a trade is $1 up, its stop loss moves to +$0.50. A sudden price jump can give less.
- **Switches off after winning:** after 2 winning trades it stays off until you switch it on. All 4 trades open together, so that is one winning round.
- All of these can be changed in Settings.
- **Test on past prices:** 86 in 100 evening rounds won, but most wins are only about +$2. Evening made +$473 (2005 to 2020) and +$90 (EURUSD 2020 to 2025). Any time lost $573 in 2020 to 2025.
- The MetaTrader 5 robot follows the same rules.

## New in 1.3.0

- **You choose the trading hours** (Settings → Trading hours): Any time, Evening, or your own hours. Ending hours never close an open trade.
- **Each trade takes $1 profit or stops at a $10 loss.** A lost round is $40, so it cancels ten won rounds.
- **No time limit** unless you set one. Trades stay open until the profit, the stop loss, or the Friday close.
- To make room for the bigger stop: risk per round is now 5% and loss per day 8%. The bot needs $800 or more.
- **In tests, trading at any time lost money from 2018 on.** The evening hours did better. Choose Evening for those.
- The MetaTrader 5 robot follows the same rules (hours in GMT).

## New in 1.2.0

- **Connect your Exness account** on phone or PC (Settings, or the card on Home). The app then trades it by itself. Start with a demo account.
- You need an account on the **Exness platform** in US dollars, and your own API key (Personal Area, API Management). MT4 and MT5 accounts do not work this way.
- Real-money accounts stay locked until you type GO LIVE.
- **MetaTrader 5** has its own screen with step-by-step help, and works with Exness market names.
- **Gold (XAUUSD)** can be switched on in the app and in the robot. It is off to start with. In a replay of 330 days it made +$16 on $1,000 over only 20 rounds, too few to trust.
- Guide has a new chapter on connecting Exness.

## Which file do I need?

| Device | File |
|---|---|
| **Android phone** | `…-android.apk` |
| **Windows PC** | `…-windows-setup.exe`, or `…-windows-portable.exe` to run without installing |
| **iPhone, iPad** | `…-ios-unsigned.ipa`, signed with your own Apple ID through [Sideloadly](https://sideloadly.io) |
| **MetaTrader 5 by hand** | `QuadBasket.mq5` (source) or `QuadBasket.ex5` (ready compiled) |
| **Never traded before?** | `QuadBasket-Guide.pdf`, every step and every word explained |

**Android:** open the APK, allow installs from your browser when asked, tap Install. If Play Protect asks, choose Install anyway.
**Windows:** if you see "Windows protected your PC", click More info, then Run anyway. The app has no paid certificate.
**iPhone:** with a free Apple ID the app must be refreshed every 7 days.

## Please read this

- The robot does not win every time. In tests the evening hours made money (86% of rounds won); trading at any time lost money from 2018 on. One lost round takes back ten won ones.
- Real money can be lost. Use a demo account for at least 3 months first.
- The Exness connection was tested against a stand-in server, **not on a real Exness account**. Use a demo account and check it in Exness yourself.
- The bot runs on your device: keep it on and online. On iPhone the app must stay open on screen.
- On a test Windows computer, Start bot opened a real MetaTrader 5 with the robot loaded. The MetaTrader robot has not yet traded on a broker account either. Check the first round yourself.
- This is a learning tool, not financial advice.
