/** The four baskets. Each is one trade: green rises to the rim at the target, red drains when the trade is below zero. */
import { signed, tone } from '../format';

export interface Fill { value: number; target: number; limit: number; done?: boolean }
const BODY = 'M9 30h82l-9.500 58a9 9 0 0 1-8.900 7.500H27.400a9 9 0 0 1-8.900-7.500z';

function Basket({ fill, i }: { fill: Fill | null; i: number }) {
  const v = fill?.value ?? 0;
  const part = !fill ? 0 : v >= 0 ? Math.min(1, v / fill.target) : Math.min(1, -v / fill.limit);
  const level = fill ? Math.max(0.05, part) : 0;
  const red = v < 0;
  return (
    <div class={`basket ${fill ? (red ? 'is-red' : 'is-green') : 'is-empty'} ${fill && v >= fill.target ? 'is-full' : ''}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <clipPath id={`b${i}`}><path d={BODY} /></clipPath>
          <pattern id={`w${i}`} width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(45 50 60)">
            <path d="M-1 6.500h15" class="weave-a" /><path d="M6.500-1v5M6.500 9v5" class="weave-b" />
          </pattern>
          <pattern id={`h${i}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><path d="M0 3h6" class="hatch" /></pattern>
        </defs>
        <path d="M27 29a23 25 0 0 1 46 0" class="handle" />
        <g clip-path={`url(#b${i})`}>
          <rect x="0" y="26" width="100" height="72" class="inside" />
          <g class="level" style={{ transform: `translateY(${(1 - level) * 68}px)` }}>
            <rect x="0" y="29" width="100" height="72" class="juice" />
            {red && <rect x="0" y="29" width="100" height="72" fill={`url(#h${i})`} />}
            <path d="M0 31q12.500-4 25 0t25 0 25 0 25 0v5H0z" class="wave" />
          </g>
          <rect x="0" y="26" width="100" height="72" fill={`url(#w${i})`} />
        </g>
        <path d={BODY} class="edge" />
        <rect x="4" y="25" width="92" height="9.500" rx="4.750" class="rim" />
        <path d="M12 29.700h76" class="rim-line" />
      </svg>
      <b class={`num ${fill ? tone(v) : ''}`}>{fill ? signed(v) : 'Empty'}</b>
      <span>Trade {i + 1}</span>
    </div>
  );
}

export function Baskets({ fills }: { fills: (Fill | null)[] }) {
  const label = fills.every((f) => !f) ? 'All four baskets are empty' : fills.map((f, i) => `Trade ${i + 1}: ${f ? signed(f.value) : 'empty'}`).join(', ');
  return <div class="baskets" role="img" aria-label={label}>{fills.map((f, i) => <Basket key={i} fill={f} i={i} />)}</div>;
}
