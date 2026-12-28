// To-dos: reading what someone types, repeating, and what counts for a day's plan.
import { addDaysIso, mondayOf, toIso, today } from './dates'
import { isLeaf, pathOf } from './outline'

export const REPEATS = [['', 'Does not repeat'], ['day', 'Every day'], ['weekday', 'Every weekday'], ['week', 'Every week'], ['month', 'Every month']]
export const repeatLabel = (r) => REPEATS.find(([k]) => k === r)?.[1] ?? ''

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)'
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const BEFORE = '(?:^|\\s+)(?:(?:on|by|for|due|from)\\s+)?'
const ends = (body) => new RegExp(`${BEFORE}${body}$`, 'i')

/** The next date that falls on this weekday, today included. */
const nextDay = (name, from) => {
  const want = DAYS.findIndex((d) => d.startsWith(name.toLowerCase().slice(0, 3)))
  return addDaysIso(from, (want - new Date(from + 'T00:00:00').getDay() + 7) % 7)
}
const dateOf = (dayNo, month, from) => {
  const y = Number(from.slice(0, 4)), m = MONTHS.indexOf(month.toLowerCase().slice(0, 3))
  const d = new Date(y, m, Number(dayNo))
  if (d.getMonth() !== m) return '' // 31 Feb
  return toIso(d) < from ? toIso(new Date(y + 1, m, Number(dayNo))) : toIso(d)
}

const RULES = [
  [/(?:^|\s)!$/, () => ({ important: true })],
  [ends('today'), (_, t) => ({ due: t })],
  [ends('(?:tomorrow|tmrw)'), (_, t) => ({ due: addDaysIso(t, 1) })],
  [ends('next week'), (_, t) => ({ due: addDaysIso(nextDay('mon', addDaysIso(t, 1)), 0) })],
  [ends('someday'), () => ({ due: '' })],
  [ends('(?:every ?day|daily)'), (_, t) => ({ repeat: 'day', due: t })],
  [ends('every weekday'), (_, t) => ({ repeat: 'weekday', due: skipWeekend(t) })],
  [ends('(?:every week|weekly)'), (_, t) => ({ repeat: 'week', due: t })],
  [ends('(?:every month|monthly)'), (_, t) => ({ repeat: 'month', due: t })],
  [ends(`every ${DAY}`), (m, t) => ({ repeat: 'week', due: nextDay(m[1], t) })],
  [ends(DAY), (m, t) => ({ due: nextDay(m[1], t) })],
  [ends(`(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}`), (m, t) => { const due = dateOf(m[1], m[2], t); return due && { due } }],
  [ends(`${MONTH} (\\d{1,2})(?:st|nd|rd|th)?`), (m, t) => { const due = dateOf(m[2], m[1], t); return due && { due } }],
]

/**
 * "Call the school tomorrow !" becomes { title: 'Call the school', due, important }.
 * Only words at the very end are read, so "Prepare Monday class kits" keeps its Monday.
 */
export function readTodo(text, from = today()) {
  let title = text.trim().replace(/\s+/g, ' ')
  const got = {}
  for (let again = true; again;) {
    again = false
    for (const [re, make] of RULES) {
      const m = title.match(re)
      const rest = m && title.slice(0, m.index).trim()
      const found = rest && make(m, from)
      if (!found || Object.keys(found).some((k) => k in got && !(k === 'due' && 'repeat' in found))) continue
      Object.assign(got, { ...found, ...('due' in got && { due: got.due }) }); title = rest; again = true
      break
    }
  }
  return { title, ...got }
}

const skipWeekend = (iso) => { let d = iso; while ([0, 6].includes(new Date(d + 'T00:00:00').getDay())) d = addDaysIso(d, 1); return d }

/** When a repeating to-do comes back: the first turn after today. */
export function nextDue(due, repeat, from = today()) {
  const base = due || from
  if (repeat === 'month') {
    const [y, m, d] = base.split('-').map(Number)
    for (let i = 1; ; i++) {
      const last = new Date(y, m - 1 + i + 1, 0).getDate()
      const next = toIso(new Date(y, m - 1 + i, Math.min(d, last)))
      if (next > from) return next
    }
  }
  const step = repeat === 'week' ? 7 : 1
  let next = addDaysIso(base, step)
  while (next <= from) next = addDaysIso(next, step)
  return repeat === 'weekday' ? skipWeekend(next) : next
}

/** The day a moment falls on, where this person is. */
export const dayOf = (stamp) => (stamp ? toIso(new Date(stamp)) : '')

/** One person's to-dos for a day: what they finished that day, plus dated ones that were due by then and still open. */
export const dayItems = (lists, memberId, date) => lists.filter((l) => l.memberId === memberId).flatMap((l) => l.lines.flatMap((x, i) => {
  if (!x.text.trim() || !isLeaf(l.lines, i)) return []
  const doneOn = dayOf(x.doneAt), done = doneOn === date
  if (!done && !(x.due && x.due <= date && (!doneOn || doneOn > date))) return []
  return [{ id: x.id, title: [...pathOf(l.lines, i), x.text.trim()].join(': '), due: x.due, done }]
}))

/** The list someone is working from now. */
export const latestList = (lists, memberId) => lists.filter((l) => l.memberId === memberId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]

/** "To-do 28 Dec – 3 Jan", or with the same month said once. */
export const weekTitle = (date = today()) => {
  const a = mondayOf(date), b = addDaysIso(a, 6), d = (iso) => Number(iso.slice(8)), m = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { month: 'short' })
  return `To-do ${d(a)}${m(a) === m(b) ? '' : ` ${m(a)} `}–${m(a) === m(b) ? '' : ' '}${d(b)} ${m(b)}`
}
