import { useEffect, useState } from 'preact/hooks';
import { hasMt5 } from './shell';
import { Icon, Mark } from './ui/icons';
import { store, useStore, type Tab } from './store';
import { Home } from './screens/home';
import { Rounds } from './screens/rounds';
import { Replay } from './screens/replay';
import { Guide } from './screens/guide';
import { SettingsPage } from './screens/settings';
import { Welcome } from './screens/welcome';
import { Sheets } from './screens/sheets';
import { Account, AccountIcon, AccountStatus } from './screens/account';

const TABS: [Tab, string, string][] = [['home', 'Home', 'basket'], ['rounds', 'Rounds', 'list'], ['replay', 'Replay', 'replay'], ['guide', 'Guide', 'book'], ['settings', 'Settings', 'gear']];
const STATUS = { live: 'Live', connecting: 'Connecting', offline: 'Offline' } as const;

export function App() {
  const s = useStore();
  // The real account screen lies over the tabs: from Settings, or from its own entry on wide windows.
  const [account, setAccount] = useState(false);
  const openAccount = () => { setAccount(true); scrollTo(0, 0); };
  useEffect(() => setAccount(false), [s.tab]);
  useEffect(() => {
    window.qbBack = () => {
      if (s.sheet) { s.show(null); return true; }
      if (account) { setAccount(false); return true; }
      if (s.prefs.started && s.tab !== 'home') { s.go('home'); return true; }
      return false;
    };
  }, [account]);
  if (!s.prefs.started) return <Welcome />;
  const st = s.feed.status;
  return (
    <div class="shell">
      <header class="top">
        <div class="brand"><Mark /><h1>QuadBasket</h1></div>
        {account ? <AccountStatus /> : <span class={`status ${st}`} role="status"><i />{s.catching && st === 'live' ? 'Catching up' : STATUS[st]}</span>}
      </header>
      <nav aria-label="Main">
        {TABS.map(([id, name, icon]) => (
          <button key={id} type="button" aria-current={!account && s.tab === id ? 'page' : undefined} onClick={() => { setAccount(false); s.go(id); }}><Icon n={icon} size={24} /><span>{name}</span></button>
        ))}
        {hasMt5 && <button type="button" class="wide-only" aria-current={account ? 'page' : undefined} onClick={openAccount}><AccountIcon /><span>Real account</span></button>}
      </nav>
      <main key={account ? 'account' : s.tab} tabIndex={-1}>
        {account ? <Account back={() => setAccount(false)} /> : s.tab === 'home' ? <Home /> : s.tab === 'rounds' ? <Rounds /> : s.tab === 'replay' ? <Replay /> : s.tab === 'guide' ? <Guide /> : <SettingsPage openAccount={openAccount} />}
      </main>
      <Sheets />
      <div class="toasts" role="status" aria-live="polite">{s.toast && <div key={s.toast.id} class={`toast ${s.toast.tone}`}>{s.toast.tone !== 'plain' && <Icon n={s.toast.tone === 'win' ? 'check' : 'alert'} size={18} />}{s.toast.text}</div>}</div>
    </div>
  );
}
export const Twice = () => (
  <div class="welcome"><header><Mark size={34} /><b>QuadBasket</b></header>
    <section><h1>Already open in another tab</h1><p>The bot can only run once. Go to the other tab, or close it and reload this one.</p></section>
    <footer><button type="button" class="main" onClick={() => location.reload()}>Reload</button></footer></div>
);
export { store };
