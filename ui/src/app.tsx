import { useEffect } from 'preact/hooks';
import { Icon, Mark } from './ui/icons';
import { store, useStore, type Tab } from './store';
import { Home } from './screens/home';
import { Rounds } from './screens/rounds';
import { Tools } from './tools/tools';
import { Guide } from './screens/guide';
import { SettingsPage } from './screens/settings';
import { Welcome } from './screens/welcome';
import { Sheets } from './screens/sheets';
import { Account, AccountIcon, AccountStatus } from './screens/account';
import { Broker, BrokerStatus } from './screens/broker';

const TABS: [Tab, string, string][] = [['home', 'Home', 'basket'], ['rounds', 'Rounds', 'list'], ['tools', 'Tools', 'replay'], ['guide', 'Guide', 'book'], ['settings', 'Settings', 'gear']];
const STATUS = { live: 'Live', connecting: 'Connecting', offline: 'Offline' } as const;

export function App() {
  const s = useStore();
  useEffect(() => {
    window.qbBack = () => {
      if (s.sheet) { s.show(null); return true; }
      if (s.over) { s.openOver(s.over === 'mt5' ? 'broker' : null); return true; }
      if (s.tool) { s.openTool(null); return true; }
      if (s.prefs.started && s.tab !== 'home') { s.go('home'); return true; }
      return false;
    };
  }, []);
  if (!s.prefs.started) return <Welcome />;
  const st = s.feed.status;
  return (
    <div class="shell">
      <header class="top">
        <div class="brand"><Mark /><h1>QuadBasket</h1></div>
        {s.over === 'mt5' ? <AccountStatus /> : s.over === 'broker' ? <BrokerStatus /> : <span class={`status ${st}`} role="status"><i />{s.catching && st === 'live' ? 'Catching up' : STATUS[st]}</span>}
      </header>
      <nav aria-label="Main">
        {TABS.map(([id, name, icon]) => (
          <button key={id} type="button" aria-current={!s.over && s.tab === id ? 'page' : undefined} onClick={() => s.go(id)}><Icon n={icon} size={24} /><span>{name}</span></button>
        ))}
        <button type="button" class="wide-only" aria-current={s.over ? 'page' : undefined} onClick={() => s.openOver('broker')}><AccountIcon /><span>My broker</span></button>
      </nav>
      <main key={s.over ?? s.tab + (s.tool ?? '')} tabIndex={-1}>
        {s.over === 'mt5' ? <Account back={() => s.openOver('broker')} /> : s.over === 'broker' ? <Broker /> : s.tab === 'home' ? <Home /> : s.tab === 'rounds' ? <Rounds /> : s.tab === 'tools' ? <Tools /> : s.tab === 'guide' ? <Guide /> : <SettingsPage />}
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
