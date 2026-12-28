// Competitions: where each one stands, worked out from its dates.
import { daysFromToday, today } from './dates'

export const ENTRY_STATUSES = ['To register', 'Registered', 'Withdrawn']

export const phaseOf = (c, t0 = today()) => {
  const end = c.endDate || c.eventDate
  if (end && end < t0) return 'Finished'
  if (c.eventDate && c.eventDate <= t0) return 'On now'
  if (c.registerBy && c.registerBy >= t0) return 'Registration open'
  return c.registerBy ? 'Preparing' : 'Planned'
}
export const isOver = (c) => phaseOf(c) === 'Finished'

/** "Registration closes in 5 days", in amber or red when it is close and someone is not registered. */
export const closing = (c, waiting) => {
  const n = daysFromToday(c.registerBy)
  if (n === null || isOver(c)) return null
  if (n < 0) return waiting ? { text: `Registration closed, ${waiting} not registered`, tone: 'text-rose-400' } : null
  const text = n === 0 ? 'Registration closes today' : n === 1 ? 'Registration closes tomorrow' : `Registration closes in ${n} days`
  return { text, tone: waiting && n <= 7 ? 'text-rose-400' : waiting && n <= 14 ? 'text-amber-400' : 'text-zinc-400' }
}

/** Coming ones first by date, then finished ones, newest first. */
export const inOrder = (list) => {
  const when = (c) => c.eventDate || c.registerBy || '9999'
  return [...list].sort((a, b) => (isOver(a) - isOver(b)) || (isOver(a) ? when(b).localeCompare(when(a)) : when(a).localeCompare(when(b))))
}
