import { useState } from 'preact/hooks';
import { nextWindow } from '../bot/clock';
import { LEGS, PAIRS, PAIR_IDS, type PairId } from '../bot/engine';
import { cash, clock, dayName, signed, span, tone } from '../format';
import { useStore } from '../store';
import { Baskets } from '../ui/baskets';
import { Card, Spark, Switch } from '../ui/bits';
import { Icon } from '../ui/icons';
import { BrokerCard } from './broker';
import { Chart } from './chart';

/** What the bot is waiting for, in plain words. */
export function waiting(id: PairId, s: ReturnType<typeof useStore>): string {
  const now = s.now();
  const p = s.state.pairs[id];
  if (p?.round) return `Round running, ${signed(s.bot.roundNow(id))}`;
  switch (s.bot.blocked(id, now)) {
    case 'off': return 'Not watched';
    case 'locked': return 'Locked';
    case 'paused': return 'Bot is off';
    case 'balance': return 'Balance too small';
    case 'day': return 'Daily limit hit, back tomorrow';
    case 'resting': return `Resting after a loss, ${span((s.state.pauseUntil[id] ?? now) - now)}`;
    case 'weekend': return 'Closed for the weekend';
    case 'daychange': return 'Day change, prices are poor';
    case 'hours': return `Opens ${clock(nextWindow(now, s.settings).from)}`;
    default: {
      if (!p || p.bars < 250) return 'Loading prices';
      const no = s.bot.unfit(id, p.price);
      return no === 'spread' ? 'Trade size too big for this target' : no === 'stop' ? 'Stop loss too small for this size' : s.settings.entry === 'smart' ? 'Watching for a dip' : 'Ready for the next round';
    }
  }
}

export function Home() {
  const s = useStore();
  const now = s.now();
  const open = PAIR_IDS.filter((id) => s.state.pairs[id]?.round);
  const [pick, setPick] = useState<PairId | null>(null);
  const [chart, setChart] = useState<PairId | null>(null);
  const id = pick && open.includes(pick) ? pick : open[0];
  const round = id ? s.state.pairs[id]!.round! : null;
  const target = round ? s.bot.roundTarget(round) : 0;
  const value = id ? s.bot.roundNow(id) : 0;
  const w = nextWindow(now, s.settings);
  const smart = s.settings.entry === 'smart';
  const midnight = new Date(now * 1000).setHours(0, 0, 0, 0) / 1000;
  let today = 0;
  for (let i = s.state.done.length - 1; i >= 0 && s.state.done[i].closed >= midnight; i--) today += s.state.done[i].result;
  const all = s.state.balance - s.prefs.startBalance;
  const need = Math.ceil((s.settings.maxLoss * 100) / s.settings.riskPct);
  const small = s.settings.maxLoss > (s.state.balance * s.settings.riskPct) / 100 + 1e-9;

  return (
    <div class="home">
      {s.away && (
        <Card class="away">
          <div><h2>While you were away</h2><p>{s.away.done.length} {s.away.done.length === 1 ? 'round' : 'rounds'} finished since {dayName(s.away.from)}, {clock(s.away.from)}.{s.away.skipped ? ' You were away for more than 30 days, so the bot started fresh from today’s prices.' : ''}</p></div>
          <b class={`num big ${tone(s.away.done.reduce((a, d) => a + d.result, 0))}`}>{signed(s.away.done.reduce((a, d) => a + d.result, 0))}</b>
          <button type="button" class="plain" onClick={() => { const some = s.away!.done.length; s.away = null; if (some) s.go('rounds'); else s.redraw(); }}>{s.away.done.length ? 'See them' : 'OK'}</button>
        </Card>
      )}
      {s.state.locked && <Card class="warn"><div><h2>The bot locked itself</h2><p>The balance fell {s.settings.dropPct}% from its best. Look at your rounds first. Unlock only if you want to go on.</p></div><button type="button" class="plain" onClick={() => { s.bot.unlock(); s.setOn(true); }}>Unlock</button></Card>}
      {small && !s.state.locked && <Card class="warn"><div><h2>Balance too small</h2><p>One lost round could cost {cash(s.settings.maxLoss, 0)}. The bot needs at least {cash(need, 0)} for that. Start a new practice account in Settings.</p></div><button type="button" class="plain" onClick={() => s.show({ kind: 'restart' })}>Start again</button></Card>}

      <Card class="stage">
        {open.length > 1 && <div class="tabs" role="tablist">{open.map((o) => <button key={o} type="button" role="tab" aria-selected={o === id} onClick={() => setPick(o)}>{o}</button>)}</div>}
        <Baskets fills={Array.from({ length: LEGS }, (_, i) => (round && id ? { value: s.bot.legNow(id, i), target: target / LEGS, limit: round.maxLoss / LEGS } : null))} />
        {round && id ? (
          <div class="sum">
            <div><b class={`num huge ${tone(value)}`}>{signed(value)}</b><span>of {cash(target)} on {id}, {round.dir > 0 ? 'buying' : 'selling'} since {clock(round.opened)}</span></div>
            <button type="button" class="plain" disabled={!s.canClose} onClick={() => s.show({ kind: 'close', id })}>{s.canClose ? 'Close now' : 'Needs live prices'}</button>
          </div>
        ) : (
          <div class="sum idle">
            <div>
              <h2>{!s.on ? (s.state.stopped ? 'Switched off after winning' : 'The bot is off') : s.state.locked || small ? 'The bot is not trading' : !w.open ? 'Waiting for the trading hours' : smart ? 'Watching for a dip' : 'Waiting for the next price'}</h2>
              <p>{!s.on ? (s.state.stopped ? `${s.state.stopped} winning trades. Switch it on when you want more.` : 'Switch it on to let it open rounds.') : !w.open ? `Rounds can open again at ${clock(w.from)}, in ${span(w.from - now)}.` : s.settings.hours === 'any' ? 'It may open a round at any time. It waits for a good moment.' : `It may open a round until ${clock(w.to)}.`}</p>
              <p class="hint">Each trade: take profit {cash(s.settings.cash === 'each' ? s.settings.target : s.settings.target / 4)}, stop loss {cash(s.settings.maxLoss / 4)}{s.settings.cash === 'each' && s.settings.lockAt > 0 ? `. Once ${cash(s.settings.lockAt)} up, it keeps ${cash(s.settings.lockTo)}` : ''}</p>
            </div>
          </div>
        )}
      </Card>

      <BrokerCard />

      <Card class="money">
        <div class="balance"><span>Practice balance</span><b class="num huge">{cash(s.state.balance)}</b>
          <p><span class={'num ' + tone(today)}>{signed(today)}</span> today, <span class={'num ' + tone(all)}>{signed(all)}</span> all time</p></div>
        <Switch id="bot" on={s.on} set={(v) => s.setOn(v)} label={s.on ? 'Bot is on' : 'Bot is off'} hint={s.on ? 'It opens and closes rounds by itself' : 'It opens no new rounds'} />
      </Card>

      <Card title="Markets" class="markets" side={<span class="hint">Tap for chart</span>}>
        {s.feedNote && <p class="hint">{s.feedNote}. Trying again.</p>}
        <ul>
          {s.settings.pairs.map((p) => {
            const list = s.recent[p]?.slice(-60) ?? [];
            const last = list[list.length - 1]?.c;
            const up = list.length > 1 && last! >= list[0].o;
            return (
              <li key={p}>
                <div><b>{p}</b><span>{PAIRS[p].name}</span></div>
                <Spark values={list.map((c) => c.c)} up={up} />
                <div class="right"><b class="num">{last ? last.toFixed(PAIRS[p].digits) : '…'}</b><span>{waiting(p, s)}</span></div>
                <button type="button" class="market-open" aria-label={`Open ${p} chart`} onClick={() => setChart(p)} />
              </li>
            );
          })}
        </ul>
      </Card>

      {s.state.count < 3 && (
        <Card class="helpers">
          <button type="button" class="link" onClick={() => s.go('guide')}><Icon n="book" /><span><b>New here? Start with the guide</b>Every word and button, explained simply</span><Icon n="right" size={18} /></button>
          <button type="button" class="link" onClick={() => s.openTool('replay')}><Icon n="replay" /><span><b>Do not want to wait?</b>Replay the last 60 days in under a minute</span><Icon n="right" size={18} /></button>
        </Card>
      )}
      {chart && <Chart id={chart} close={() => setChart(null)} />}
    </div>
  );
}
