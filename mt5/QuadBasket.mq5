//+------------------------------------------------------------------+
//|  QuadBasket.mq5                                                  |
//|  Opens 4 trades as one round, cashes out at the profit target,   |
//|  then waits for the next setup and goes again.                   |
//|                                                                  |
//|  SETUP: MetaTrader 5 on a computer, HEDGING account.             |
//|  Starts on DEMO only. See "Real money" in the inputs.            |
//|                                                                  |
//|  No robot wins every round. A losing round is normal and is      |
//|  capped by "Stop loss": each of the 4 trades has its own.        |
//|  Never remove it. With the standard values one lost round        |
//|  (4 x 10) takes back 10 won rounds (4 x 1).                      |
//+------------------------------------------------------------------+
#property copyright "QuadBasket"
#property version   "1.00"
#property description "4 trades per round. Cash out at target. Restart. Loss limits built in."

#include <Trade/Trade.mqh>

#define LEGS  4      // trades per round
#define SLOTS 8      // room to remember extra trades if something goes wrong

enum ENUM_CASHOUT
  {
   CASH_EACH  = 0,   // target on EACH trade (tested best)
   CASH_TOTAL = 1    // target on all 4 trades TOGETHER
  };

enum ENUM_ENTRY
  {
   ENTRY_SMART   = 0, // Smart: wait for a good setup
   ENTRY_NONSTOP = 1  // Non-stop: open again at once (LOST money in tests)
  };

enum ENUM_HOURS
  {
   HOURS_ANY     = 0, // Any time
   HOURS_EVENING = 1, // New York evening (times below)
   HOURS_MINE    = 2  // My own hours (From and To below)
  };

enum ENUM_STATE
  {
   ST_IDLE    = 0,
   ST_OPENING = 1,
   ST_LIVE    = 2,
   ST_CLOSING = 3
  };

input group "1. The round"
input double          InpLot            = 0.01;        // Lot size of each trade
input ENUM_CASHOUT    InpCashMode       = CASH_EACH;   // Cash out when profit reaches the target on
input double          InpTarget         = 4.00;        // Profit target (account money)
input double          InpStopLoss       = 10.00;       // Stop loss of EACH trade (account money)
input int             InpMaxMinutes     = 0;           // Close a round after this many minutes (0 = never)
input double          InpLockAt         = 1.00;        // Each trade: once this far up, move the stop into profit (0 = never)
input double          InpLockTo         = 0.50;        // Each trade: the profit the moved stop keeps
input int             InpStopAfterWins  = 2;           // Switch off after this many winning trades (0 = never; use 0 to back-test)

input group "2. Trading hours (only for opening new rounds)"
input ENUM_HOURS      InpHours          = HOURS_ANY;   // When may the robot open rounds?
input int             InpFromHour       = 8;           // My hours: from, GMT (0-23)
input int             InpToHour         = 22;          // My hours: to, GMT (0-23, same as From = all day)
input int             InpFromNY         = 1400;        // New York evening: from, New York time (HHMM)
input int             InpToNY           = 1655;        // New York evening: to, New York time (HHMM)
input int             InpServerMinusNY  = -1;          // Broker clock minus New York, hours (-1 = automatic)

input group "3. The strategy"
input ENUM_ENTRY      InpEntry          = ENTRY_SMART; // When to open a round
input ENUM_TIMEFRAMES InpTF             = PERIOD_M5;   // Chart timeframe used for signals
input int             InpFastEMA        = 50;          // Fast trend average
input int             InpSlowEMA        = 200;         // Slow trend average
input int             InpRSI            = 14;          // RSI period
input double          InpRSILevel       = 30.0;        // Buy dip below this RSI (sell above 100 minus this)

input group "4. Safety"
input double          InpMaxSpreadPips  = 2.0;         // Skip when the spread is wider than this (pips)
input double          InpMaxSpreadGold  = 4.0;         // Same limit for gold (XAUUSD), where 1 pip = $0.10
input double          InpMaxRiskPct     = 5.0;         // A round (4 stop losses) may risk this % of balance
input double          InpDayLossPct     = 8.0;         // Stop for the day after losing this % of balance
input int             InpDayLossRounds  = 2;           // Stop for the day after this many losing rounds
input double          InpMaxDropPct     = 10.0;        // Lock the bot after dropping this % from its best
input int             InpPauseAfterLoss = 60;          // Pause after a losing round (minutes)
input string          InpRealMoney      = "";          // Real money: type GO LIVE to unlock

input group "5. Other"
input long            InpMagic          = 440011;      // Bot ID (keep it different from other robots)
input bool            InpPhoneAlerts    = false;       // Send each result to the MT5 phone app
input bool            InpPanel          = true;        // Show the panel on the chart
input bool            InpWindowsApp     = true;        // Show this robot in the QuadBasket Windows app

//--- globals
CTrade     g_trade;
int        g_hFast = INVALID_HANDLE;
int        g_hSlow = INVALID_HANDLE;
int        g_hRSI  = INVALID_HANDLE;
string     g_key;                 // prefix of the saved values
double     g_pip;

ENUM_STATE g_state = ST_IDLE;
int        g_dir   = 0;           // +1 buy round, -1 sell round
datetime   g_start = 0;           // when the round opened
ulong      g_id[SLOTS];           // position ids of the round
double     g_comm[SLOTS];         // round-trip commission per trade (negative or zero)
bool       g_commKnown[SLOTS];
string     g_reason = "";         // why the round is being closed

ulong      g_live[];              // tickets open right now
double     g_net = 0.0;           // round profit right now, costs included

int        g_rounds = 0, g_wins = 0;
double     g_total = 0.0, g_peak = 0.0, g_base = 0.0;
double     g_dayPL = 0.0;
int        g_dayLosses = 0;
long       g_day = 0;
datetime   g_pauseUntil = 0;
bool       g_locked = false, g_paused = false;
bool       g_kept[SLOTS];          // this trade has been far enough up: it must not end below the kept profit
int        g_winTrades = 0;        // winning trades since the robot was last switched on
bool       g_autoStop = false;     // it switched itself off after winning

datetime   g_doneBar = 0;         // signal candle already handled
ulong      g_nextTry = 0;         // earliest time for the next close attempt (ms)
ulong      g_waitHistory = 0;     // when we started waiting for the closing records
string     g_status = "Starting";
bool       g_busy = false;
bool       g_ready = false;       // account data has arrived and the setup checks passed
string     g_fatal = "";          // a problem only the user can fix
ulong      g_openSince = 0;       // when the 4 orders were sent (ms)
int        g_gap = 7;             // broker clock minus New York, hours
datetime   g_gapHour = 0;         // last time the clock gap was checked

//+------------------------------------------------------------------+
//| Small helpers                                                    |
//+------------------------------------------------------------------+
string Money(const double v)
  {
   return (v < 0 ? "-" : "") + DoubleToString(MathAbs(v), 2) + " " + AccountInfoString(ACCOUNT_CURRENCY);
  }

double RoundTarget()
  {
   return InpCashMode == CASH_EACH ? InpTarget * LEGS : InpTarget;
  }

//--- what a round loses when all 4 trades hit their stop loss
double RoundMaxLoss()
  {
   return InpStopLoss * LEGS;
  }

bool IsGold()
  {
   return StringFind(_Symbol, "XAU") == 0 || StringFind(_Symbol, "GOLD") == 0;
  }

double SpreadPips()
  {
   return (SymbolInfoDouble(_Symbol, SYMBOL_ASK) - SymbolInfoDouble(_Symbol, SYMBOL_BID)) / g_pip;
  }

double ToTick(const double price, const int side)   // side: +1 round up, -1 round down
  {
   double tick = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(tick <= 0.0)
      tick = _Point;
   double n = price / tick;
   n = (side > 0) ? MathCeil(n - 1e-6) : MathFloor(n + 1e-6);
   return NormalizeDouble(n * tick, _Digits);
  }

//--- account money earned by 1.00 lot when price moves by 1.0 its way
double MoneyPerLot(const int dir)
  {
   double price = SymbolInfoDouble(_Symbol, dir > 0 ? SYMBOL_ASK : SYMBOL_BID);
   double step  = 1000 * _Point;
   double profit = 0.0;
   ENUM_ORDER_TYPE type = dir > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   if(price > step && OrderCalcProfit(type, _Symbol, 1.0, price, price + dir * step, profit) && profit > 0.0)
      return profit / step;
   double tv = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
   double ts = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   return ts > 0.0 ? tv / ts : 0.0;
  }

bool InTester()
  {
   return (bool)MQLInfoInteger(MQL_TESTER);
  }

bool IsOnline()
  {
   return InTester() || (bool)TerminalInfoInteger(TERMINAL_CONNECTED);
  }

//--- The forex week opens on Sunday 17:00 and closes on Friday 17:00 New York time. The candles
//    around the last weekend tell us how far the broker clock is from New York. This works the
//    same live and in the tester, follows daylight saving, and ignores the PC clock.
void FindClockGap()
  {
   if(InpServerMinusNY >= 0)
     {
      g_gap = InpServerMinusNY;
      return;
     }
   datetime hour = (datetime)((long)TimeCurrent() / 3600 * 3600);
   if(hour == g_gapHour)
      return;
   datetime t[];
   int n = CopyTime(_Symbol, PERIOD_H1, 0, 500, t);
   if(n < 2)
      return;
   g_gapHour = hour;
   g_gap = 7;                                         // the usual broker clock, if nothing better is found
   for(int i = n - 1; i > 0; i--)
     {
      if((long)t[i] - (long)t[i - 1] < 36 * 3600)
         continue;
      long day    = (long)t[i] / 86400;
      long dayEnd = (long)t[i - 1] / 86400;
      int  dow    = (int)((day + 4) % 7);             // 0 = Sunday
      int  dowEnd = (int)((dayEnd + 4) % 7);
      if(dow > 1 || dowEnd < 5)
         continue;                                    // a holiday, not a normal weekend
      //--- first candle: Sunday 17:00 New York. Last candle: Friday 16:00 New York.
      long first = (long)t[i] - ((day - dow) * 86400 + 17 * 3600);
      long last  = (long)t[i - 1] - ((dayEnd - dowEnd + 5) * 86400 + 16 * 3600);
      if(first < 0 || last < 0 || first > 14 * 3600 || MathAbs((double)(first / 3600 - last / 3600)) > 1.0)
         continue;                                    // stray weekend quotes or an early close
      g_gap = (int)(first / 3600);
      return;
     }
  }

datetime NYTime()
  {
   return TimeCurrent() - g_gap * 3600;
  }

int HHMM(const datetime t)
  {
   MqlDateTime s;
   TimeToStruct(t, s);
   return s.hour * 100 + s.min;
  }

int DayOfWeekOf(const datetime t)
  {
   MqlDateTime s;
   TimeToStruct(t, s);
   return s.day_of_week;
  }

//--- GMT is New York + 4 hours in US summer time (2nd Sunday of March to 1st Sunday of
//    November) and + 5 hours in winter. The switch is on a Sunday, while the market is closed.
datetime GMTTime()
  {
   datetime ny = NYTime();
   MqlDateTime s;
   TimeToStruct(ny, s);
   int sunday = s.day - s.day_of_week;                // date of the latest Sunday
   bool summer = (s.mon > 3 && s.mon < 11) || (s.mon == 3 && sunday >= 8) || (s.mon == 11 && sunday < 1);
   return ny + (summer ? 4 : 5) * 3600;
  }

//--- do the chosen trading hours allow a new round now? Open trades do not care.
bool InHours()
  {
   if(InpHours == HOURS_EVENING)
     {
      int hm = HHMM(NYTime());
      return hm >= InpFromNY && hm < InpToNY;
     }
   if(InpHours != HOURS_MINE || InpFromHour == InpToHour)
      return true;
   MqlDateTime s;
   TimeToStruct(GMTTime(), s);
   if(InpFromHour < InpToHour)
      return s.hour >= InpFromHour && s.hour < InpToHour;
   return s.hour >= InpFromHour || s.hour < InpToHour;  // over midnight
  }

//--- the chosen trading hours in words
string HoursText()
  {
   if(InpHours == HOURS_EVENING)
      return StringFormat("%02d:%02d-%02d:%02d New York time", InpFromNY / 100, InpFromNY % 100,
                          InpToNY / 100, InpToNY % 100);
   if(InpHours == HOURS_MINE && InpFromHour != InpToHour)
      return StringFormat("%02d:00-%02d:00 GMT", InpFromHour, InpToHour);
   return "any time";
  }

//+------------------------------------------------------------------+
//| Saved values: they survive a restart of MT5 or the computer      |
//+------------------------------------------------------------------+
void Put(const string name, const double v)
  {
   GlobalVariableSet(g_key + name, v);
  }

double Get(const string name, const double def)
  {
   return GlobalVariableCheck(g_key + name) ? GlobalVariableGet(g_key + name) : def;
  }

void Save()
  {
   if(!g_ready)
      return;
   Put("state", (double)g_state);
   Put("dir", g_dir);
   Put("start", (double)g_start);
   for(int i = 0; i < SLOTS; i++)
      Put("id" + IntegerToString(i), (double)g_id[i]);
   Put("rounds", g_rounds);
   Put("wins", g_wins);
   Put("total", g_total);
   Put("peak", g_peak);
   Put("base", g_base);
   Put("day", (double)g_day);
   Put("dayPL", g_dayPL);
   Put("dayLoss", g_dayLosses);
   Put("pause", (double)g_pauseUntil);
   Put("locked", g_locked ? 1.0 : 0.0);
   Put("paused", g_paused ? 1.0 : 0.0);
   for(int i = 0; i < SLOTS; i++)
      Put("kept" + IntegerToString(i), g_kept[i] ? 1.0 : 0.0);
   Put("winTr", g_winTrades);
   Put("autoStop", g_autoStop ? 1.0 : 0.0);
   GlobalVariablesFlush();
  }

void Load()
  {
   g_state = (ENUM_STATE)(int)Get("state", 0.0);
   g_dir   = (int)Get("dir", 0.0);
   g_start = (datetime)(long)Get("start", 0.0);
   for(int i = 0; i < SLOTS; i++)
     {
      g_id[i] = (ulong)Get("id" + IntegerToString(i), 0.0);
      g_kept[i] = Get("kept" + IntegerToString(i), 0.0) > 0.5;
      g_comm[i] = 0.0;
      g_commKnown[i] = false;
     }
   g_rounds     = (int)Get("rounds", 0.0);
   g_wins       = (int)Get("wins", 0.0);
   g_total      = Get("total", 0.0);
   g_peak       = Get("peak", 0.0);
   g_base       = Get("base", AccountInfoDouble(ACCOUNT_BALANCE));
   g_day        = (long)Get("day", 0.0);
   g_dayPL      = Get("dayPL", 0.0);
   g_dayLosses  = (int)Get("dayLoss", 0.0);
   g_pauseUntil = (datetime)(long)Get("pause", 0.0);
   g_locked     = Get("locked", 0.0) > 0.5;
   g_paused     = Get("paused", 0.0) > 0.5;
   g_winTrades  = (int)Get("winTr", 0.0);
   g_autoStop   = Get("autoStop", 0.0) > 0.5;
  }

void NewDayCheck()
  {
   long today = (long)TimeCurrent() / 86400;
   if(g_base <= 0.0)
      g_base = AccountInfoDouble(ACCOUNT_BALANCE);
   if(today > g_day)                                  // a clock that briefly steps back changes nothing
     {
      g_day = today;
      g_dayPL = 0.0;
      g_dayLosses = 0;
      Save();
     }
  }

//+------------------------------------------------------------------+
//| Positions of this bot                                            |
//+------------------------------------------------------------------+
int ScanLegs()
  {
   ArrayResize(g_live, 0);
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol || PositionGetInteger(POSITION_MAGIC) != InpMagic)
         continue;
      int n = ArraySize(g_live);
      ArrayResize(g_live, n + 1);
      g_live[n] = ticket;
     }
   return ArraySize(g_live);
  }

void ForgetLegs()
  {
   for(int i = 0; i < SLOTS; i++)
     {
      g_id[i] = 0;
      g_comm[i] = 0.0;
      g_commKnown[i] = false;
      g_kept[i] = false;
     }
  }

int LegIndex(const ulong id)
  {
   for(int i = 0; i < SLOTS; i++)
      if(id != 0 && g_id[i] == id)
         return i;
   return -1;
  }

//--- every open trade of this bot gets a slot, so its result is always counted
void TrackLegs()
  {
   bool changed = false;
   for(int k = 0; k < ArraySize(g_live); k++)
     {
      if(!PositionSelectByTicket(g_live[k]))
         continue;
      ulong id = (ulong)PositionGetInteger(POSITION_IDENTIFIER);
      if(LegIndex(id) >= 0)
         continue;
      for(int i = 0; i < SLOTS; i++)
        {
         if(g_id[i] != 0)
            continue;
         g_id[i] = id;
         g_comm[i] = 0.0;
         g_commKnown[i] = false;
         g_kept[i] = false;
         g_dir = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? 1 : -1;
         datetime opened = (datetime)PositionGetInteger(POSITION_TIME);
         if(g_start == 0 || opened < g_start)
            g_start = opened;
         changed = true;
         break;
        }
     }
   if(changed)
      Save();
  }

//--- sums the records of one position. Returns true when it is fully closed.
bool ReadHistory(const ulong id, double &pl, double &entryCost, int &reason)
  {
   pl = 0.0;
   entryCost = 0.0;
   reason = -1;
   if(!HistorySelectByPosition(id))
      return false;
   double volIn = 0.0, volOut = 0.0;
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         continue;
      double cost = HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_FEE);
      pl += HistoryDealGetDouble(deal, DEAL_PROFIT) + HistoryDealGetDouble(deal, DEAL_SWAP) + cost;
      long entry = HistoryDealGetInteger(deal, DEAL_ENTRY);
      if(entry == DEAL_ENTRY_IN)
        {
         volIn += HistoryDealGetDouble(deal, DEAL_VOLUME);
         entryCost += cost;
        }
      else
        {
         volOut += HistoryDealGetDouble(deal, DEAL_VOLUME);
         reason = (int)HistoryDealGetInteger(deal, DEAL_REASON);
        }
     }
   return volIn > 0.0 && volOut >= volIn - 1e-8;
  }

//--- commission is charged once now and once on closing, so count it twice to be safe
double LegCommission(const int leg)
  {
   if(leg < 0)
      return 0.0;
   if(!g_commKnown[leg] && g_id[leg] != 0)
     {
      double pl, cost;
      int reason;
      ReadHistory(g_id[leg], pl, cost, reason);
      if(HistoryDealsTotal() > 0)
        {
         g_comm[leg] = 2.0 * cost;
         g_commKnown[leg] = true;
        }
     }
   return g_comm[leg];
  }

//--- profit of the selected position after all costs
double SelectedNet(const int leg)
  {
   return PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP) + LegCommission(leg);
  }

//--- profit of the whole round: closed trades + open trades
double RoundNet()
  {
   double sum = 0.0;
   for(int i = 0; i < SLOTS; i++)
     {
      if(g_id[i] == 0)
         continue;
      bool open = false;
      for(int k = 0; k < ArraySize(g_live); k++)
         if(PositionSelectByTicket(g_live[k]) && (ulong)PositionGetInteger(POSITION_IDENTIFIER) == g_id[i])
           {
            sum += SelectedNet(i);
            open = true;
            break;
           }
      if(!open)
        {
         double pl, cost;
         int reason;
         if(ReadHistory(g_id[i], pl, cost, reason))
            sum += pl;
        }
     }
   return sum;
  }

//+------------------------------------------------------------------+
//| Broker-side stop loss and take profit                            |
//| They sit at the broker, so they work even if the PC goes off.    |
//+------------------------------------------------------------------+
void SyncStops()
  {
   double perLot = MoneyPerLot(g_dir);
   int n = ArraySize(g_live);
   if(perLot <= 0.0 || n == 0)
      return;
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double now = g_dir > 0 ? bid : ask;
   double gap = _Point * (double)MathMax(SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL),
                                         SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL));

   //--- average entry and costs of the open trades
   double sumOpen = 0.0, sumCost = 0.0, sumLots = 0.0;
   for(int k = 0; k < n; k++)
     {
      if(!PositionSelectByTicket(g_live[k]))
         return;
      sumLots += PositionGetDouble(POSITION_VOLUME);
      sumOpen += PositionGetDouble(POSITION_PRICE_OPEN) * PositionGetDouble(POSITION_VOLUME);
      sumCost += PositionGetDouble(POSITION_SWAP)
                 + LegCommission(LegIndex((ulong)PositionGetInteger(POSITION_IDENTIFIER)));
     }

   for(int k = 0; k < n; k++)
     {
      if(!PositionSelectByTicket(g_live[k]))
         return;
      //--- the real size of the open trades counts here, not the lot size in the settings
      double open = sumOpen / sumLots;
      double cost = sumCost;
      double per  = perLot * sumLots;
      double win  = RoundTarget();
      double lose = RoundMaxLoss();
      if(InpCashMode == CASH_EACH)
        {
         win  = InpTarget;
         lose = InpStopLoss;
         per  = perLot * PositionGetDouble(POSITION_VOLUME);
         open = PositionGetDouble(POSITION_PRICE_OPEN);
         cost = PositionGetDouble(POSITION_SWAP)
                + LegCommission(LegIndex((ulong)PositionGetInteger(POSITION_IDENTIFIER)));
        }
      double tp = ToTick(open + g_dir * (win - cost) / per, g_dir);
      double sl = ToTick(open - g_dir * (lose + cost) / per, g_dir);
      int leg = LegIndex((ulong)PositionGetInteger(POSITION_IDENTIFIER));
      if(InpCashMode == CASH_EACH && InpLockAt > 0.0 && leg >= 0 && g_kept[leg])
         sl = ToTick(open + g_dir * (InpLockTo - cost) / per, g_dir);   // in profit now

      double oldTP = PositionGetDouble(POSITION_TP);
      double oldSL = PositionGetDouble(POSITION_SL);
      //--- never send a price the broker must refuse; the tick check covers that case
      if(g_dir * (tp - now) <= gap)
         tp = oldTP;
      if(g_dir * (now - sl) <= gap)
         sl = oldSL;
      double half = 0.5 * MathMax(SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE), _Point);
      if(MathAbs(tp - oldTP) < half && MathAbs(sl - oldSL) < half)
         continue;
      //--- broker will not change anything while price is inside the freeze zone
      double frz = _Point * (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL);
      if(frz > 0.0 && ((oldTP > 0.0 && g_dir * (oldTP - now) <= frz) || (oldSL > 0.0 && g_dir * (now - oldSL) <= frz)))
         continue;
      if(!g_trade.PositionModify(g_live[k], sl, tp) || g_trade.ResultRetcode() != TRADE_RETCODE_DONE)
        {
         PrintFormat("QuadBasket: could not set stops on #%s: %s", IntegerToString((long)g_live[k]),
                     g_trade.ResultRetcodeDescription());
         g_nextTry = GetTickCount64() + 2000;
         return;
        }
     }
  }

//+------------------------------------------------------------------+
//| Closing                                                          |
//+------------------------------------------------------------------+
void StartClosing(const string reason)
  {
   g_state = ST_CLOSING;
   g_reason = reason;
   g_nextTry = 0;
   Save();
   PrintFormat("QuadBasket: closing round, %s, profit now %s", reason, Money(g_net));
   CloseLegs();
  }

void CloseLegs()
  {
   if(GetTickCount64() < g_nextTry)
      return;
   for(int k = 0; k < ArraySize(g_live); k++)
     {
      if(!PositionSelectByTicket(g_live[k]))
         continue;
      if(g_trade.PositionClose(g_live[k]) && g_trade.ResultRetcode() == TRADE_RETCODE_DONE)
         continue;
      uint rc = g_trade.ResultRetcode();
      PrintFormat("QuadBasket: close of #%s failed (%u %s), will retry", IntegerToString((long)g_live[k]), rc,
                  g_trade.ResultRetcodeDescription());
      g_nextTry = GetTickCount64() + (rc == TRADE_RETCODE_MARKET_CLOSED ? 30000 : 1000);
     }
  }

string ReasonText(const int dealReason)
  {
   if(g_reason != "")
      return g_reason;
   if(dealReason == DEAL_REASON_TP)
      return "cash out";
   if(dealReason == DEAL_REASON_SL)
      return "max loss";
   return "closed by hand";
  }

void FinishRound()
  {
   double sum = 0.0;
   int reason = -1;
   bool complete = true;
   int winners = 0;
   bool kept = false;
   for(int i = 0; i < SLOTS; i++)
     {
      if(g_id[i] == 0)
         continue;
      double pl, cost;
      int r;
      if(!ReadHistory(g_id[i], pl, cost, r))
         complete = false;
      sum += pl;
      if(pl > 0.0)
         winners++;
      if(g_kept[i])
         kept = true;
      if(r >= 0)
         reason = r;
     }
   if(!complete)
     {
      //--- the closing records can arrive a moment later than the close itself
      if(g_waitHistory == 0)
         g_waitHistory = GetTickCount64();
      if(GetTickCount64() - g_waitHistory < 600000)
        {
         g_status = "Waiting for the broker's closing records";
         return;
        }
      Print("QuadBasket: closing records never arrived, result of this round may be incomplete");
     }
   g_waitHistory = 0;

   string why = ReasonText(reason);
   if(g_reason == "" && kept && sum > 0.0 && sum < RoundTarget() * 0.8)
      why = "profit kept";
   NewDayCheck();
   g_rounds++;
   if(sum > 0.0)
      g_wins++;
   g_total += sum;
   g_dayPL += sum;
   g_peak = MathMax(g_peak, g_total);
   if(sum < 0.0 || !complete)
     {
      g_dayLosses++;
      g_pauseUntil = TimeCurrent() + InpPauseAfterLoss * 60;
     }
   if(g_peak - g_total >= g_base * InpMaxDropPct / 100.0)
      g_locked = true;

   bool stopping = false;
   if(InpStopAfterWins > 0 && !g_paused)
     {
      g_winTrades += winners;
      if(g_winTrades >= InpStopAfterWins)
        {
         stopping = true;
         g_paused = true;
         g_autoStop = true;
         g_winTrades = 0;
        }
     }

   string line = StringFormat("Round %d %s: %s (%s). Total %s, %d of %d won", g_rounds, g_dir > 0 ? "BUY" : "SELL",
                              Money(sum), why, Money(g_total), g_wins, g_rounds);
   Print("QuadBasket: " + line);
   if(g_locked)
      Print("QuadBasket: LOCKED, total loss limit reached");
   if(InpPhoneAlerts && !(bool)MQLInfoInteger(MQL_TESTER))
      SendNotification(_Symbol + " " + line + (g_locked ? ". BOT LOCKED" : stopping ? ". Bot switched off" : ""));
   if(stopping)
      Print("QuadBasket: switched off after winning trades. Press Resume for more");
   LogRound(sum, why);
   LogForApp(sum, why);

   GoIdle();
  }

void LogRound(const double pl, const string why)
  {
   if((bool)MQLInfoInteger(MQL_OPTIMIZATION))
      return;
   int f = FileOpen("QuadBasket_" + _Symbol + ".csv", FILE_READ | FILE_WRITE | FILE_CSV | FILE_ANSI, ';');
   if(f == INVALID_HANDLE)
      return;
   if(FileSize(f) == 0)
      FileWrite(f, "round", "opened", "closed", "side", "result", "reason", "total");
   FileSeek(f, 0, SEEK_END);
   FileWrite(f, IntegerToString(g_rounds), TimeToString(g_start), TimeToString(TimeCurrent()),
             g_dir > 0 ? "BUY" : "SELL", DoubleToString(pl, 2), why, DoubleToString(g_total, 2));
   FileClose(f);
  }

//+------------------------------------------------------------------+
//| Opening                                                          |
//+------------------------------------------------------------------+
//--- waits a little for the terminal to show the trades the broker has confirmed
bool WaitForLegs(const int want, const int ms)
  {
   for(int waited = 0; waited <= ms; waited += 100)
     {
      if(ScanLegs() >= want)
         return true;
      Sleep(100);
     }
   return false;
  }

//--- 4 trades, and each one with its full size
bool AllFull()
  {
   if(ArraySize(g_live) != LEGS)
      return false;
   for(int k = 0; k < LEGS; k++)
      if(!PositionSelectByTicket(g_live[k]) || PositionGetDouble(POSITION_VOLUME) < InpLot - 1e-8)
         return false;
   return true;
  }

void GoIdle()
  {
   g_state = ST_IDLE;
   g_dir = 0;
   g_start = 0;
   g_net = 0.0;
   g_reason = "";
   ForgetLegs();
   Save();
  }

void OpenRound(const int dir)
  {
   double per = MoneyPerLot(dir) * InpLot;
   if(per <= 0.0)
      return;
   ForgetLegs();
   g_state = ST_OPENING;
   g_openSince = GetTickCount64();
   g_dir = dir;
   g_start = TimeCurrent();
   g_reason = "";
   Save();                                            // if the PC dies right here, the next start cleans up

   double gap = _Point * (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL);
   int  accepted = 0;                                 // orders the broker has confirmed. Never more than 4
   bool unsure = false;
   for(int tries = 0; accepted < LEGS && tries < LEGS + 4; tries++)
     {
      double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
      double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
      double entry = dir > 0 ? ask : bid;
      double now   = dir > 0 ? bid : ask;
      double sl = ToTick(entry - dir * InpStopLoss / per, dir);
      double tp = ToTick(entry + dir * RoundTarget() / LEGS / per, dir);
      if(dir * (tp - now) <= gap)
         tp = 0.0;                                    // too close for this broker: the bot closes it itself
      string note = StringFormat("QB %d/%d", accepted + 1, LEGS);
      bool sent = dir > 0 ? g_trade.Buy(InpLot, _Symbol, 0.0, sl, tp, note)
                          : g_trade.Sell(InpLot, _Symbol, 0.0, sl, tp, note);
      uint rc = g_trade.ResultRetcode();
      if(sent && (rc == TRADE_RETCODE_DONE || rc == TRADE_RETCODE_DONE_PARTIAL || rc == TRADE_RETCODE_PLACED))
        {
         accepted++;
         continue;
        }
      PrintFormat("QuadBasket: order refused (%u %s)", rc, g_trade.ResultRetcodeDescription());
      if(rc == TRADE_RETCODE_REQUOTE || rc == TRADE_RETCODE_PRICE_CHANGED || rc == TRADE_RETCODE_PRICE_OFF ||
         rc == TRADE_RETCODE_TOO_MANY_REQUESTS)
        {
         Sleep(200);                                  // surely not filled, so it is safe to ask again
         continue;
        }
      if(rc == TRADE_RETCODE_TIMEOUT || rc == TRADE_RETCODE_CONNECTION)
        {
         //--- it may or may not have been filled: only go on if the trade really shows up
         if(WaitForLegs(accepted + 1, 3000))
           {
            accepted++;
            continue;
           }
         unsure = true;
        }
      break;
     }

   bool visible = WaitForLegs(accepted, 2000);
   TrackLegs();
   if(accepted == LEGS && AllFull())
     {
      RoundIsOpen();
      return;
     }
   g_pauseUntil = TimeCurrent() + 300;                // something went wrong: no new round for 5 minutes
   if(accepted == 0 && !unsure && ArraySize(g_live) == 0)
     {
      GoIdle();                                       // nothing opened, so there is no round to count
      return;
     }
   Save();
   if(visible && !unsure)
     {
      g_net = RoundNet();
      StartClosing("could not open all 4 trades");    // all 4 or nothing
     }
   //--- otherwise Work() waits for the late trades and decides
  }

void RoundIsOpen()
  {
   g_state = ST_LIVE;
   g_pauseUntil = 0;
   Save();
   g_net = RoundNet();
   SyncStops();
   PrintFormat("QuadBasket: round open, 4 x %s %s, spread %.1f pips", DoubleToString(InpLot, 2),
               g_dir > 0 ? "BUY" : "SELL", SpreadPips());
  }

//--- trades can show up late (slow broker, restart). Give them 15 seconds, then decide.
void FinishOpening(const int n)
  {
   if(AllFull())
     {
      RoundIsOpen();
      return;
     }
   if(n <= LEGS && GetTickCount64() - g_openSince < 15000)
     {
      g_status = "Opening the round";
      return;
     }
   g_pauseUntil = TimeCurrent() + 300;
   if(n == 0)
     {
      GoIdle();
      return;
     }
   g_net = RoundNet();
   StartClosing(n > LEGS ? "too many trades" : "could not open all 4 trades");
  }

//+------------------------------------------------------------------+
//| May we open a round? Returns "" for yes, or the reason why not   |
//+------------------------------------------------------------------+
string Blocked()
  {
   long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   if(mode == ACCOUNT_TRADE_MODE_REAL && InpRealMoney != "GO LIVE")
      return "REAL ACCOUNT: locked. Use a demo account";
   if(g_locked)
      return "LOCKED: total loss limit hit. Press Unlock";
   if(g_paused)
      return g_autoStop ? "Off after winning. Press Resume" : "Paused by you";
   if(!InTester())
     {
      if(!(bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !(bool)MQLInfoInteger(MQL_TRADE_ALLOWED))
         return "Turn on the Algo Trading button";
      if(!(bool)AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) || !(bool)AccountInfoInteger(ACCOUNT_TRADE_EXPERT))
         return "The broker blocks robots on this account";
     }
   if(SymbolInfoInteger(_Symbol, SYMBOL_TRADE_MODE) != SYMBOL_TRADE_MODE_FULL)
      return "Trading is limited on this symbol";

   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   if(RoundMaxLoss() > balance * InpMaxRiskPct / 100.0 + 1e-9)
      return "Balance too small. Needs " + Money(RoundMaxLoss() * 100.0 / InpMaxRiskPct);
   if(g_dayPL <= -balance * InpDayLossPct / 100.0 || g_dayLosses >= InpDayLossRounds)
      return "Daily loss limit hit. Back tomorrow";
   if(TimeCurrent() < g_pauseUntil)
      return "Pausing until " + TimeToString(g_pauseUntil, TIME_MINUTES) + " broker time";

   datetime ny = NYTime();
   int hm = HHMM(ny);
   int dow = DayOfWeekOf(ny);
   if(dow == 6 || dow == 0 || (dow == 5 && hm >= 1600))
      return "Weekend";
   if(hm >= 1655 && hm < 1900)
      return "Waiting: spreads are wide at the day change";
   if(!InHours())
      return "Waiting for " + HoursText();
   return "";
  }

//--- costs and margin, checked at the moment of opening
string TooExpensive(const int dir)
  {
   double per = MoneyPerLot(dir) * InpLot;
   double spread = SymbolInfoDouble(_Symbol, SYMBOL_ASK) - SymbolInfoDouble(_Symbol, SYMBOL_BID);
   if(per <= 0.0 || spread < 0.0)
      return "No price yet";
   if(SpreadPips() > (IsGold() ? InpMaxSpreadGold : InpMaxSpreadPips) + 1e-6)
      return StringFormat("Spread too wide: %.1f pips", SpreadPips());
   if(spread * per * LEGS > 0.6 * RoundTarget() + 1e-9)
      return "Spread eats too much of the target";
   double slDist = InpStopLoss / per;
   double gap = _Point * (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL);
   if(slDist < 3.0 * spread || slDist - spread <= gap)
      return "Stop loss is too tight for this lot size";
   double margin = 0.0;
   double price = SymbolInfoDouble(_Symbol, dir > 0 ? SYMBOL_ASK : SYMBOL_BID);
   if(!OrderCalcMargin(dir > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, _Symbol, InpLot, price, margin))
      return "Cannot work out the margin";
   if(margin * LEGS > 0.5 * AccountInfoDouble(ACCOUNT_MARGIN_FREE))
      return "Not enough free margin";
   return "";
  }

//+------------------------------------------------------------------+
//| Strategy. Uses the last CLOSED candle only.                      |
//| Smart: trade with the trend after a sharp pullback.              |
//| Returns +1 buy, -1 sell, 0 nothing, 99 data not ready.           |
//+------------------------------------------------------------------+
int Signal()
  {
   if(BarsCalculated(g_hSlow) < InpSlowEMA + 50 || BarsCalculated(g_hFast) < InpSlowEMA + 50 ||
      BarsCalculated(g_hRSI) < InpRSI + 50)
      return 99;
   double fast[], slow[], rsi[], close[];
   if(CopyBuffer(g_hFast, 0, 1, 1, fast) != 1 || CopyBuffer(g_hSlow, 0, 1, 1, slow) != 1 ||
      CopyBuffer(g_hRSI, 0, 1, 1, rsi) != 1 || CopyClose(_Symbol, InpTF, 1, 1, close) != 1)
      return 99;
   if(InpEntry == ENTRY_NONSTOP)
      return fast[0] > slow[0] ? 1 : -1;
   if(fast[0] > slow[0] && close[0] > slow[0] && rsi[0] < InpRSILevel)
      return 1;
   if(fast[0] < slow[0] && close[0] < slow[0] && rsi[0] > 100.0 - InpRSILevel)
      return -1;
   return 0;
  }

void LookForEntry()
  {
   string why = Blocked();
   if(why != "")
     {
      g_status = why;
      return;
     }
   datetime bar = iTime(_Symbol, InpTF, 0);
   if(bar == 0)
     {
      g_status = "Loading price history";
      return;
     }
   if(InpEntry == ENTRY_SMART)
     {
      g_status = "Watching for a setup";
      //--- one decision per candle, only in its first minute
      if(bar == g_doneBar || TimeCurrent() - bar >= 60)
         return;
     }
   int dir = Signal();
   if(dir == 99)
     {
      g_status = "Loading price history";
      return;
     }
   if(dir == 0)
     {
      g_doneBar = bar;
      return;
     }
   why = TooExpensive(dir);
   if(why != "")
     {
      g_status = why;                                 // keep trying while the setup is fresh
      return;
     }
   g_doneBar = bar;
   OpenRound(dir);
  }

//+------------------------------------------------------------------+
//| One full pass. Called on every tick and once per second.         |
//+------------------------------------------------------------------+
void Work()
  {
   if(g_busy)
      return;
   g_busy = true;
   Pass();
   g_busy = false;
  }

void Pass()
  {
   if(!IsOnline())
     {
      g_status = "No connection to the broker";
      return;
     }
   if((long)TimeCurrent() < 1000000000)
     {
      g_status = "Waiting for the first price";
      return;
     }
   if(!g_ready && !Setup())
      return;
   if(!ThisChartOwnsTheSymbol())
     {
      g_status = "QuadBasket already runs on another " + _Symbol + " chart";
      return;
     }
   NewDayCheck();
   FindClockGap();
   int n = ScanLegs();
   if(n > 0)
      g_waitHistory = 0;

   if(g_state == ST_IDLE && n > 0)
     {
      //--- trades without a round: the saved values were lost, or a trade showed up very late
      ForgetLegs();
      TrackLegs();
      g_net = RoundNet();
      if(n == LEGS)
        {
         g_state = ST_LIVE;
         Save();
        }
      else
         StartClosing("leftover trades");
      n = ScanLegs();
     }
   if(n > 0)
      TrackLegs();

   if(g_state == ST_OPENING)
      FinishOpening(n);
   else
      if(g_state == ST_LIVE || g_state == ST_CLOSING)
        {
         if(n == 0)
            FinishRound();
         else
           {
            g_net = RoundNet();
            if(g_state == ST_CLOSING)
              {
               g_status = "Closing: " + g_reason;
               CloseLegs();
              }
            else
               ManageRound(n);
           }
        }
   if(g_state == ST_IDLE && n == 0)
      LookForEntry();
  }

//+------------------------------------------------------------------+
//| Two charts of the same symbol must not run the same round.       |
//| The first chart takes the job, the second one waits.             |
//+------------------------------------------------------------------+
bool ThisChartOwnsTheSymbol()
  {
   if(InTester())
      return true;
   double me  = (double)(ChartID() % 1000000007);
   double now = (double)(long)TimeLocal();
   double owner = Get("owner", 0.0);
   if(owner == me)
     {
      if(Get("beat", 0.0) != now)
         Put("beat", now);
      return true;
     }
   if(owner != 0.0 && MathAbs(now - Get("beat", 0.0)) < 15.0)
      return false;
   Put("owner", me);                                  // take over, and start work on the next pass
   Put("beat", now);
   return false;
  }

void ManageRound(const int n)
  {
   g_status = "Round running";
   datetime ny = NYTime();
   int dow = DayOfWeekOf(ny);
   string why = "";
   if(n > LEGS)
      why = "too many trades";
   else if(g_net <= -RoundMaxLoss())
      why = "max loss";
   else if(g_net >= RoundTarget())
      why = "cash out";
   else if(InpMaxMinutes > 0 && TimeCurrent() - g_start >= InpMaxMinutes * 60)
      why = "time limit";
   else if((dow == 5 && HHMM(ny) >= 1645) || dow == 6)
      why = "weekend";
   else if(InpCashMode == CASH_TOTAL && n < LEGS)
      why = "one trade already closed";
   if(why != "")
     {
      StartClosing(why);
      return;
     }
   if(InpCashMode == CASH_EACH)
      CashOutEach();
   if(GetTickCount64() >= g_nextTry)
     {
      ScanLegs();
      SyncStops();
     }
  }

//--- backup for brokers that refuse a close take profit
void CashOutEach()
  {
   if(GetTickCount64() < g_nextTry)
      return;
   for(int k = 0; k < ArraySize(g_live); k++)
     {
      if(!PositionSelectByTicket(g_live[k]))
         continue;
      int leg = LegIndex((ulong)PositionGetInteger(POSITION_IDENTIFIER));
      double net = SelectedNet(leg);
      bool fallen = false;                  // back at the kept profit and the broker's stop has not closed it
      if(InpLockAt > 0.0 && leg >= 0)
        {
         fallen = g_kept[leg] && net <= InpLockTo + 1e-9;
         if(!g_kept[leg] && net >= InpLockAt - 1e-9)
           {
            g_kept[leg] = true;
            Save();
           }
        }
      if(!fallen && net < InpTarget && net > -InpStopLoss - 0.005)
         continue;
      if(!g_trade.PositionClose(g_live[k]) || g_trade.ResultRetcode() != TRADE_RETCODE_DONE)
         g_nextTry = GetTickCount64() + 1000;
     }
  }

//+------------------------------------------------------------------+
//| Link to the QuadBasket Windows app (docs/MT5-BRIDGE.md).         |
//| Small files on this computer only. The app can pause, resume and |
//| close. It can never open a trade or unlock real money.           |
//+------------------------------------------------------------------+
#define QB_DIR "QuadBasket\\"

string g_file = "";               // <login>_<symbol>_<bot id>

string Json(const string text)
  {
   string r = text;
   StringReplace(r, "\\", "\\\\");
   StringReplace(r, "\"", "\\\"");
   StringReplace(r, "\r", " ");
   StringReplace(r, "\n", " ");
   StringReplace(r, "\t", " ");
   return "\"" + r + "\"";
  }

string Flag(const bool v)
  {
   return v ? "true" : "false";
  }

bool BridgeOn()
  {
   return InpWindowsApp && !InTester();
  }

//--- only the chart that runs the symbol may speak for it
bool BridgeOwner()
  {
   double owner = Get("owner", 0.0);
   if(owner == (double)(ChartID() % 1000000007))
      return true;
//--- a chart that cannot start may still report why, if no other chart is at work
   return !g_ready && (owner == 0.0 || MathAbs((double)(long)TimeLocal() - Get("beat", 0.0)) >= 15.0);
  }

void WriteStatus()
  {
   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   if(!BridgeOn() || login == 0 || !BridgeOwner())
      return;
   g_file = IntegerToString(login) + "_" + _Symbol + "_" + IntegerToString(InpMagic);
   bool on = g_ready && (g_state == ST_LIVE || g_state == ST_CLOSING);
   long since = on ? (long)TimeGMT() - ((long)TimeCurrent() - (long)g_start) : 0;
   string j = "{\"v\":1,\"at\":" + IntegerToString((long)TimeGMT());
   j += ",\"login\":" + IntegerToString(login);
   j += ",\"server\":" + Json(AccountInfoString(ACCOUNT_SERVER));
   j += ",\"company\":" + Json(AccountInfoString(ACCOUNT_COMPANY));
   j += ",\"currency\":" + Json(AccountInfoString(ACCOUNT_CURRENCY));
   j += ",\"demo\":" + Flag(AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_REAL);
   j += ",\"realUnlocked\":" + Flag(InpRealMoney == "GO LIVE");
   j += ",\"symbol\":" + Json(_Symbol);
   j += ",\"magic\":" + IntegerToString(InpMagic);
   j += ",\"balance\":" + DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2);
   j += ",\"equity\":" + DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2);
   j += ",\"status\":" + Json(g_status);
   j += ",\"ready\":" + Flag(g_ready);
   j += ",\"paused\":" + Flag(g_paused);
   j += ",\"locked\":" + Flag(g_locked);
   j += ",\"algo\":" + Flag((bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) && (bool)MQLInfoInteger(MQL_TRADE_ALLOWED));
   j += ",\"open\":" + Flag(on);
   j += ",\"dir\":" + IntegerToString(on ? g_dir : 0);
   j += ",\"legs\":" + IntegerToString(on ? ArraySize(g_live) : 0);
   j += ",\"net\":" + DoubleToString(on ? g_net : 0.0, 2);
   j += ",\"target\":" + DoubleToString(RoundTarget(), 2);
   j += ",\"maxLoss\":" + DoubleToString(RoundMaxLoss(), 2);
   j += ",\"since\":" + IntegerToString(since);
   j += ",\"today\":" + DoubleToString(g_dayPL, 2);
   j += ",\"total\":" + DoubleToString(g_total, 2);
   j += ",\"rounds\":" + IntegerToString(g_rounds);
   j += ",\"wins\":" + IntegerToString(g_wins);
   j += ",\"bid\":" + DoubleToString(SymbolInfoDouble(_Symbol, SYMBOL_BID), _Digits);
   j += "}";
   int f = FileOpen(QB_DIR + "status_" + g_file + ".json", FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ, '\t', CP_UTF8);
   if(f == INVALID_HANDLE)
      return;
   FileWriteString(f, j);
   FileClose(f);
  }

//--- one line: <unix time> <pause|resume|close>
void SwitchOff(const bool off)
  {
   g_paused = off;
   g_autoStop = false;
   if(!off)
      g_winTrades = 0;
  }

void ReadCommand()
  {
   if(!BridgeOn() || !g_ready || g_file == "" || !BridgeOwner())
      return;
   string name = QB_DIR + "cmd_" + g_file + ".txt";
   if(!FileIsExist(name, FILE_COMMON))
      return;
   int f = FileOpen(name, FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ);
   if(f == INVALID_HANDLE)
      return;
   string line = FileReadString(f);
   FileClose(f);
   if(!FileDelete(name, FILE_COMMON))                  // never obey a command that cannot be removed
      return;
   string part[];
   if(StringSplit(line, ' ', part) != 2)
      return;
   long age = (long)TimeGMT() - StringToInteger(part[0]);
   if(age > 30 || age < -30)                           // an old order must not surprise anyone later
      return;
   string what = part[1];
   StringTrimRight(what);
   if(what == "pause")
      SwitchOff(true);
   else
      if(what == "resume")
         SwitchOff(false);
      else
         if(what == "close")
           {
            if(g_state == ST_LIVE && ScanLegs() > 0)
               StartClosing("closed by you");
           }
         else
            return;
   Print("QuadBasket: " + what + " from the Windows app");
   Save();
  }

void LogForApp(const double pl, const string why)
  {
   if(!BridgeOn())
      return;
   int f = FileOpen(QB_DIR + "rounds_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + ".csv",
                    FILE_READ | FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ | FILE_SHARE_WRITE, '\t', CP_UTF8);
   if(f == INVALID_HANDLE)
      return;
   FileSeek(f, 0, SEEK_END);
   FileWriteString(f, IntegerToString((long)TimeGMT()) + ";" + _Symbol + ";" + IntegerToString(InpMagic) + ";" +
                   IntegerToString(g_dir) + ";" + DoubleToString(pl, 2) + ";" + why + "\n");
   FileClose(f);
  }

//+------------------------------------------------------------------+
//| Panel                                                            |
//+------------------------------------------------------------------+
const string PNL = "QB_panel_";

bool PanelOn()
  {
   return InpPanel && (!(bool)MQLInfoInteger(MQL_TESTER) || (bool)MQLInfoInteger(MQL_VISUAL_MODE));
  }

void Box(const string name, const int x, const int y, const int w, const int h, const color bg)
  {
   ObjectCreate(0, PNL + name, OBJ_RECTANGLE_LABEL, 0, 0, 0);
   ObjectSetInteger(0, PNL + name, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, PNL + name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, PNL + name, OBJPROP_XSIZE, w);
   ObjectSetInteger(0, PNL + name, OBJPROP_YSIZE, h);
   ObjectSetInteger(0, PNL + name, OBJPROP_BGCOLOR, bg);
   ObjectSetInteger(0, PNL + name, OBJPROP_BORDER_TYPE, BORDER_FLAT);
   ObjectSetInteger(0, PNL + name, OBJPROP_COLOR, bg);
   ObjectSetInteger(0, PNL + name, OBJPROP_SELECTABLE, false);
   ObjectSetInteger(0, PNL + name, OBJPROP_HIDDEN, true);
  }

void Text(const string name, const int x, const int y, const string text, const color clr, const int size)
  {
   if(ObjectFind(0, PNL + name) < 0)
     {
      ObjectCreate(0, PNL + name, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, PNL + name, OBJPROP_XDISTANCE, x);
      ObjectSetInteger(0, PNL + name, OBJPROP_YDISTANCE, y);
      ObjectSetInteger(0, PNL + name, OBJPROP_FONTSIZE, size);
      ObjectSetString(0, PNL + name, OBJPROP_FONT, "Segoe UI");
      ObjectSetInteger(0, PNL + name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, PNL + name, OBJPROP_HIDDEN, true);
     }
   ObjectSetInteger(0, PNL + name, OBJPROP_COLOR, clr);
   ObjectSetString(0, PNL + name, OBJPROP_TEXT, text);
  }

void Button(const string name, const int x, const int y, const int w, const string text, const color bg)
  {
   if(ObjectFind(0, PNL + name) < 0)
     {
      ObjectCreate(0, PNL + name, OBJ_BUTTON, 0, 0, 0);
      ObjectSetInteger(0, PNL + name, OBJPROP_XDISTANCE, x);
      ObjectSetInteger(0, PNL + name, OBJPROP_YDISTANCE, y);
      ObjectSetInteger(0, PNL + name, OBJPROP_XSIZE, w);
      ObjectSetInteger(0, PNL + name, OBJPROP_YSIZE, 28);
      ObjectSetInteger(0, PNL + name, OBJPROP_FONTSIZE, 9);
      ObjectSetString(0, PNL + name, OBJPROP_FONT, "Segoe UI");
      ObjectSetInteger(0, PNL + name, OBJPROP_COLOR, clrWhite);
      ObjectSetInteger(0, PNL + name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, PNL + name, OBJPROP_HIDDEN, true);
     }
   ObjectSetInteger(0, PNL + name, OBJPROP_BGCOLOR, bg);
   ObjectSetString(0, PNL + name, OBJPROP_TEXT, text);
   ObjectSetInteger(0, PNL + name, OBJPROP_STATE, false);
  }

void DrawPanel()
  {
   if(!PanelOn())
      return;
   color white = clrWhite, dim = C'150,160,175', green = C'70,200,130', red = C'240,100,95';
   if(ObjectFind(0, PNL + "bg") < 0)
     {
      Box("bg", 10, 24, 330, 276, C'22,27,36');
      Box("track", 26, 118, 298, 6, C'48,56,70');
      Box("fill", 26, 118, 1, 6, green);
     }
   if(!g_ready)
     {
      Text("title", 26, 34, "QuadBasket  " + _Symbol, white, 11);
      Text("status", 26, 58, g_status, g_fatal != "" ? red : dim, 9);
      ChartRedraw(0);
      return;
     }
   bool on = g_state == ST_LIVE || g_state == ST_CLOSING;
   bool demo = AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_REAL;
   Text("title", 26, 34, "QuadBasket  " + _Symbol + (demo ? "  DEMO" : "  REAL"), demo ? white : red, 11);
   Text("status", 26, 58, g_status, dim, 9);
   double target = RoundTarget();
   double shown = on ? g_net : 0.0;
   Text("net", 26, 82, on ? Money(shown) + "  of  " + Money(target) : "No round open", shown < 0.0 ? red : white, 13);
   double part = MathMax(0.0, MathMin(1.0, target > 0.0 ? MathAbs(shown) / (shown < 0.0 ? RoundMaxLoss() : target) : 0.0));
   ObjectSetInteger(0, PNL + "fill", OBJPROP_XSIZE, (int)MathMax(1.0, 298.0 * part));
   ObjectSetInteger(0, PNL + "fill", OBJPROP_BGCOLOR, shown < 0.0 ? red : green);
   Text("a", 26, 134, StringFormat("Trades open %d of %d      Spread %.1f pips", ArraySize(g_live), LEGS, SpreadPips()), dim, 9);
   Text("b", 26, 154, StringFormat("Rounds %d      Won %d      Lost %d", g_rounds, g_wins, g_rounds - g_wins), dim, 9);
   Text("c", 26, 174, "Today " + Money(g_dayPL) + "      Total " + Money(g_total), g_total < 0.0 ? red : green, 9);
   string keep = InpCashMode == CASH_EACH && InpLockAt > 0.0 ? "      Keep " + Money(InpLockTo) + " after " + Money(InpLockAt) : "";
   Text("d", 26, 194, (keep == "" ? "New York time " : "New York ") + TimeToString(NYTime(), TIME_MINUTES) + keep, dim, 9);
   string hours = "Trading hours: " + HoursText();
   if(InpHours == HOURS_MINE)
      hours += " (now " + TimeToString(GMTTime(), TIME_MINUTES) + (InpFromHour == InpToHour ? " GMT)" : ")");
   Text("e", 26, 214, hours, dim, 9);
   Text("f", 26, 234, (InpCashMode == CASH_EACH ? "Each trade: target " : "All 4 trades: target ") + Money(InpTarget) +
        ", stop " + Money(InpCashMode == CASH_EACH ? InpStopLoss : RoundMaxLoss()), dim, 9);
   Button("pause", 26, 260, 94, g_paused ? "Resume" : "Pause", C'52,92,150');
   Button("close", 128, 260, 94, "Close now", C'150,62,58');
   Button("unlock", 230, 260, 94, "Unlock", g_locked ? C'176,122,30' : C'60,68,82');
   ChartRedraw(0);
  }

//+------------------------------------------------------------------+
//| MetaTrader events                                                |
//+------------------------------------------------------------------+
bool Fatal(const string text)
  {
   if(g_fatal == "")
      Alert("QuadBasket: " + text);
   g_fatal = text;
   g_status = text;
   return false;
  }

//--- runs once the account data has arrived, which can be a moment after the start
bool Setup()
  {
   if(g_fatal != "")
      return false;
   double vmin  = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double vmax  = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double vstep = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if((AccountInfoInteger(ACCOUNT_LOGIN) == 0 && !InTester()) || AccountInfoDouble(ACCOUNT_BALANCE) <= 0.0 ||
      vmin <= 0.0 || vstep <= 0.0 || AccountInfoString(ACCOUNT_CURRENCY) == "")
     {
      g_status = "Waiting for account data (is there money in the account?)";
      return false;
     }
   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE) != ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
      return Fatal("Needs a HEDGING account");
   double steps = (InpLot - vmin) / vstep;
   if(InpLot < vmin - 1e-9 || InpLot > vmax + 1e-9 || MathAbs(steps - MathRound(steps)) > 1e-6)
      return Fatal(StringFormat("Lot %.2f not allowed. Smallest is %.2f", InpLot, vmin));

   g_key = "QB_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_" + _Symbol + "_" + IntegerToString(InpMagic) + "_";
   if(InTester())
      GlobalVariablesDeleteAll(g_key);                // every test starts clean
   Load();
   g_openSince = GetTickCount64();
   g_trade.SetExpertMagicNumber((ulong)InpMagic);
   g_trade.SetDeviationInPoints(20);
   g_trade.SetTypeFillingBySymbol(_Symbol);
   g_trade.SetAsyncMode(false);
   if(AccountInfoString(ACCOUNT_CURRENCY) != "USD")
      Print("QuadBasket: targets are in ", AccountInfoString(ACCOUNT_CURRENCY), ", not in US dollars");
   g_ready = true;
   Save();
   ThisChartOwnsTheSymbol();
   return true;
  }

int OnInit()
  {
   ArrayResize(g_live, 0);
   if(InpLot <= 0.0 || InpTarget <= 0.0 || InpStopLoss <= 0.0 || InpMaxMinutes < 0 || InpFastEMA < 1 ||
      InpLockAt < 0.0 || InpLockTo < 0.0 || (InpLockAt > 0.0 && InpLockTo >= InpLockAt) || InpStopAfterWins < 0 ||
      InpSlowEMA <= InpFastEMA || InpRSI < 2 || InpRSILevel <= 0.0 || InpRSILevel >= 50.0 || InpMaxSpreadPips <= 0.0 || InpMaxSpreadGold <= 0.0 ||
      InpMaxRiskPct <= 0.0 || InpDayLossPct <= 0.0 || InpDayLossRounds < 1 || InpMaxDropPct <= 0.0 ||
      InpPauseAfterLoss < 0 || InpServerMinusNY > 14 || InpHours < HOURS_ANY || InpHours > HOURS_MINE ||
      InpFromHour < 0 || InpFromHour > 23 || InpToHour < 0 || InpToHour > 23)
     {
      Alert("QuadBasket: one of the settings is not valid. Press Reset in the settings window.");
      return INIT_PARAMETERS_INCORRECT;
     }
   g_pip = IsGold() ? 0.1 : (_Digits == 3 || _Digits == 5) ? 10 * _Point : _Point;
   if(_Digits != 3 && _Digits != 5 && !IsGold())
      Print("QuadBasket: this strategy was only tested on forex pairs, not on ", _Symbol);

   g_hFast = iMA(_Symbol, InpTF, InpFastEMA, 0, MODE_EMA, PRICE_CLOSE);
   g_hSlow = iMA(_Symbol, InpTF, InpSlowEMA, 0, MODE_EMA, PRICE_CLOSE);
   g_hRSI  = iRSI(_Symbol, InpTF, InpRSI, PRICE_CLOSE);
   if(g_hFast == INVALID_HANDLE || g_hSlow == INVALID_HANDLE || g_hRSI == INVALID_HANDLE)
     {
      Print("QuadBasket: could not start the indicators");
      return INIT_FAILED;
     }

   //--- a chart can keep old values when its settings change, so start from zero
   g_ready = false;
   g_fatal = "";
   g_state = ST_IDLE;
   g_doneBar = 0;
   g_nextTry = 0;
   g_waitHistory = 0;
   g_gapHour = 0;
   g_busy = false;
   g_status = "Starting";
   if(IsOnline())
      Setup();
   EventSetTimer(1);
   DrawPanel();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   if(BridgeOn() && g_file != "" && BridgeOwner())
      FileDelete(QB_DIR + "status_" + g_file + ".json", FILE_COMMON);
   if(g_ready)
     {
      Save();
      if(!InTester() && Get("owner", 0.0) == (double)(ChartID() % 1000000007))
         GlobalVariableDel(g_key + "owner");
     }
   ObjectsDeleteAll(0, PNL);
   IndicatorRelease(g_hFast);
   IndicatorRelease(g_hSlow);
   IndicatorRelease(g_hRSI);
  }

void OnTick()
  {
   Work();
  }

void OnTimer()
  {
   ReadCommand();
   Work();
   DrawPanel();
   WriteStatus();
  }

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
  {
   if(id != CHARTEVENT_OBJECT_CLICK || !g_ready)
      return;
   if(sparam == PNL + "pause")
     {
      SwitchOff(!g_paused);
      Save();
     }
   else
      if(sparam == PNL + "close")
        {
         if(g_state == ST_LIVE && ScanLegs() > 0)
            StartClosing("closed by you");
        }
      else
         if(sparam == PNL + "unlock")
           {
            if(g_locked)
              {
               g_locked = false;
               g_peak = g_total;
               g_base = AccountInfoDouble(ACCOUNT_BALANCE);
               Save();
              }
           }
         else
            return;
   DrawPanel();
  }
//+------------------------------------------------------------------+
