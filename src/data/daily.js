// Daily plan and report helpers.
import { addDaysIso } from './dates'
import { dayItems } from './todos'

/** How many to-dos someone finished on a day. */
export const finishedOn = (lists, memberId, date) => dayItems(lists, memberId, date).filter((i) => i.done).length

// Sequential scale (one hue, light to dark) for the heatmap cells: to-dos finished in a day.
export const HEAT = [[0, 'None', 'bg-zinc-800'], [1, '1–2', 'bg-brand-500/20'], [3, '3–4', 'bg-brand-500/45'], [5, '5–7', 'bg-brand-500/75'], [8, '8 or more', 'bg-brand-500']]
export const heatCell = (n) => HEAT.findLast(([from]) => n >= from)[2]

/** The `n` days ending on `end`, oldest first. */
export const lastDays = (end, n) => Array.from({ length: n }, (_, i) => addDaysIso(end, i - n + 1))
export const isWeekend = (iso) => [0, 6].includes(new Date(iso + 'T00:00:00').getDay())

/** Summary of one person's to-dos and reports over some days. */
export const periodStats = (reports, lists, memberId, days) => {
  const mine = reports.filter((r) => r.memberId === memberId && days.includes(r.date))
  const sent = mine.filter((r) => r.submittedAt)
  const done = days.reduce((n, d) => n + finishedOn(lists, memberId, d), 0)
  return { sent: sent.length, done, blockers: sent.filter((r) => r.blockers?.trim()).length }
}
