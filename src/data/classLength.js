// How long the classes of one student's course are, and how many are left when that changes.
// The hours of the course stay the same: longer classes mean fewer of them, shorter classes mean more.
import { classHours, courseHours, hoursOf, trainerSlotStatus } from './training'
import { toHm, toMin } from './dates'

export const LENGTHS = [30, 45, 60, 75, 90, 120, 150, 180]
export const lengthsWith = (...minutes) => [...new Set([...LENGTHS, ...minutes.map(Number).filter(Boolean)])].sort((a, b) => a - b)
export const lengthText = (min) => (min < 60 ? `${min} min` : `${Math.round((min / 60) * 100) / 100} h`)
export const classWord = (n) => `${n} ${n === 1 ? 'class' : 'classes'}`
// Up to 14 spare minutes don't make another class.
const SPARE = 14
const classesFor = (minutes, each) => Math.max(0, Math.ceil((minutes - SPARE) / each))

/** Minutes of one class: chosen for this student, else in the course's own words, else as the first class was booked. 0 when nothing says so. */
export const usualMinutes = (enrolment, course, sessions = []) => {
  const first = sessions.find((s) => s.enrolmentId === enrolment?.id && s.status !== 'Cancelled')
  return Number(enrolment?.classMinutes) || Math.round(classHours(course?.duration) * 60) || (first ? Math.round(hoursOf(first) * 60) : 0)
}

/** A course from the start, with its own class length. `typed` is a number of classes somebody chose by hand. */
export function startPlan(course, minutes, typed) {
  const base = Number(typed) || course?.sessionsPlanned || 12, usual = Math.round(classHours(course?.duration) * 60), each = Number(minutes)
  if (!each || each === usual) return { sessionsPlanned: base }
  const hours = Number(typed) || !usual ? (base * each) / 60 : (base * usual) / 60
  return { sessionsPlanned: Number(typed) || Math.max(1, classesFor(hours * 60, each)), classMinutes: each, courseHours: hours }
}

/**
 * What happens to the rest of the course.
 * minutes: the usual length from now on. hours: the hours of the whole course. from: '2027-01-05 16:00', booked classes from then on get the new length.
 */
export function planLength({ enrolment, course, sessions, trials = [], minutes, hours, from }) {
  const mine = sessions.filter((s) => s.enrolmentId === enrolment.id), h = courseHours(enrolment, sessions, course)
  const done = mine.filter((s) => s.status === 'Completed').length
  const each = Number(minutes) || usualMinutes(enrolment, course, sessions) || 60
  const total = Number(hours) || h.total || ((enrolment.sessionsPlanned || 12) * each) / 60
  const booked = mine.filter((s) => s.status === 'Scheduled').sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  let left = Math.max(0, Math.round((total - h.done) * 60)), last = 0
  const sizes = new Map(), count = (size, n = 1) => n > 0 && sizes.set(size, (sizes.get(size) || 0) + n)
  const changes = [], clashes = [], surplus = [], kept = []
  for (const s of booked) {
    const now = Math.round(hoursOf(s) * 60), inScope = !!from && `${s.date} ${s.start}` >= from
    const late = toMin(s.start) + each >= 24 * 60
    const clash = inScope && each > now && (late || trainerSlotStatus(s.trainerId, s.date, s.start, toHm(toMin(s.start) + each), { availability: [], sessions, trials, ignoreId: s.id, batchId: s.batchId }) === 'busy')
    let size = inScope && !clash ? each : now
    if (left <= SPARE) { surplus.push({ s, minutes: size }); continue }
    if (clash) clashes.push(s)
    if (inScope && !clash && size > left) size = last = left
    kept.push(s); count(size)
    if (size !== now) changes.push({ s, minutes: size })
    left = Math.max(0, left - size)
  }
  const missing = classesFor(left, each)
  if (missing && left - (missing - 1) * each < each) last = left - (missing - 1) * each
  const lastNew = missing && last ? 1 : 0
  count(each, missing - lastNew)
  if (lastNew) count(last)
  return { sizes: [...sizes].sort((a, b) => b[1] - a[1]), done, doneHours: h.done, total, leftHours: Math.max(0, Math.round((total - h.done) * 100) / 100), each, kept: kept.length, changes, clashes, surplus, missing, ahead: kept.length + missing, planned: Math.max(1, done + kept.length + missing) }
}

/** The number of classes again, after one class got another length than usual. before: the classes as they were, which say how many hours the course has. */
export const replan = (enrolment, course, sessions, before = sessions) => {
  const each = usualMinutes(enrolment, course, before), p = planLength({ enrolment, course, sessions, minutes: each, hours: courseHours(enrolment, before, course).total })
  return { classMinutes: each || '', courseHours: p.total, sessionsPlanned: p.planned }
}
