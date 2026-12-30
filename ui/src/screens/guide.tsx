import { useEffect, useState } from 'preact/hooks';
import { GUIDE, type Block } from '../guide';
import { open, saveAsset } from '../shell';
import { useStore } from '../store';
import { Card, Rich } from '../ui/bits';
import { Icon } from '../ui/icons';

const linked = (t: string) => /github\.com|metatrader5\.com|sideloadly\.io/.test(t);
const urlIn = (t: string) => { const m = t.replace(/\*\*/g, '').match(/(github\.com\/[\w./-]+|metatrader5\.com|sideloadly\.io)/); return m ? 'https://' + m[1].replace(/\.$/, '') : ''; };

function View({ b }: { b: Block }) {
  if ('p' in b) return <p><Rich t={b.p} />{linked(b.p) && <Out t={b.p} />}</p>;
  if ('h' in b) return <h3>{b.h}</h3>;
  if ('steps' in b) return <ol class="steps">{b.steps.map((t, i) => <li key={i}><span><Rich t={t} />{linked(t) && <Out t={t} />}</span></li>)}</ol>;
  if ('list' in b) return <ul class="dots">{b.list.map((t, i) => <li key={i}><Rich t={t} /></li>)}</ul>;
  if ('terms' in b) return <dl class="terms">{b.terms.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><Rich t={v} /></dd></div>)}</dl>;
  if ('note' in b) return <p class={`note ${b.tone ?? ''}`}><Rich t={b.note} /></p>;
  if ('table' in b) return <div class="scroll"><table><thead><tr>{b.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{b.table.rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody></table></div>;
  return null; // pictures are only in the PDF: here the real screen is one tap away
}
const Out = ({ t }: { t: string }) => <button type="button" class="inline" onClick={() => open(urlIn(t))}>Open <Icon n="open" size={15} /></button>;

export function Guide() {
  const s = useStore();
  const [at, setAt] = useState<string | null>(s.chapter);
  useEffect(() => { if (s.chapter !== 'what') document.getElementById('c-' + s.chapter)?.scrollIntoView(); s.chapter = 'what'; }, []);
  return (
    <div class="page guide">
      <h1 class="page-title">Guide</h1>
      <Card class="files">
        <p class="lead">Never traded before? Start at 1 and go down. No step is skipped.</p>
        <div class="two">
          <button type="button" class="main" onClick={() => saveAsset('QuadBasket-Guide.pdf', 'QuadBasket-Guide.pdf', 'application/pdf')}><Icon n="save" size={20} />PDF guide</button>
          <button type="button" class="plain" onClick={() => saveAsset('QuadBasket.mq5', 'QuadBasket.mq5', 'text/plain')}><Icon n="save" size={20} />MT5 file</button>
        </div>
      </Card>
      <ol class="chapters">
        {GUIDE.map((c, i) => {
          const on = at === c.id;
          return (
            <li key={c.id} class={on ? 'on' : ''}>
              <h2><button type="button" aria-expanded={on} aria-controls={'c-' + c.id} onClick={() => setAt(on ? null : c.id)}><i class="num">{i + 1}</i><span><b>{c.title}</b>{c.blurb}</span><Icon n="down" size={20} /></button></h2>
              {on && <div id={'c-' + c.id} class="body">{c.blocks.map((b, k) => <View key={k} b={b} />)}</div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
