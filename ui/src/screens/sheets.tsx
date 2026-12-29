import { useState } from 'preact/hooks';
import credits from '../legal/credits.txt?raw';
import privacy from '../legal/privacy.txt?raw';
import terms from '../legal/terms.txt?raw';
import { cash, clock, dayName, signed, span, tone } from '../format';
import { useStore } from '../store';
import { Pick, Rich, Sheet } from '../ui/bits';
import { WHY } from './rounds';

const TEXT = { privacy, terms, credits };
export const Legal = ({ page }: { page: keyof typeof TEXT }) => (
  <div class="legal">{TEXT[page].trim().split(/\n\n+/).map((t, i) => (t.startsWith('# ') ? <h3 key={i}>{t.slice(2)}</h3> : <p key={i}><Rich t={t} /></p>))}</div>
);

export function Sheets() {
  const s = useStore();
  const [money, setMoney] = useState(1000);
  const x = s.sheet;
  const close = () => s.show(null);
  if (!x) return null;
  if (x.kind === 'legal') return <Sheet title={{ privacy: 'Privacy', terms: 'Terms and risk notice', credits: 'Credits and licences' }[x.page]} close={close}><Legal page={x.page} /></Sheet>;
  if (x.kind === 'round') {
    const d = x.done;
    return (
      <Sheet title={`Round ${d.n}`} close={close}>
        <b class={`num huge ${tone(d.result)}`}>{signed(d.result)}</b>
        <dl class="facts">
          <div><dt>Market</dt><dd>{d.pair}, {d.dir > 0 ? 'buying' : 'selling'}</dd></div><div><dt>Opened</dt><dd>{dayName(d.opened)}, {clock(d.opened)}</dd></div>
          <div><dt>Closed</dt><dd>{dayName(d.closed)}, {clock(d.closed)}</dd></div><div><dt>Lasted</dt><dd>{span(d.closed - d.opened)}</dd></div><div><dt>Why it closed</dt><dd>{WHY[d.reason]}</dd></div><div><dt>Balance after</dt><dd class="num">{cash(d.balance)}</dd></div>
        </dl>
      </Sheet>
    );
  }
  if (x.kind === 'close') {
    const v = s.bot.roundNow(x.id);
    return (
      <Sheet title="Close this round now?" close={close}>
        <p>All 4 trades on {x.id} close at the current price. Right now that is <b class={'num ' + tone(v)}>{signed(v)}</b>.</p>
        <div class="two"><button type="button" class="plain" onClick={close}>Keep it open</button><button type="button" class="main" disabled={!s.canClose} onClick={() => { s.closeNow(x.id); close(); }}>Close the round</button></div>
      </Sheet>
    );
  }
  if (x.kind === 'nonstop') {
    return (
      <Sheet title="Non-stop loses money in tests" close={close}>
        <p>It opens a new round as soon as the last one ends. In tests it won about 86% of its rounds and still lost about 90 cents on every round, because each one pays the spread and a loss is ten times a win.</p>
        <p>With practice money it is a good way to see the baskets work.</p>
        <div class="two"><button type="button" class="plain" onClick={() => { s.setSettings({ entry: 'nonstop' }); close(); }}>Try Non-stop</button><button type="button" class="main" onClick={close}>Keep Smart</button></div>
      </Sheet>
    );
  }
  if (x.kind === 'restart') {
    return (
      <Sheet title="Start a new practice account" close={close}>
        <p>Your {s.state.done.length} finished rounds and any open round are removed. Settings stay.</p>
        <Pick label="Start with" value={money} set={setMoney} options={[[1000, '$1,000'], [2000, '$2,000'], [5000, '$5,000'], [10000, '$10,000']]} />
        <div class="two"><button type="button" class="plain" onClick={close}>Cancel</button><button type="button" class="main" onClick={() => { s.restart(money); s.go('home'); s.say(`New practice account with ${cash(money, 0)}`); }}>Start again</button></div>
      </Sheet>
    );
  }
  return (
    <Sheet title="Erase everything?" close={close}>
      <p>Balance, rounds and settings are deleted from this device. This cannot be undone.</p>
      {s.live.rounds.length > 0 && <p class="note warn">Trades are open on your Exness account. They stay there with their stop loss and take profit, and the app will no longer watch them.</p>}
      <div class="two"><button type="button" class="plain" onClick={close}>Cancel</button><button type="button" class="main danger" onClick={() => void s.eraseAll()}>Erase everything</button></div>
    </Sheet>
  );
}
