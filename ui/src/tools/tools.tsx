/** The Tools tab: research and practice for crypto, forex and gold. Nothing here places a real order. */
import { Replay } from '../screens/replay';
import { useStore, type Tool } from '../store';
import { Card } from '../ui/bits';
import { Icon } from '../ui/icons';
import { Check, Find, WalletLook } from './market';
import { Journal, PaperTrade, SizeCalc } from './practice';
import { Page } from './parts';
import { Trainer } from './trainer';
import './tools.css';

const GROUPS: [string, [Tool, string, string, string][]][] = [
  ['Crypto research (Solana)', [
    ['find', 'list', 'Find tokens', 'See what is trending or brand new'],
    ['check', 'alert', 'Check a token', 'Look for traps before anything else'],
    ['wallet', 'book', 'Look up a wallet', 'See what a public address holds'],
    ['journal', 'save', 'Journal', 'Your saved checks, with export'],
  ]],
  ['Practice with pretend money', [
    ['paper', 'basket', 'Paper trading', 'Buy and sell tokens with no wallet'],
    ['train', 'replay', 'Chart trainer', 'Gold, forex and tokens, candle by candle'],
    ['replay', 'list', 'Robot replay', 'Watch the robot trade past prices'],
  ]],
  ['Plan a trade', [['size', 'gear', 'Trade size', 'How much to trade for a chosen risk']]],
];

export function Tools() {
  const s = useStore();
  switch (s.tool) {
    case 'find': return <Find />;
    case 'check': return <Check />;
    case 'wallet': return <WalletLook />;
    case 'journal': return <Journal />;
    case 'paper': return <PaperTrade />;
    case 'train': return <Trainer />;
    case 'replay': return <Page title="Robot replay"><Replay /></Page>;
    case 'size': return <SizeCalc />;
  }
  return (
    <div class="page tools">
      <h1 class="page-title">Tools</h1>
      <p class="note">For learning and research. Nothing here places a real order, and the robot does not use these tools.</p>
      {GROUPS.map(([title, list]) => (
        <Card key={title} title={title}>
          {list.map(([id, icon, name, hint]) => (
            <button key={id} type="button" class="link" onClick={() => s.openTool(id)}><Icon n={icon} size={22} /><span><b>{name}</b>{hint}</span><Icon n="right" size={18} /></button>
          ))}
        </Card>
      ))}
      <Card>
        <button type="button" class="link" onClick={() => s.openGuide('tools')}><Icon n="book" size={22} /><span><b>How to use these</b>Step by step, for crypto, forex and gold traders</span><Icon n="right" size={18} /></button>
      </Card>
    </div>
  );
}
