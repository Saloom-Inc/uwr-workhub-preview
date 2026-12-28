import { Badge as AxBadge } from '@astryxdesign/core/Badge'
import { useLocation } from 'react-router-dom'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { STATUS_STYLE, PRIORITY_STYLE } from '../../data/constants'
import { pageMeta } from '../../data/nav'
import Robot from '../Robot'

// Shared primitives, built on Astryx components so every page reads the same tokens.
export const Badge = ({ value, kind = 'status' }) => {
  const map = kind === 'priority' ? PRIORITY_STYLE : STATUS_STYLE
  return <AxBadge label={value} variant={map[value]?.variant ?? 'neutral'} />
}

const AVATAR_SIZES = { 4: 16, 5: 20, 6: 24, 7: 28, 8: 32, 9: 36, 10: 40, 11: 48, 12: 48 }
/** Initials on a colour that always belongs to the same name. */
export const Avatar = ({ name = '?', size = 'h-7 w-7' }) => {
  const px = AVATAR_SIZES[Number(/h-(\d+)/.exec(size)?.[1])] ?? 28
  const words = name.trim().split(/\s+/)
  const initials = ((words[0]?.[0] || '?') + (px >= 24 && words.length > 1 ? words.at(-1)[0] : '')).toUpperCase()
  const tint = ([...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 8) + 1
  return (
    <span role="img" aria-label={name} title={name} className="inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none text-on-sun"
      style={{ width: px, height: px, fontSize: Math.max(8, Math.round(px * 0.38)), background: `var(--color-tint-${tint})` }}>{initials}</span>
  )
}

export const PageHeader = ({ title, subtitle, action }) => {
  const Icon = pageMeta(useLocation().pathname)?.icon
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        {Icon && <span className="hidden h-13 w-13 shrink-0 items-center justify-center rounded-lg bg-board text-sun sm:flex print:hidden"><Icon size={24} strokeWidth={1.9} aria-hidden="true" /></span>}
        <div className="min-w-0">
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="mt-1.5 max-w-3xl text-sm text-zinc-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function Modal({ open, title, onClose, children, width = 520 }) {
  if (!open) return null
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose() }} width={width} purpose="form" maxHeight="88dvh">
      {/* Header stays put; long forms scroll inside the content area. */}
      <Layout
        header={<DialogHeader title={title} onOpenChange={(o) => { if (!o) onClose() }} />}
        content={<LayoutContent padding={0}><div className="px-6 pb-6 pt-1">{children}</div></LayoutContent>}
      />
    </Dialog>
  )
}

/**
 * Generic form driven by a field list.
 * field: { name, label, type: 'text'|'textarea'|'date'|'time'|'number'|'select', options: [values] or [{value,label}], full }
 */
export function RecordForm({ fields, initial, onSubmit, onDelete, submitLabel = 'Save' }) {
  const handle = (e) => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    fields.forEach((f) => { if (f.type === 'number') data[f.name] = Number(data[f.name] || 0) })
    onSubmit(data)
  }
  return (
    <form onSubmit={handle} className="grid grid-cols-2 gap-3">
      {fields.map((f) => (
        <div key={f.name} className={f.full || f.type === 'textarea' ? 'col-span-2' : 'col-span-2 sm:col-span-1'}>
          <label className="label" htmlFor={f.name}>{f.label}</label>
          {f.type === 'select' ? (
            <select id={f.name} name={f.name} defaultValue={initial?.[f.name] ?? ''} className="input">
              {f.allowEmpty && <option value="">None</option>}
              {f.options.map((o) => {
                const opt = typeof o === 'string' ? { value: o, label: o } : o
                return <option key={opt.value} value={opt.value}>{opt.label}</option>
              })}
            </select>
          ) : f.type === 'textarea' ? (
            <textarea id={f.name} name={f.name} rows={3} defaultValue={initial?.[f.name] ?? ''} className="input" />
          ) : (
            <input
              id={f.name} name={f.name} type={f.type || 'text'} required={f.required} step={f.step} placeholder={f.placeholder}
              defaultValue={initial?.[f.name] ?? ''} className="input"
            />
          )}
        </div>
      ))}
      <div className="col-span-2 mt-2 flex items-center justify-between">
        {onDelete ? <button type="button" onClick={onDelete} className="btn text-rose-400 hover:bg-rose-500/10">Delete</button> : <span />}
        <button type="submit" className="btn-primary">{submitLabel}</button>
      </div>
    </form>
  )
}

export const EmptyState = ({ text }) => (
  <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-zinc-700 px-6 py-9 text-center text-sm text-zinc-500">
    <Robot size={44} happy={false} head="var(--color-border-emphasized)" ink="var(--color-background-body)" />
    <p className="max-w-sm">{text}</p>
  </div>
)
