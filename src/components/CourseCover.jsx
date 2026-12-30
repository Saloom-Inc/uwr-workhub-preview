// Cover pictures for courses, drawn from what the course teaches: blocks, bricks, circuits, code, phones, networks, solids.
// Each course gets its own arrangement from its name, and the parts move when the card is hovered (.cover-host in index.css).
import { courseKind } from '../data/courseArt'

// Artwork inks. They stay the same in light and dark, like the kits themselves.
const C = { sun: 'var(--art-sun)', tomato: 'var(--art-tomato)', blue: 'var(--art-blue)', sky: 'var(--art-sky)', leaf: 'var(--art-leaf)', mint: 'var(--art-mint)', night: 'var(--art-night)', pine: 'var(--art-pine)', lilac: 'var(--art-lilac)', plum: 'var(--art-plum)', peach: 'var(--art-peach)', white: '#ffffff' }
const GROUND = { blocks: C.sun, bricks: 'var(--art-brick)', circuit: C.leaf, code: C.night, app: C.sky, ai: C.lilac, solid: C.peach }
/** Text on a cover: dark ink on light grounds, white on dark ones. */
// eslint-disable-next-line react-refresh/only-export-components
export const coverInk = (c, kind = courseKind(c).key) => (['circuit', 'code', 'bricks'].includes(kind) ? C.white : '#10231b')
// eslint-disable-next-line react-refresh/only-export-components
export const coverGround = (c, kind = courseKind(c).key) => GROUND[kind]

const seeded = (text) => {
  let n = [...String(text)].reduce((a, ch) => Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261)
  return () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296 }
}
const move = (x, y, r = 0) => ({ '--to': `translate(${x}px, ${y}px) rotate(${r}deg)` })

function Blocks({ r }) {
  const inks = [C.tomato, C.blue, C.leaf, C.white, C.blue, C.tomato]
  const shift = Math.floor(r() * 3)
  const rows = [0, 22, 44, 44, 22].map((x, i) => ({ x: 74 + x, w: 96 + Math.floor(r() * 5) * 18, ink: inks[(i + shift) % inks.length] }))
  return rows.map((b, i) => {
    const y = 12 + i * 33
    const top = i ? 'h14l5 6h14l5-6' : 'h38'
    return (
      <g key={i} className="cover-part" style={move((i % 2 ? 1 : -1) * (8 + i * 2), 0)}>
        <path transform={`translate(${b.x} ${y})`} fill={b.ink} d={`M6 0${top}H${b.w - 6}q6 0 6 6v18q0 6-6 6H44l-5 6H25l-5-6H6q-6 0-6-6V6q0-6 6-6z`} />
        <rect x={b.x + 52} y={y + 10} width={b.w - 70} height="11" rx="5.5" fill={b.ink === C.white ? C.sun : C.white} opacity=".9" />
      </g>
    )
  })
}

function Bricks({ r }) {
  const P = 24
  const layout = [[[0, 4, 4, 2], [3, 2, 4, 2], [8, 3, 2, 4], [10, 5, 3, 2]], [[1, 1, 2, 4], [3, 4, 4, 2], [7, 2, 4, 2], [9, 5, 4, 2]], [[0, 5, 4, 2], [2, 2, 2, 3], [5, 3, 4, 2], [9, 1, 2, 4], [10, 5, 3, 2]]][Math.floor(r() * 3)]
  const inks = [C.sun, C.white, C.blue, C.sun, C.mint]
  return (
    <>
      <g fill="#000" opacity=".1">{Array.from({ length: 14 * 8 }, (_, i) => <circle key={i} cx={(i % 14) * P + 12} cy={Math.floor(i / 14) * P + 8} r="6.5" />)}</g>
      <g transform="translate(262 46)"><g className="cover-spin">
        <circle r="30" fill="none" stroke={C.pine} strokeWidth="12" strokeDasharray="9.42 6.29" />
        <circle r="24" fill={C.pine} /><circle r="8" fill={C.tomato} />
      </g></g>
      {layout.map(([x, y, w, h], i) => (
        <g key={i} className="cover-part" style={move(0, -7 - i * 2)}>
          <rect x={x * P + 1} y={y * P - 3} width={w * P - 2} height={h * P - 2} rx="5" fill={inks[i]} />
          <g fill="#000" opacity=".13">{Array.from({ length: w * h }, (_, k) => <circle key={k} cx={(x + (k % w)) * P + 12} cy={(y + Math.floor(k / w)) * P + 9} r="7" />)}</g>
          <g fill={inks[i]}>{Array.from({ length: w * h }, (_, k) => <circle key={k} cx={(x + (k % w)) * P + 12} cy={(y + Math.floor(k / w)) * P + 7.5} r="6.6" />)}</g>
        </g>
      ))}
    </>
  )
}

function CircuitArt({ r }) {
  const cx = 130 + Math.floor(r() * 60), cy = 92
  const pins = [-24, -8, 8, 24]
  const out = pins.map(() => 20 + Math.floor(r() * 26))
  const right = pins.map((p, i) => `M${cx + 44} ${cy + p}h${out[i]}l${Math.abs(p) + 14} ${Math.sign(p) * (Math.abs(p) + 14)}h${40 + i * 9}`)
  const left = pins.map((p, i) => `M${cx - 44} ${cy + p}h-${out[3 - i]}l-${Math.abs(p) + 10} ${Math.sign(p) * (Math.abs(p) + 10)}h-160`)
  const up = [-16, 0, 16].map((p) => `M${cx + p} ${cy - 44}v-60`)
  const down = [-16, 0, 16].map((p) => `M${cx + p} ${cy + 44}v60`)
  const all = [...right, ...left, ...up, ...down]
  return (
    <>
      <g fill="none" stroke={C.sun} strokeWidth="2.6" strokeLinejoin="round" opacity=".75">{all.map((d) => <path key={d} d={d} />)}</g>
      {right.map((d, i) => { const p = pins[i]; return <circle key={d} cx={cx + 44 + out[i] + Math.abs(p) + 14 + 40 + i * 9} cy={cy + p + Math.sign(p) * (Math.abs(p) + 14)} r="6" fill={C.leaf} stroke={C.sun} strokeWidth="2.6" /> })}
      <g fill="none" stroke={C.white} strokeWidth="3" strokeLinecap="round">{all.map((d) => <path key={d} d={d} pathLength="100" className="circuit-pulse" />)}</g>
      <rect x={cx - 44} y={cy - 44} width="88" height="88" rx="10" fill={C.pine} />
      <circle cx={cx - 30} cy={cy - 30} r="4" fill={C.sun} />
      <g className="cover-part" style={{ '--to': 'scale(1.12)' }}>
        <rect x={cx - 20} y={cy - 14} width="40" height="30" rx="8" fill={C.sun} />
        <circle cx={cx - 8} cy={cy + 1} r="3.6" fill={C.pine} /><circle cx={cx + 8} cy={cy + 1} r="3.6" fill={C.pine} />
      </g>
    </>
  )
}

function Code({ r }) {
  const inks = [C.mint, C.sun, C.peach, C.sky, C.white]
  const indent = [0, 1, 1, 2, 2, 1, 0]
  return indent.map((d, i) => {
    let x = 40 + d * 24
    const bits = Array.from({ length: 2 + Math.floor(r() * 3) }, () => { const w = 18 + Math.floor(r() * 46); const at = x; x += w + 8; return { at, w, ink: inks[Math.floor(r() * inks.length)] } })
    return (
      <g key={i} className="cover-part" style={move(10 + d * 7, 0)}>
        <circle cx="20" cy={25 + i * 22} r="2.6" fill={C.white} opacity=".35" />
        {bits.map((b) => <rect key={b.at} x={b.at} y={20 + i * 22} width={b.w} height="10" rx="5" fill={b.ink} />)}
        {i === 4 && <rect x={x} y={16 + i * 22} width="4" height="18" rx="2" fill={C.sun} className="robot-eye" />}
      </g>
    )
  })
}

function AppArt({ r }) {
  const flip = r() > 0.5
  const phone = (x, y, turn, a, b, to) => (
    <g className="cover-part" style={to}><g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <rect width="86" height="162" rx="15" fill={C.pine} /><rect x="6" y="6" width="74" height="150" rx="10" fill={C.white} />
      <rect x="13" y="14" width="60" height="44" rx="8" fill={a} /><circle cx="62" cy="26" r="6" fill={C.white} opacity=".7" />
      <rect x="13" y="66" width="27" height="27" rx="7" fill={b} /><rect x="46" y="66" width="27" height="27" rx="7" fill={C.sky} />
      <rect x="13" y="101" width="60" height="8" rx="4" fill="#d9e4dc" /><rect x="13" y="115" width="40" height="8" rx="4" fill="#d9e4dc" />
      <rect x="13" y="131" width="60" height="16" rx="8" fill={C.leaf} />
    </g></g>
  )
  return <>{phone(172, 26, 10, flip ? C.blue : C.sun, C.tomato, move(10, -8, 3))}{phone(72, 42, -9, flip ? C.tomato : C.blue, C.sun, move(-10, -10, -3))}</>
}

function Net({ r }) {
  const layers = [[2, 3][Math.floor(r() * 2)], 4, [3, 5][Math.floor(r() * 2)], 2]
  const at = (l, i) => [48 + l * 75, 90 + (i - (layers[l] - 1) / 2) * (150 / Math.max(layers[l], 3.4))]
  const nodes = layers.flatMap((n, l) => Array.from({ length: n }, (_, i) => ({ l, p: at(l, i), hot: r() > 0.62 })))
  const edges = nodes.flatMap((a) => nodes.filter((b) => b.l === a.l + 1).map((b) => `M${a.p}L${b.p}`))
  return (
    <>
      <g stroke={C.plum} strokeWidth="1.8" opacity=".45">{edges.map((d) => <path key={d} d={d} />)}</g>
      <g stroke={C.white} strokeWidth="3.4" strokeLinecap="round" fill="none">{edges.filter((_, i) => i % 3 === 0).map((d) => <path key={d} d={d} pathLength="100" className="circuit-pulse" />)}</g>
      {nodes.map((n, i) => <circle key={i} className="cover-part" style={{ '--to': 'scale(1.22)', transitionDelay: `${n.l * 70}ms` }} cx={n.p[0]} cy={n.p[1]} r="12" fill={n.hot ? C.sun : C.plum} stroke={C.plum} strokeWidth="3" />)}
    </>
  )
}

function Solid({ r }) {
  const S = 34, h = S * 0.5, w = S * 0.866
  const tones = [[C.white, C.sun, C.tomato], [C.mint, C.leaf, C.pine], [C.sky, C.blue, C.plum]]
  const base = Math.floor(r() * 3)
  const cube = (x, y, z, i) => {
    const cx = 160 + (x - y) * w, cy = 106 + (x + y) * h - z * S
    const [top, left, right] = tones[(base + i) % 3]
    return (
      <g key={`${x}${y}${z}`} className="cover-part" style={{ ...move((x - y) * 9, (x + y) * 4 - z * 12 - 3), transitionDelay: `${i * 35}ms` }}>
        <path fill={top} d={`M${cx} ${cy - S}l${w} ${h}l${-w} ${h}l${-w} ${-h}z`} />
        <path fill={left} d={`M${cx - w} ${cy - S + h}l${w} ${h}v${S}l${-w} ${-h}z`} />
        <path fill={right} d={`M${cx + w} ${cy - S + h}l${-w} ${h}v${S}l${w} ${-h}z`} />
      </g>
    )
  }
  const list = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [0, 1, 1], [0, 0, 2]].sort((a, b) => a[2] - b[2] || a[0] + a[1] - b[0] - b[1])
  return list.map(([x, y, z], i) => cube(x, y, z, i))
}

const ART = { blocks: Blocks, bricks: Bricks, circuit: CircuitArt, code: Code, app: AppArt, ai: Net, solid: Solid }

/** `kind` overrides the guess, for a folder that belongs to a course. */
export default function CourseCover({ course, kind, className = '', align = 'xMidYMid' }) {
  const key = kind || courseKind(course).key
  const Art = ART[key]
  return (
    <div aria-hidden="true" className={`overflow-hidden ${className}`} style={{ background: GROUND[key] }}>
      <svg viewBox="0 0 320 180" preserveAspectRatio={`${align} slice`} className="h-full w-full"><Art r={seeded(course.name)} /></svg>
    </div>
  )
}
