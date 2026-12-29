import { DEFAULTS, PAIRS, PAIR_IDS, type Settings as Rules } from '../bot/engine';
import { cash } from '../format';
import { LINKS } from '../guide';
import { askNotify, canStayAwake, desktop, hasMt5, open, platform, saveText, shell, VERSION } from '../shell';
import { LIMITS, useStore } from '../store';
import { Card, Pick, Step, Switch } from '../ui/bits';
import { Icon } from '../ui/icons';
import { AccountIcon } from './account';

const KNOWN = { GBPUSD: 'Best in the long test', AUDUSD: 'Good in the long test', EURUSD: 'Fair, flat since 2020', USDCAD: 'Made nothing in the test', XAUUSD: 'Gold. Moves fast, so wins and losses come quickly' };

const Row = ({ icon, name, go }: { icon: string; name: string; go: () => void }) => <button type="button" class="link slim" onClick={go}><Icon n={icon} size={20} /><span>{name}</span><Icon n="right" size={18} /></button>;
const PRICE = { GBPUSD: 1.3, AUDUSD: 0.7, EURUSD: 1.1, USDCAD: 1.4, XAUUSD: 4000 };

/** 0 to 23 as people say it: 12 am, 7 pm. */
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;

/** The user's own trading hours. Ending hours stop new rounds only. */
function TradingHours({ c, set }: { c: Rules; set: (x: Partial<Rules>) => void }) {
  const pick = (id: 'from' | 'to', label: string) => (
    <div class="row">
      <label for={'h-' + id}>{label}</label>
      <select id={'h-' + id} class="hour" value={c[id]} onChange={(e) => set({ [id]: Number(e.currentTarget.value) })}>
        {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourName(h)}</option>)}
      </select>
    </div>
  );
  const hint = c.hours === 'any' ? 'Day and night, Monday to Friday, except about two hours at the daily price change. In tests this lost money in the recent years; Evening did better.'
    : c.hours === 'evening' ? 'The calm New York evening, the hours used in the tests.'
    : c.from === c.to ? 'The same hour twice means all day.' : `New rounds open from ${hourName(c.from)} to ${hourName(c.to)}, your time.`;
  return (
    <>
      <Pick label="Trading hours" hint={hint + ' Open trades are never closed because the hours end.'} value={c.hours} set={(hours) => set({ hours })} options={[['any', 'Any time'], ['evening', 'Evening'], ['own', 'My hours']]} />
      {c.hours === 'own' && <>{pick('from', 'From')}{pick('to', 'Until')}</>}
    </>
  );
}

export function SettingsPage() {
  const s = useStore();
  const c = s.settings;
  const set = s.setSettings.bind(s);
  const bad = c.pairs.find((id) => s.bot.unfit(id, PRICE[id]));
  const unfit = bad && s.bot.unfit(bad, PRICE[bad]);
  const long = (m: number) => (!m ? 'No limit' : m % 60 ? `${Math.floor(m / 60)} h 30` : `${m / 60} h`);
  return (
    <div class="page">
      <h1 class="page-title">Settings</h1>
      <Card>
        <button type="button" class="link" onClick={() => s.openOver('broker')}><AccountIcon /><span><b>Connect your broker</b>Exness, straight from this app. Start with a demo</span><Icon n="right" size={18} /></button>
        <button type="button" class="link" onClick={() => s.openOver(hasMt5 ? 'mt5' : 'broker')}><AccountIcon /><span><b>MetaTrader 5</b>{hasMt5 ? 'Run the robot inside MT5 on this computer' : 'How to run the robot on a Windows computer'}</span><Icon n="right" size={18} /></button>
      </Card>
      <Card title="The bot">
        <TradingHours c={c} set={set} />
        <Pick label="When to open" hint={c.entry === 'smart' ? 'Waits for a sharp dip. Rounds are far apart.' : 'Opens again as soon as it can. Lost money in every long test.'} value={c.entry} set={(v) => (v === 'nonstop' ? s.show({ kind: 'nonstop' }) : set({ entry: v }))} options={[['smart', 'Smart'], ['nonstop', 'Non-stop']]} />
        <Pick label="Cash out on" hint={c.cash === 'each' ? `Every trade must earn ${cash(c.target)}, so a full round is ${cash(c.target * 4)}.` : `The four trades added up must earn ${cash(c.target)}. Wins more often, earned less in tests.`} value={c.cash} set={(v) => set({ cash: v })} options={[['each', 'Each trade'], ['total', 'All together']]} />
        <Step label={c.cash === 'each' ? 'Take profit, each trade' : 'Take profit, all 4 together'} value={c.target} limits={LIMITS.target} show={(v) => cash(v)} set={(target) => set({ target })} />
        <Step label="Stop loss, each trade" hint={`A lost round is ${cash(c.maxLoss)} with all 4 trades`} value={c.maxLoss / 4} limits={[1, 125, 1]} show={(v) => cash(v)} set={(v) => set({ maxLoss: v * 4 })} />
        {c.cash === 'each' && <Step label="Protect profit once up" hint={c.lockAt ? 'When a trade is this far up, its stop loss moves into profit' : 'Off: the stop loss never moves'} value={c.lockAt} limits={LIMITS.lockAt} show={(v) => (v ? cash(v) : 'Off')} set={(lockAt) => set({ lockAt })} />}
        {c.cash === 'each' && c.lockAt > 0 && <Step label="Profit the stop keeps" hint={`Once ${cash(c.lockAt)} up, a trade that turns back closes near +${cash(c.lockTo)}. A sudden price jump can give less.`} value={c.lockTo} limits={LIMITS.lockTo} show={(v) => cash(v)} set={(lockTo) => set({ lockTo })} />}
        <Step label="Switch off after winning trades" hint={c.stopAfterWins ? `Then it stays off until you switch it on. 4 trades open together, so ${c.stopAfterWins <= 4 ? 'one winning round is enough' : `it takes ${Math.ceil(c.stopAfterWins / 4)} winning rounds`}.` : 'It keeps going by itself'} value={c.stopAfterWins} limits={LIMITS.stopAfterWins} show={(v) => (v ? String(v) : 'Never')} set={(stopAfterWins) => set({ stopAfterWins })} />
        <Step label="Trade size" hint="Bigger trades fill the baskets faster, but the spread eats more of each win" value={c.lot} limits={LIMITS.lot} show={(v) => v.toFixed(2)} set={(lot) => set({ lot })} />
        <Step label="Close after" hint="“No limit” leaves every trade until its target or stop loss" value={c.maxMinutes} limits={LIMITS.maxMinutes} show={long} set={(maxMinutes) => set({ maxMinutes })} />
        {unfit && <p class="note warn" role="status">{unfit === 'spread' ? `The bot cannot trade ${bad} like this: the spread would eat most of the profit. ${bad === 'XAUUSD' && c.cash === 'total' ? 'Gold needs “Each trade”.' : 'Choose a smaller trade size or a higher target.'}` : `The bot cannot trade ${bad} like this: the stop loss is too small for this trade size.`}</p>}
      </Card>
      <Card title="Markets">
        {PAIR_IDS.map((id) => <Switch key={id} id={'m-' + id} label={`${id}, ${PAIRS[id].name}`} hint={KNOWN[id]} on={c.pairs.includes(id)}
          set={(v) => { const pairs = v ? [...c.pairs, id] : c.pairs.filter((x) => x !== id); if (pairs.length) set({ pairs }); else s.say('Keep at least one market on'); }} />)}
      </Card>
      <Card title="Safety limits">
        <Step label="Risk per round" hint="Refuses to trade if a lost round is more of the balance than this" value={c.riskPct} limits={LIMITS.riskPct} show={(v) => v + '%'} set={(riskPct) => set({ riskPct })} />
        <Step label="Losing rounds per day" hint="Then it stops until tomorrow" value={c.dayLossRounds} limits={LIMITS.dayLossRounds} show={String} set={(dayLossRounds) => set({ dayLossRounds })} />
        <Step label="Loss per day" value={c.dayLossPct} limits={LIMITS.dayLossPct} show={(v) => v + '%'} set={(dayLossPct) => set({ dayLossPct })} />
        <Step label="Lock after a drop of" hint="Measured from the best balance" value={c.dropPct} limits={LIMITS.dropPct} show={(v) => v + '%'} set={(dropPct) => set({ dropPct })} />
        <Step label="Rest after a loss" value={c.pauseAfterLoss} limits={LIMITS.pauseAfterLoss} show={(v) => v + ' min'} set={(pauseAfterLoss) => set({ pauseAfterLoss })} />
        <button type="button" class="plain wide" onClick={() => { set({ ...DEFAULTS }); s.say('Settings are back to normal'); }}>Back to the standard settings</button>
      </Card>
      <Card title="App">
        <Pick label="Look" value={s.prefs.theme} set={(theme) => s.setPrefs({ theme })} options={[['auto', 'Automatic'], ['dark', 'Dark'], ['light', 'Light']]} />
        <Switch id="alerts" label="Alerts" hint={shell.notify === 'denied' ? 'Blocked. Allow notifications for QuadBasket in the device settings first' : 'A message when a round opens or closes'} on={s.prefs.alerts && shell.notify !== 'denied'}
          set={(v) => { if (v && shell.notify === 'denied') { s.say('Allow notifications for QuadBasket in the device settings first'); return; } if (v && shell.notify !== 'granted') askNotify(); s.setPrefs({ alerts: v }); }} />
        {canStayAwake && <Switch id="bg" label={desktop ? 'Keep running when closed' : 'Keep running with the screen off'} hint={desktop ? 'Closing the window hides it next to the clock' : 'Shows a small silent notice while it runs. Uses some battery'} on={s.prefs.background}
          set={(v) => { if (v && shell.notify === 'ask') askNotify(); s.setPrefs({ background: v }); }} />}
        {platform === 'ios' && <p class="hint">Apple does not let apps like this run in the background. It catches up when you open it.</p>}
      </Card>
      <Card title="Your practice account">
        <Row icon="replay" name="Start a new practice account" go={() => s.show({ kind: 'restart' })} />
        <Row icon="save" name="Save a copy of everything" go={() => saveText('quadbasket-backup.json', 'application/json', JSON.stringify({ settings: s.settings, bot: s.state }, null, 1))} />
        <Row icon="alert" name="Erase everything from this device" go={() => s.show({ kind: 'erase' })} />
      </Card>
      <Card title="About">
        <Row icon="open" name="Get help or report a problem" go={() => open(LINKS.help)} />
        <Row icon="open" name="Look for a newer version" go={() => open(LINKS.releases)} />
        <Row icon="lock" name="Privacy" go={() => s.show({ kind: 'legal', page: 'privacy' })} />
        <Row icon="book" name="Terms and risk notice" go={() => s.show({ kind: 'legal', page: 'terms' })} />
        <Row icon="list" name="Credits and licences" go={() => s.show({ kind: 'legal', page: 'credits' })} />
        <p class="hint">QuadBasket {VERSION}. The bot on the Home screen uses practice money. It trades your broker account only if you connect one. Not financial advice.</p>
      </Card>
    </div>
  );
}
