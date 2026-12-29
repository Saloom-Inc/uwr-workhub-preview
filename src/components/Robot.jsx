import { useEffect, useRef } from 'react'

/** WorkHub's robot. Its eyes follow the pointer; `happy` gives it a smile. */
export default function Robot({ size = 36, happy = true, className = '', head = 'var(--robot-head, var(--color-sun))', ink = 'var(--robot-ink, var(--color-board))' }) {
  const svg = useRef(null)
  const eyes = useRef(null)
  useEffect(() => {
    let frame = 0
    const look = (e) => {
      if (e.pointerType === 'touch') return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!svg.current || !eyes.current) return
        const r = svg.current.getBoundingClientRect()
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
        const far = Math.hypot(dx, dy) || 1
        const reach = Math.min(1, far / 160)
        eyes.current.setAttribute('transform', `translate(${((dx / far) * 3.2 * reach).toFixed(2)} ${((dy / far) * 2.6 * reach).toFixed(2)})`)
      })
    }
    window.addEventListener('pointermove', look, { passive: true })
    return () => { window.removeEventListener('pointermove', look); cancelAnimationFrame(frame) }
  }, [])
  return (
    <svg ref={svg} width={size} height={size} viewBox="0 0 48 48" fill="none" className={`robot shrink-0 ${className}`} aria-hidden="true">
      <path d="M24 14V8" stroke={head} strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="24" cy="6.5" r="3" fill={head} />
      <rect x="3.5" y="22" width="4" height="9" rx="2" fill={head} />
      <rect x="40.5" y="22" width="4" height="9" rx="2" fill={head} />
      <rect x="8" y="13" width="32" height="27" rx="9" fill={head} />
      <g ref={eyes}>
        <circle className="robot-eye" cx="18" cy="24.5" r="3.4" fill={ink} />
        <circle className="robot-eye" cx="30" cy="24.5" r="3.4" fill={ink} />
      </g>
      <path d={happy ? 'M19 32.5q5 4 10 0' : 'M20 33.5h8'} stroke={ink} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}
