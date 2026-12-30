/** The beginner's guide. The app's Guide tab and the PDF (scripts/guide.mjs) are both made from this one text. */
export type Block =
  | { p: string }
  | { h: string }
  | { steps: string[] }
  | { list: string[] }
  | { terms: [string, string][] }
  | { note: string; tone?: 'warn' | 'good' }
  | { table: { head: string[]; rows: string[][] } }
  | { shot: string; alt: string };
export interface Chapter { id: string; title: string; blurb: string; blocks: Block[] }

export const LINKS = {
  releases: 'https://github.com/Gabby-Css/QuadBasket/releases/latest',
  repo: 'https://github.com/Gabby-Css/QuadBasket',
  help: 'https://github.com/Gabby-Css/QuadBasket/issues',
};

export const GUIDE: Chapter[] = [
  {
    id: 'what', title: 'What this app is', blurb: 'The idea in one minute',
    blocks: [
      { p: 'QuadBasket is a **practice trading robot**. It watches real currency prices and trades pretend money by itself, and needs only the internet. It starts with pretend money. If you choose to, you can connect your own Exness account and it trades that too, or run the same robot inside MetaTrader 5 on a Windows computer. The app never holds your money and cannot withdraw it.' },
      { p: 'Picture **4 empty baskets**. The robot opens 4 trades at the same moment, one for each basket. We call that **one round**. Each basket slowly fills up to $4. When they are full, the robot cashes out, empties the baskets and switches off until you switch it on again.' },
      { shot: 'home', alt: 'The Home screen with four baskets filling up' },
      { note: 'Some rounds lose. That is normal. Each trade stops at a $10 loss, so a lost round is $40. Most wins are only about $2, so one lost round can take back twenty of them. No robot wins every time, and anyone who promises that is not telling you the truth.', tone: 'warn' },
    ],
  },
  {
    id: 'words', title: 'Words you will see', blurb: 'Trading words in plain English',
    blocks: [
      { p: 'You do not need to learn these by heart. Come back here when a word confuses you.' },
      { terms: [
        ['Currency pair', 'Two kinds of money compared. GBPUSD tells you how many US dollars one British pound costs. If it moves from 1.2700 to 1.2710, the pound became more expensive.'],
        ['Buy', 'You expect the price to go up. You win if it does.'],
        ['Sell', 'You expect the price to go down. You win if it does.'],
        ['Trade', 'One buy or one sell that is still running, until it is closed.'],
        ['Round', '4 trades opened together. This is how the robot always works.'],
        ['Pip', 'The small step that prices move in: 0.0001. From 1.2700 to 1.2701 is one pip.'],
        ['Spread', 'The broker’s cut. You always buy a little higher than you can sell, so every trade starts slightly below zero.'],
        ['Lot', 'The size of a trade. 0.01 lot is the smallest usual size. With it, one pip on GBPUSD is worth about 10 cents.'],
        ['Cash out', 'Close the trades and keep the profit.'],
        ['Stop loss', 'The most one trade may lose before it is closed.'],
        ['Demo account', 'An account at a broker with pretend money. Good for learning.'],
      ] },
    ],
  },
  {
    id: 'install', title: 'Install it', blurb: 'Android, iPhone and Windows',
    blocks: [
      { h: 'Android phone' },
      { steps: [
        'On the phone, open this page: **github.com/Gabby-Css/QuadBasket/releases**',
        'Under the newest version, tap the file that ends in **android.apk**. Wait for the download to finish.',
        'Tap the downloaded file.',
        'If the phone says it may not install apps from here, tap **Settings**, switch on **Allow from this source**, then go back.',
        'Tap **Install**. If Play Protect asks, tap **More details**, then **Install anyway**. It asks because the app does not come from the Play Store.',
        'Tap **Open**.',
      ] },
      { h: 'iPhone or iPad' },
      { p: 'Apple only allows apps from its own store, so installing takes a computer. You need the file that ends in **ios-unsigned.ipa** and the free program **Sideloadly** (sideloadly.io).' },
      { steps: [
        'On a computer, install Sideloadly and download the .ipa file from the releases page.',
        'Connect the iPhone with a cable and tap **Trust** on the phone.',
        'Drag the .ipa file into Sideloadly, enter your Apple ID there and click **Start**.',
        'On the iPhone: **Settings → General → VPN & Device Management**, tap your Apple ID, then **Trust**.',
        'On iOS 16 or newer, also switch on **Settings → Privacy & Security → Developer Mode** and restart the phone.',
        'Open QuadBasket. With a free Apple ID, repeat this every 7 days.',
      ] },
      { h: 'Windows computer' },
      { steps: [
        'Open **github.com/Gabby-Css/QuadBasket/releases** and click the file that ends in **windows-setup.exe**.',
        'Open the downloaded file. If a blue box says **Windows protected your PC**, click **More info**, then **Run anyway**. It appears because the app has no paid certificate.',
        'Read the short notice and click **I Agree**. Leave **Only for me** chosen and click **Next**, then **Next** again.',
        'On the **Options** page tick what you want: an icon on the desktop, and opening when Windows starts. Click **Install**.',
        'Leave **Run QuadBasket** ticked and click **Finish**.',
      ] },
    ],
  },
  {
    id: 'start', title: 'Your first 5 minutes', blurb: 'From first tap to a running robot',
    blocks: [
      { steps: [
        'Open the app and read the two short welcome screens.',
        'Choose how much practice money to start with. **$1,000** is a good choice.',
        'Tick the box and tap **Start practising**.',
        'Look at the top of the screen. When it says **Live**, real prices are coming in.',
        'That is all. The robot is on. You do not have to press buy or sell, ever.',
        'Do not want to wait? Open **Tools**, then **Robot replay**, choose **60 days** and tap **Replay**. You will see right away what the robot would have done.',
      ] },
      { shot: 'welcome', alt: 'Choosing the practice money on the welcome screen' },
    ],
  },
  {
    id: 'home', title: 'Read the Home screen', blurb: 'What every part means',
    blocks: [
      { list: [
        '**Practice balance:** your pretend money right now. The line below shows today and all time.',
        '**Bot switch:** on means it may open new rounds. If you switch it off while a round is open, that round still finishes by itself.',
        '**The 4 baskets:** each one is a trade. Green rising means profit. Red means that trade is below zero for now.',
        '**The big number under the baskets:** the profit of the whole round, and the target it is heading for.',
        '**Close now:** ends the round at once, whatever the profit or loss is.',
        '**The broker card:** opens your broker screen. Once an account is connected it shows its balance and what the bot is doing there.',
        '**Markets:** the currency pairs being watched, with the price, the last hour as a small line, and what the robot is waiting for. Tap one to open its chart.',
      ] },
      { shot: 'idle', alt: 'Empty baskets: the robot is waiting for the market window' },
    ],
  },
  {
    id: 'chart', title: 'The chart', blurb: 'Watch prices live, like on TradingView',
    blocks: [
      { p: 'On the Home screen tap a market, for example **GBPUSD**. The chart opens. The newest price is at the right and it moves by itself.' },
      { list: [
        '**Candles:** each one shows one slice of time. Green means the price ended higher than it began, red means lower.',
        '**1m, 5m, 1h:** how much time one candle covers. The robot decides on 5 minute candles.',
        '**Gold and blue lines:** the average price over the last 50 and 200 candles. They show which way the market leans.',
        '**RSI:** the small line underneath. Below 30 means the price just fell sharply, above 70 means it just rose sharply.',
        '**Dashed lines (only while a round is open):** where it started, where it cashes out, and where it gives up.',
        '**Arrows:** where earlier rounds began and ended.',
      ] },
      { shot: 'chart', alt: 'The chart with an open round' },
    ],
  },
  {
    id: 'round', title: 'One round, step by step', blurb: 'An example with real numbers',
    blocks: [
      { steps: [
        'The pound has been rising all day. The robot notes: **trend is up**.',
        'Suddenly the price drops quickly. The robot thinks: **a dip in a rising market**, and buys. It opens 4 trades of 0.01 lot at 1.2701.',
        'Every basket starts at about **−$0.13**. That is the spread, the broker’s cut.',
        'The price climbs. At 1.2706 each trade is about 40 cents up.',
        'At 1.2711 each trade is **$1** up. The robot moves every stop loss into profit, so a trade that turns back ends near **+$0.50**.',
        'At 1.2741 each trade has earned **$4**. The robot cashes out: **+$16** for the round, and switches off.',
        'If the price had fallen before ever being $1 up, each trade would stop at **−$10**: **−$40** for the round.',
        'Until then the trades stay open, for hours or days. Only the weekend closes them early, on Friday evening.',
      ] },
      { note: 'When the market is falling, the robot does the opposite: it waits for a sudden jump up and sells.' },
    ],
  },
  {
    id: 'when', title: 'When it trades', blurb: 'Why it is quiet most of the time',
    blocks: [
      { p: 'You choose the hours in **Settings → Trading hours**: **Any time**, the calm New York **Evening** (7:00 to 9:55 pm in Ghana, an hour earlier in the American summer), or **My hours** from and until. When your hours end, open trades are **not** closed. They stay until their profit or stop loss.' },
      { p: 'Any time means Monday to Friday, except about two hours when the trading day changes, because the broker’s cut is several times bigger then. On Fridays no new round opens after 8:00 pm Ghana time. The robot still waits for a sharp dip, so days without a round are normal.' },
      { note: 'There is a Non-stop mode in Settings that trades all the time. It is fun to watch, but it lost money in our tests of the earlier $1 target. Use it only to see how the baskets work.', tone: 'warn' },
    ],
  },
  {
    id: 'replay', title: 'Replay the past', blurb: 'See months of trading in a minute',
    blocks: [
      { steps: [
        'Open the **Tools** tab, then tap **Robot replay**.',
        'Choose 7, 30, 60 or 180 days. The first 180 day replay takes several minutes, because the price server hands out old prices slowly.',
        'Tap **Replay**. The app downloads the real past prices and lets the robot trade them on a separate practice account. Your own balance does not change.',
        'Look at the line. It shows how the money would have grown or shrunk.',
        'Change something in Settings, for example the target, and replay again to compare.',
      ] },
      { shot: 'replay', alt: 'The result of a 60 day replay' },
      { note: 'A good replay does not promise a good future. Settings that look perfect on the past often fail on new days.', tone: 'warn' },
    ],
  },
  {
    id: 'settings', title: 'Settings, simply', blurb: 'What to change and what to leave alone',
    blocks: [
      { table: { head: ['Setting', 'What it does', 'Beginner tip'], rows: [
        ['Trading hours', 'When new rounds may open. Open trades are not affected.', 'Your choice'],
        ['When to open', 'Smart waits for a good moment. Non-stop is always in.', 'Keep Smart'],
        ['Cash out on', 'Each trade: every basket must reach the target. All together: the 4 trades added up must reach it.', 'Keep Each trade'],
        ['Take profit', 'Each trade is cashed out at this profit.', '$4'],
        ['Protect profit', 'Once a trade is this far up, its stop loss moves into profit.', '$1'],
        ['Profit the stop keeps', 'Where the moved stop loss sits. A sudden price jump can give less.', '$0.50'],
        ['Switch off after wins', 'Then it waits for you to switch it on. 4 trades open together, so 2 means one winning round.', '2'],
        ['Stop loss', 'Each trade is closed at this loss. 4 trades, so a lost round is 4 times this.', '$10'],
        ['Trade size', 'How fast the baskets fill. Bigger trades also pay a bigger spread.', '0.01'],
        ['Markets', 'Which currency pairs to watch, and gold (XAUUSD).', 'The first three'],
        ['Safety limits', 'They stop the robot after a bad day or a long losing run.', 'Leave them on'],
      ] } },
      { note: '**Gold (XAUUSD)** is off to start with. Its price moves much faster than the currencies. To try it, switch it on under Markets and keep **Cash out on: Each trade**, because with All together the spread is too large for a small target.' },
      { p: 'Changed too much? Tap **Back to the standard settings** and everything is as it was.' },
      { shot: 'settings', alt: 'The Settings screen' },
    ],
  },
  {
    id: 'away', title: 'When the app is closed', blurb: 'Phone off, no internet, battery',
    blocks: [
      { p: 'You can close the app. When you open it again, it downloads the minutes it missed and works out what the robot did in that time. This works for up to 30 days. You will see a card that says **While you were away**.' },
      { list: [
        '**Android:** switch on **Settings → Keep running with the screen off** if you want alerts the moment something happens. A small silent notice stays in your notification bar.',
        '**Windows:** with the same switch on, closing the window leaves the robot running next to the clock.',
        '**iPhone:** Apple does not allow apps like this to run in the background. It catches up when you open it.',
        '**Mobile data:** about 11 MB on a trading evening. While the app is in the background with nothing to do, it disconnects to save data and battery.',
      ] },
    ],
  },
  {
    id: 'exness', title: 'Connect your Exness account', blurb: 'The robot trades it from your phone or PC',
    blocks: [
      { p: 'The app can trade an Exness account by itself, with no MetaTrader and no computer. **Start with a demo account.**' },
      { note: 'You need an account on the **Exness platform**, in US dollars, and a verified Exness profile. MT4 and MT5 accounts do not work this way: for MT5 see the next chapter.', tone: 'warn' },
      { steps: [
        'In your Exness Personal Area, create a **demo** account on the **Exness platform**, in USD, with **$1,000** or more.',
        'Open **API Management** and choose **Create API key**.',
        'Set Trading to **Full access** and pick that demo account.',
        'Copy the **API key** (starts with exnsk-), the **private key** (shown once) and **DNS Hostname (Main)**.',
        'In QuadBasket tap **Connect your broker**, paste them with your account number and tap **Connect**.',
        'Check the **DEMO** label and your balance, then switch on **Trade by itself**.',
      ] },
      { shot: 'exness', alt: 'A demo account with trades open' },
      { h: 'What happens then' },
      { list: [
        'The robot waits for the same signal as in practice, then opens **4 trades** on your account. Each has its **stop loss and take profit at Exness**.',
        'When a trade is $1 up, the app moves its stop loss into profit at Exness. **The app must be running at that moment.** Once moved, the stop stays at Exness.',
        '**Keep the app running and the device online.** On iPhone it must stay open on screen. If the app stops, the stop loss and take profit still work, but a time limit you set and the Friday close do not.',
        '**Close now** ends a round at once.',
        'After a winning round, trading switches off. Switch **Trade by itself** on again when you want more.',
        'Your **private key** is kept in the protected storage of your device and is sent to nobody. Guard it like a password. If the device is lost, delete the key under API Management.',
        'Connect **one device only**, and do not run the MetaTrader robot on the same account.',
      ] },
      { note: 'On a real-money account nothing is opened until you type **GO LIVE**. Please read “Before you think about real money” first.', tone: 'warn' },
    ],
  },
  {
    id: 'mt5', title: 'Trade through MetaTrader 5', blurb: 'Windows and the Start bot button',
    blocks: [
      { p: 'MetaTrader 5 (MT5) is a free program that many brokers use. QuadBasket can put the same robot inside it and start it for you. **Start with a demo account**: it has pretend money but behaves like the real thing.' },
      { note: 'This needs a Windows computer that stays switched on and online. A phone alone cannot trade on your account.', tone: 'warn' },
      { steps: [
        'Get MetaTrader 5 from your broker’s website, or from metatrader5.com, install it and open it once.',
        'In MT5 click **File → Open an Account**, choose your broker and pick a **demo account**. Choose the type called **Hedge** or **Hedging**, with **$1,000** or more. Let MT5 save the password.',
        '**Close MetaTrader 5** completely.',
        'Open QuadBasket on the computer. Go to **Settings → MetaTrader 5**.',
        'Type the market name exactly as your broker shows it. Usually **GBPUSD**; some add letters. At Exness a Standard account uses **GBPUSDm**.',
        'Press **Start bot** and confirm. MT5 opens with the robot already on a chart and automatic trading switched on.',
        'Wait a minute. QuadBasket shows your account with a **DEMO** or **REAL** label, the balance and what the robot is waiting for.',
      ] },
      { shot: 'account', alt: 'A demo account with a round running' },
      { h: 'While it runs' },
      { list: [
        '**The robot lives inside MetaTrader.** Closing QuadBasket does not stop it. Closing MetaTrader does.',
        '**Pause** stops new rounds. **Close now** ends the open round at once, whatever the profit or loss is.',
        'After a winning round the robot pauses itself. Press **Resume** when you want more.',
        '**If the computer turns off,** no new rounds start. Trades already open keep their safety stop at the broker.',
        '**On your phone** use the MetaTrader 5 mobile app to see the trades.',
        '**To run without your computer,** MetaTrader rents a small online server (right-click your account → Register a Virtual Server). It costs money, and the Windows app cannot show a robot that runs there.',
        '**Your password** stays inside MetaTrader. QuadBasket never asks for it. Do not type it anywhere else.',
      ] },
      { h: 'If Start bot does not work: by hand' },
      { steps: [
        'On the **MetaTrader 5** screen choose **Start it by hand instead** and press **Add robot to MetaTrader**.',
        'Open MT5. In the menu click **View → Navigator**. Right-click **Expert Advisors** and choose **Refresh**.',
        'Open a **GBPUSD** chart and drag **QuadBasket** onto it. Tick **Allow Algo Trading** and click **OK**.',
        'Click the **Algo Trading** button at the top so that it turns green.',
      ] },
      { note: 'The robot places no trades on a real-money account until you type GO LIVE in its settings inside MetaTrader. Please read the next chapter before you ever do that.', tone: 'warn' },
    ],
  },
  {
    id: 'tools', title: 'Tools: research and practice', blurb: 'Check tokens, paper trade, train your eye',
    blocks: [
      { p: 'The **Tools** tab is for learning before you risk anything. **Nothing in it places a real order, and the robot does not use it.** It needs the internet.' },
      { table: { head: ['Tool', 'What it is for'], rows: [
        ['Find tokens', 'Solana tokens that are trending or brand new'],
        ['Check a token', 'Looks for common traps and labels the token'],
        ['Look up a wallet', 'What a public address holds right now'],
        ['Journal', 'Your saved checks. Export them to a spreadsheet'],
        ['Paper trading', 'Buy and sell real tokens with $1,000 of pretend money'],
        ['Chart trainer', 'Old price charts for gold, forex and tokens, one candle at a time'],
        ['Robot replay', 'The robot trading past forex prices'],
        ['Trade size', 'How big a trade can be for the risk you choose'],
      ] } },
      { shot: 'tools', alt: 'The Tools tab' },
      { note: 'Never type a seed phrase or private key into this app or anywhere else. The wallet tool only needs a public address.', tone: 'warn' },
    ],
  },
  {
    id: 'crypto', title: 'For crypto traders', blurb: 'Check first, practise second',
    blocks: [
      { steps: [
        'Open **Find tokens** and tap one, or paste its address into **Check a token**. Copy the address itself, because fake tokens often use a real name.',
        'Read the label. **REJECT** means a serious problem was found. **INCOMPLETE** means something important is unknown. **RESEARCH ONLY** means these checks found no serious problem. None of them means buy.',
        'Read every line under Problems, Unknown and Read carefully.',
        'Write a short note and tap **Save to journal**.',
        'If you want to test your idea, tap **Practice trade** and buy with pretend money. Write why before you buy.',
        'Look again after an hour and after a day. Sell, then read your own reason again.',
        'For a second opinion, tap **Copy AI question** and paste it into Grok, Claude or another AI chat. It can explain the figures. It cannot tell you the future.',
      ] },
      { shot: 'check', alt: 'The result of checking a token' },
      { h: 'What the words mean' },
      { terms: [
        ['Mint authority', 'Someone can still print more tokens, which can make yours worth much less.'],
        ['Freeze authority', 'Someone can lock your tokens so you cannot sell.'],
        ['Liquidity', 'The money sitting in the pool. If it is small, selling can be impossible.'],
        ['Top holder', 'The biggest owner. If one person holds a lot, one sale can crash the price.'],
        ['Price impact', 'How much your own order moves the price against you.'],
      ] },
      { note: 'Most memecoins lose nearly all their value. A clean report does not stop a creator or a group of holders from selling on you.', tone: 'warn' },
    ],
  },
  {
    id: 'forex', title: 'For forex and gold traders', blurb: 'Train your eye and size your trades',
    blocks: [
      { steps: [
        'Open **Chart trainer**, choose Gold or a currency pair and tap **Start**.',
        'Decide your rule before you look further. For example: buy only after a pullback in a rising market.',
        'Tap **Next candle** until your rule appears, then **Buy** or **Sell**. The stop and target are set for you.',
        'Move forward until the trade ends. Your result is shown in R: 1R is what you risked.',
        'Do at least 100 trades before you judge a rule. Ten lucky trades prove nothing.',
        'Before a real trade, open **Trade size** and enter your account size, the risk you accept and your stop distance.',
      ] },
      { shot: 'train', alt: 'The chart trainer with an open trade' },
      { table: { head: ['Habit', 'Why it matters'], rows: [
        ['Risk 1% or less on one trade', 'Ten losses in a row then cost about 10%, which you can recover from'],
        ['Decide the stop before you enter', 'Moving it further away turns small losses into big ones'],
        ['Count spread and slippage', 'A rule that only just works without costs loses with them'],
        ['Keep a journal', 'You learn which of your reasons actually work'],
      ] } },
    ],
  },
  {
    id: 'week', title: 'Seven days of practice', blurb: 'A short plan before any real money',
    blocks: [
      { table: { head: ['Day', 'Do this'], rows: [
        ['1', 'Check five different tokens and save each one to the journal'],
        ['2', 'Check them again. Note what changed and where each figure came from'],
        ['3', 'Find tokens with missing or worrying figures and say why you would leave them'],
        ['4', 'Do 30 trades in the Chart trainer without changing your rule'],
        ['5', 'Paper trade three ideas and write the reason before each one'],
        ['6', 'Try bigger orders and thin markets to see what costs do to you'],
        ['7', 'Export the journal. Add up wins, losses and your worst losing run, honestly'],
      ] } },
      { note: 'If the week ends with a loss, that is a useful result. It cost you nothing.', tone: 'good' },
    ],
  },
  {
    id: 'real', title: 'Before you think about real money', blurb: 'The honest part',
    blocks: [
      { p: 'This robot was tested on more than 15 years of real prices with 0.01 lot, including the spread and estimated overnight fees.' },
      { table: { head: ['Test', 'Rounds', 'Won', 'Result'], rows: [
        ['Evening, 3 markets, 2005 to May 2020', '555', '86%', '+$473'],
        ['Evening, EURUSD, May 2020 to 2025', '72', '86%', '+$90'],
        ['Any time, 3 markets, 2005 to May 2020', '3,727', '88%', '+$638'],
        ['Any time, EURUSD, May 2020 to 2025', '520', '82%', '−$573'],
      ] } },
      { p: 'The **evening hours** made money in both periods. **Any time** won most rounds too, but from May 2020 to 2025 it **lost money**. **Most wins are small:** about 3 rounds in 4 end near +$2, because the price turns back to the moved stop. Only about 1 in 9 reaches the full +$16. One lost round can be −$40. A good past does not promise a good future. None of this is a way to earn a living.' },
      { list: [
        'Practise for at least 100 rounds or several months first.',
        'Never trade with money you need for food, rent, school or medicine.',
        'Never borrow money to trade.',
        'Never give anyone your trading password, and never pay someone who promises a fixed profit. That is how most trading scams work.',
        'This guide explains a tool. It is not financial advice.',
      ] },
    ],
  },
  {
    id: 'fix', title: 'Something is wrong', blurb: 'Quick answers',
    blocks: [
      { terms: [
        ['It says Offline', 'Check your internet. Some school and office networks block trading prices. Try mobile data.'],
        ['Nothing happens for days', 'Normal. Read “When it trades”. Try Replay to see the robot at work.'],
        ['It says Closed for the weekend', 'Currency markets sleep from Friday night to Sunday night.'],
        ['It says Daily limit hit', 'The robot lost enough for one day and stops until tomorrow. This protects the balance.'],
        ['The bot locked itself', 'The balance fell 10% from its best. Look at the Rounds tab, then tap Unlock on the Home screen if you want to go on.'],
        ['It says Switched off after winning', 'Normal. It won, so it waits for you. Switch it on again, or change **Settings → Switch off after winning trades**.'],
        ['It says Balance too small', 'One lost round would cost more than 5% of the balance. With a $10 stop loss you need $800 or more.'],
        ['I want to start over', 'Settings → Start a new practice account.'],
        ['Start bot says close MetaTrader', 'Close every MetaTrader window, then press Start bot again. A second copy would ignore the robot.'],
        ['The account does not appear', 'Check that MT5 is logged in (bottom right shows a speed, not “No connection”) and that the market name matches your broker’s.'],
        ['It says Algo Trading is off', 'In MT5 click the Algo Trading button at the top so that it turns green.'],
        ['It says Needs a HEDGING account', 'Open a new demo account in MT5 and choose the Hedge type.'],
      ] },
    ],
  },
];
