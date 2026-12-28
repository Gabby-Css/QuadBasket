import { DEFAULTS, PAIRS, PAIR_IDS } from '../bot/engine';
import { cash } from '../format';
import { LINKS } from '../guide';
import { askNotify, canStayAwake, desktop, hasMt5, open, platform, saveText, shell, VERSION } from '../shell';
import { LIMITS, useStore } from '../store';
import { Card, Pick, Step, Switch } from '../ui/bits';
import { Icon } from '../ui/icons';
import { AccountIcon } from './account';

const KNOWN = { GBPUSD: 'Best in the long test', AUDUSD: 'Good in the long test', EURUSD: 'Fair, flat since 2020', USDCAD: 'Made nothing in the test' };

const Row = ({ icon, name, go }: { icon: string; name: string; go: () => void }) => <button type="button" class="link slim" onClick={go}><Icon n={icon} size={20} /><span>{name}</span><Icon n="right" size={18} /></button>;
const PRICE = { GBPUSD: 1.3, AUDUSD: 0.7, EURUSD: 1.1, USDCAD: 1.4 };

const PhoneAccount = () => (
  <Card title="Real account">
    <p class="hint">Real accounts connect through the QuadBasket app for Windows, using MetaTrader 5. On your phone, watch your account in the MetaTrader 5 mobile app.</p>
  </Card>
);

export function SettingsPage({ openAccount }: { openAccount: () => void }) {
  const s = useStore();
  const c = s.settings;
  const set = s.setSettings.bind(s);
  const unfit = c.pairs.map((id) => s.bot.unfit(id, PRICE[id])).find(Boolean);
  const hours = (m: number) => (m % 60 ? `${Math.floor(m / 60)} h 30` : `${m / 60} h`);
  return (
    <div class="page">
      <h1 class="page-title">Settings</h1>
      {hasMt5 && (
        <Card>
          <button type="button" class="link" onClick={openAccount}><AccountIcon /><span><b>Real account (MetaTrader 5)</b>Run the robot on your broker account. Start with a demo</span><Icon n="right" size={18} /></button>
        </Card>
      )}
      <Card title="The bot">
        <Pick label="When to trade" hint={c.entry === 'smart' ? 'Waits for a sharp dip in the evening window. About one round a month on each market.' : 'Always in the market. Lost money in every long test.'} value={c.entry} set={(v) => (v === 'nonstop' ? s.show({ kind: 'nonstop' }) : set({ entry: v }))} options={[['smart', 'Smart'], ['nonstop', 'Non-stop']]} />
        <Pick label="Cash out on" hint={c.cash === 'each' ? `Every trade must earn ${cash(c.target)}, so a full round is ${cash(c.target * 4)}.` : `The four trades added up must earn ${cash(c.target)}. Wins more often, earned less in tests.`} value={c.cash} set={(v) => set({ cash: v })} options={[['each', 'Each trade'], ['total', 'All together']]} />
        <Step label="Profit target" value={c.target} limits={LIMITS.target} show={(v) => cash(v)} set={(target) => set({ target })} />
        <Step label="Max loss per round" value={c.maxLoss} limits={LIMITS.maxLoss} show={(v) => cash(v, 0)} set={(maxLoss) => set({ maxLoss })} />
        <Step label="Trade size" hint="Bigger trades fill the baskets faster, but the spread eats more of each win" value={c.lot} limits={LIMITS.lot} show={(v) => v.toFixed(2)} set={(lot) => set({ lot })} />
        <Step label="Close after" value={c.maxMinutes} limits={LIMITS.maxMinutes} show={hours} set={(maxMinutes) => set({ maxMinutes })} />
        {unfit && <p class="note warn" role="status">{unfit === 'spread' ? 'The bot cannot trade like this: the spread would eat most of the profit. Choose a smaller trade size or a higher target.' : 'The bot cannot trade like this: the max loss is too small for this trade size.'}</p>}
      </Card>
      <Card title="Markets">
        {PAIR_IDS.map((id) => <Switch key={id} id={'m-' + id} label={`${id}, ${PAIRS[id].name}`} hint={KNOWN[id]} on={c.pairs.includes(id)}
          set={(v) => { const pairs = v ? [...c.pairs, id] : c.pairs.filter((x) => x !== id); if (pairs.length) set({ pairs }); else s.say('Keep at least one market on'); }} />)}
      </Card>
      <Card title="Safety limits">
        <Step label="Risk per round" hint="Refuses to trade if the max loss is more of the balance than this" value={c.riskPct} limits={LIMITS.riskPct} show={(v) => v + '%'} set={(riskPct) => set({ riskPct })} />
        <Step label="Losing rounds per day" hint="Then it stops until tomorrow" value={c.dayLossRounds} limits={LIMITS.dayLossRounds} show={String} set={(dayLossRounds) => set({ dayLossRounds })} />
        <Step label="Loss per day" value={c.dayLossPct} limits={LIMITS.dayLossPct} show={(v) => v + '%'} set={(dayLossPct) => set({ dayLossPct })} />
        <Step label="Lock after a drop of" hint="Measured from the best balance" value={c.dropPct} limits={LIMITS.dropPct} show={(v) => v + '%'} set={(dropPct) => set({ dropPct })} />
        <Step label="Rest after a loss" value={c.pauseAfterLoss} limits={LIMITS.pauseAfterLoss} show={(v) => v + ' min'} set={(pauseAfterLoss) => set({ pauseAfterLoss })} />
        <button type="button" class="plain wide" onClick={() => { set({ ...DEFAULTS }); s.say('Settings are back to normal'); }}>Back to the tested settings</button>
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
      {!hasMt5 && <PhoneAccount />}
      <Card title="About">
        <Row icon="open" name="Get help or report a problem" go={() => open(LINKS.help)} />
        <Row icon="open" name="Look for a newer version" go={() => open(LINKS.releases)} />
        <Row icon="lock" name="Privacy" go={() => s.show({ kind: 'legal', page: 'privacy' })} />
        <Row icon="book" name="Terms and risk notice" go={() => s.show({ kind: 'legal', page: 'terms' })} />
        <Row icon="list" name="Credits and licences" go={() => s.show({ kind: 'legal', page: 'credits' })} />
        <p class="hint">QuadBasket {VERSION}. {hasMt5 ? 'The bot on the Home screen uses practice money only.' : 'Practice money only.'} Not financial advice.</p>
      </Card>
    </div>
  );
}
