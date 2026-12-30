/** A building plan: the project's key in big letters, and beams that go up as its tasks get done. */
const GROUNDS = { Operations: ['var(--art-sun)', 'var(--art-pine)', 'var(--art-tomato)'], Technical: ['var(--art-sky)', 'var(--art-night)', 'var(--art-sun)'], Sales: ['var(--art-leaf)', '#ffffff', 'var(--art-sun)'], Marketing: ['var(--art-brick)', '#ffffff', 'var(--art-sun)'] }
export default function ProjectCover({ p, pct }) {
  const [ground, ink, spark] = GROUNDS[p.team] || GROUNDS.Technical
  const built = Math.round((pct / 100) * 12)
  return (
    <span aria-hidden="true" className="flex h-20 justify-between overflow-hidden rounded-t-lg px-5" style={{ background: ground, color: ink }}>
      <span className="cover-part mt-3 h-fit font-display text-[2.25rem] font-bold tracking-tight" style={{ '--to': 'translateX(6px)' }}>{p.key}</span>
      <svg viewBox="0 0 132 100" className="h-20 shrink-0">
        {Array.from({ length: 12 }, (_, i) => {
          const x = (i % 4) * 33 + 1, y = 72 - Math.floor(i / 4) * 27
          return <rect key={i} className={i < built ? 'cover-part' : ''} style={{ '--to': `translateY(${-3 - Math.floor(i / 4) * 5}px)` }} x={x} y={y} width="29" height="23" rx="5" fill={i < built ? (i % 3 === 1 ? spark : ink) : 'none'} stroke={i < built ? 'none' : ink} strokeWidth="1.5" strokeDasharray="4 3" opacity={i < built ? 1 : 0.5} />
        })}
      </svg>
    </span>
  )
}
