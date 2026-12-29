import { useEffect, useState } from 'preact/hooks';
import { useStore } from '../store';
import { Baskets } from '../ui/baskets';
import { Pick, Sheet } from '../ui/bits';
import { Mark } from '../ui/icons';
import { Legal } from './sheets';

/** A short made-up round, so the idea is clear before any words. */
const FILM = [-0.13, -0.2, 0.05, 0.22, 0.18, 0.41, 0.55, 0.48, 0.72, 0.86, 1, 1, 1];

export function Welcome() {
  const s = useStore();
  const [step, setStep] = useState(0);
  const [money, setMoney] = useState(1000);
  const [ok, setOk] = useState(false);
  const [tried, setTried] = useState(false);
  const [legal, setLegal] = useState<'privacy' | 'terms' | null>(null);
  const [f, setF] = useState(matchMedia('(prefers-reduced-motion: reduce)').matches ? 8 : 0);
  useEffect(() => {
    if (step || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setF((n) => (n + 1) % FILM.length), 700);
    return () => clearInterval(t);
  }, [step]);
  useEffect(() => { window.qbBack = () => { if (step) { setStep(step - 1); return true; } return false; }; }, [step]);
  return (
    <div class="welcome">
      <header><Mark size={34} /><b>QuadBasket</b><ol aria-label={`Step ${step + 1} of 3`}>{[0, 1, 2].map((i) => <li key={i} class={i <= step ? 'on' : ''} />)}</ol></header>
      {step === 0 && <section>
        <Baskets fills={[0, 1, 2, 3].map(() => ({ value: FILM[f], target: 1, limit: 3 }))} />
        <h1>Four trades. Four baskets. One robot.</h1>
        <p>The robot opens 4 trades together. Each one aims for $4 and stops at a $10 loss. Once a trade is $1 up, its stop moves into profit. After a winning round the robot switches off until you switch it on.</p>
      </section>}
      {step === 1 && <section>
        <h1>This is practice, with pretend money</h1>
        <ul class="dots"><li><b>Real prices, pretend money.</b> No bank, no card, no sign-up. Practice cannot lose or win real money.</li><li><b>It will lose sometimes.</b> A bad round costs up to $40.</li><li><b>It is patient.</b> Expect about one round a month on each market. Replay shows you months in a minute.</li></ul>
      </section>}
      {step === 2 && <section>
        <h1>How much practice money?</h1>
        <Pick label="Start with" value={money} set={setMoney} options={[[1000, '$1,000'], [2000, '$2,000'], [5000, '$5,000'], [10000, '$10,000']]} />
        <div class="agree"><input id="ok" type="checkbox" checked={ok} aria-invalid={tried && !ok} aria-describedby={tried && !ok ? 'ok-e' : undefined} onChange={(e) => setOk(e.currentTarget.checked)} /><label for="ok">I am 18 or older, and I understand that results here do not promise real profit.</label></div>
        {tried && !ok && <p id="ok-e" class="error" role="alert">Please tick the box to go on.</p>}
        <p class="hint">By starting you accept the <button type="button" class="inline" onClick={() => setLegal('terms')}>terms</button> and <button type="button" class="inline" onClick={() => setLegal('privacy')}>privacy note</button>.</p>
      </section>}
      <footer>
        {step > 0 && <button type="button" class="plain" onClick={() => setStep(step - 1)}>Back</button>}
        <button type="button" class="main" onClick={() => (step < 2 ? setStep(step + 1) : ok ? s.begin(money) : setTried(true))}>{step < 2 ? 'Next' : 'Start practising'}</button>
      </footer>
      {legal && <Sheet title={legal === 'terms' ? 'Terms and risk notice' : 'Privacy'} close={() => setLegal(null)}><Legal page={legal} /></Sheet>}
    </div>
  );
}
