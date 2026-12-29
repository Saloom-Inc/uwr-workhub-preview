// After-school activities and school programs. Rules live in supabase/v30_schools_photos.sql.
import { addDaysIso, DAY_NAMES, fmtDate, mondayOf, today } from './dates'

export const KINDS = { activity: 'After-school', program: 'School program' }
export const GROUP_STATUSES = ['Active', 'Paused', 'Finished']

const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)
export const scheduleText = (g) => [list([...g.days].sort((a, b) => a - b).map((d) => DAY_NAMES[d])), g.start && (g.end ? `${g.start}–${g.end}` : g.start)].filter(Boolean).join(', ')

const madeOn = (g) => (g.createdAt || '').slice(0, 10)
/** Does an after-school group meet on this day? */
export const meetsOn = (g, iso) => g.kind === 'activity' && g.status === 'Active' && g.days.includes((new Date(`${iso}T00:00:00`).getDay() + 6) % 7)
  && iso >= (g.startDate || '') && iso >= madeOn(g) && (!g.endDate || iso <= g.endDate)

/** A week starts on its Monday, a month on the first. */
export const periodStart = (kind, iso = today()) => (kind === 'month' ? `${iso.slice(0, 7)}-01` : mondayOf(iso))
export const periodText = (kind, start) => (kind === 'month' ? new Date(`${start}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : `Week of ${fmtDate(start)}`)
/** This period and the three before it. */
export const lastPeriods = (kind) => {
  const out = [periodStart(kind)]
  while (out.length < 4) out.push(periodStart(kind, addDaysIso(out.at(-1), -1)))
  return out
}

/** How the reporting of a group stands: { ok, text }. */
export function reportState(g, logs) {
  if (g.status !== 'Active') return { ok: true, text: g.status }
  const mine = logs.filter((l) => l.groupId === g.id)
  if (g.kind === 'program') {
    const ok = mine.some((l) => l.kind === g.reportEvery && l.date === periodStart(g.reportEvery))
    return { ok, text: `This ${g.reportEvery}’s report is ${ok ? 'in' : 'not in yet'}` }
  }
  for (let i = 0; i < 14; i++) {
    const d = addDaysIso(today(), -i)
    if (!meetsOn(g, d)) continue
    const ok = mine.some((l) => l.date === d)
    const ended = Date.parse(`${d}T${g.end || '18:00'}:00+04:00`) <= Date.now()
    if (!ok && !ended) return { ok: true, text: `Meets today${g.start ? ` at ${g.start}` : ''}` }
    return { ok, text: `Report for ${i ? fmtDate(d) : 'today'} is ${ok ? 'in' : 'missing'}`, date: d }
  }
  return { ok: true, text: 'No session in the last two weeks' }
}

/** Who came to a session: { came, of, away }. */
export const cameTo = (l) => {
  const all = Object.entries(l.attendance || {})
  return all.length ? { came: all.filter(([, v]) => v === 'Present').length, of: all.length, away: all.filter(([, v]) => v !== 'Present').map(([n]) => n) } : { came: Number(l.headcount) || 0, of: 0, away: [] }
}
