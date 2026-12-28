// Daily plan and report helpers.
import { addDaysIso } from './dates'
import { dayItems } from './todos'

/** Planned, done and % done for one person's day (null when nothing was planned). */
export const dayScore = (todos, memberId, date) => {
  const items = dayItems(todos, memberId, date)
  const done = items.filter((i) => i.done).length
  return { planned: items.length, done, pct: items.length ? Math.round((done / items.length) * 100) : null }
}

export const scoreWord = (pct) => (pct == null ? 'No plan' : pct >= 80 ? 'Great day' : pct >= 50 ? 'On track' : 'Low')
export const scoreTone = (pct) => (pct == null ? 'text-zinc-500' : pct >= 80 ? 'text-emerald-400' : pct >= 50 ? 'text-amber-400' : 'text-rose-400')

// Sequential scale (one hue, light to dark) for the heatmap cells.
export const heatCell = (pct) =>
  pct == null ? 'bg-zinc-800' : pct >= 90 ? 'bg-brand-500' : pct >= 70 ? 'bg-brand-500/75' : pct >= 50 ? 'bg-brand-500/50' : pct >= 25 ? 'bg-brand-500/30' : 'bg-brand-500/15'

/** The `n` days ending on `end`, oldest first. */
export const lastDays = (end, n) => Array.from({ length: n }, (_, i) => addDaysIso(end, i - n + 1))
export const isWeekend = (iso) => [0, 6].includes(new Date(iso + 'T00:00:00').getDay())

/** Summary of one person's to-dos and reports over some days. */
export const periodStats = (reports, todos, memberId, days) => {
  const mine = reports.filter((r) => r.memberId === memberId && days.includes(r.date))
  const sent = mine.filter((r) => r.submittedAt)
  const scores = days.map((d) => dayScore(todos, memberId, d))
  const planned = scores.reduce((n, x) => n + x.planned, 0), done = scores.reduce((n, x) => n + x.done, 0)
  return { sent: sent.length, planned, done, pct: planned ? Math.round((done / planned) * 100) : null, blockers: sent.filter((r) => r.blockers?.trim()).length }
}
