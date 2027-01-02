// Choosing the colour of a bar in the timeline.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { BAR_COLORS } from '../data/constants'

/** The colours in a row. '' is the usual colour. */
export function Swatches({ value = '', usual, onChange, disabled }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {[['', 'Usual colour', usual], ...BAR_COLORS].map(([k, name, hex]) => (
        <button key={k} type="button" disabled={disabled} aria-pressed={value === k} aria-label={name} title={name} onClick={() => onChange(k)}
          className={`flex h-7 w-7 items-center justify-center rounded-full ring-inset enabled:hover:bg-white/[0.08] ${value === k ? 'ring-2 ring-zinc-100' : ''}`}>
          <span aria-hidden="true" className={`flex h-[18px] w-[18px] items-center justify-center ${k ? 'rounded-full' : 'rounded-[4px]'}`} style={{ background: hex }}>{value === k && <Check size={12} strokeWidth={3} className="text-snow" />}</span>
        </button>
      ))}
    </span>
  )
}

/** A dot in the row that opens the colours next to it. */
export default function BarColor({ name, value, color, usual, onChange }) {
  const dot = useRef(null), box = useRef(null)
  const [open, setOpen] = useState(false)
  const close = (back) => { setOpen(false); if (back) dot.current?.focus() }
  useLayoutEffect(() => {
    if (!open) return undefined
    // Beside the dot, inside the screen, also while the page scrolls under it.
    const place = () => {
      const r = dot.current.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h, style } = box.current
      style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`
      style.top = `${Math.max(8, r.bottom + 4 + h > window.innerHeight ? r.top - h - 4 : r.bottom + 4)}px`
    }
    place()
    box.current.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
    window.addEventListener('scroll', place, true); window.addEventListener('resize', place)
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place) }
  }, [open])
  useEffect(() => {
    if (!open) return undefined
    const out = (e) => { if (!box.current?.contains(e.target) && !dot.current?.contains(e.target)) setOpen(false) }
    window.addEventListener('pointerdown', out)
    return () => window.removeEventListener('pointerdown', out)
  }, [open])
  return (
    <>
      <button ref={dot} type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} aria-label={`Bar colour of ${name}`} title="Bar colour" className="flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-white/[0.08] max-sm:hidden">
        <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: color }} />
      </button>
      {open && createPortal(
        <div ref={box} role="dialog" aria-label={`Bar colour of ${name}`} className="anim-pop panel fixed z-50 w-[184px] p-2 shadow-xl"
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(true) } }} onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== dot.current) setOpen(false) }}>
          <p className="px-1 pb-1.5 text-xs text-zinc-500">Bar colour. The square is the usual one.</p>
          <Swatches value={value} usual={usual} onChange={(k) => { onChange(k); close(true) }} />
        </div>, document.body)}
    </>
  )
}
