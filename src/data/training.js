// Helpers for students, enrolments and sessions.
import { mondayOf, toMin } from './dates'

export const STUDENT_STATUSES = ['Active', 'Paused', 'Completed', 'Left']
export const ENROLMENT_STATUSES = ['Active', 'Paused', 'Completed', 'Cancelled']
export const SESSION_STATUSES = ['Scheduled', 'Completed', 'Missed', 'Cancelled']
export const ATTENDANCE = ['Present', 'Late', 'Absent']
export const RATING_WORDS = ['', 'Needs support', 'Developing', 'Good', 'Very good', 'Excellent']

export const enrolmentProgress = (enrolment, sessions) => {
  const mine = sessions.filter((s) => s.enrolmentId === enrolment.id)
  const done = mine.filter((s) => s.status === 'Completed').length
  const planned = enrolment.sessionsPlanned || 0
  return { done, planned, pct: planned ? Math.min(100, Math.round((done / planned) * 100)) : 0, missed: mine.filter((s) => s.status === 'Missed').length, upcoming: mine.filter((s) => s.status === 'Scheduled').length }
}

export const avgRating = (ratings = {}) => {
  const v = Object.values(ratings).map(Number).filter((n) => n > 0)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0
}

// Can this trainer take date/start-end? free = marked free and no clash; busy = clash; unmarked = no availability covering it.
export function trainerSlotStatus(trainerId, date, start, end, { availability, sessions, trials = [], ignoreId }) {
  const clash = [...sessions, ...trials].some((s) => s.trainerId === trainerId && s.date === date && s.id !== ignoreId && ['Scheduled', 'Completed', 'Booked', 'Done'].includes(s.status)
    && toMin(s.start) < toMin(end) && toMin(start) < toMin(s.end))
  if (clash) return 'busy'
  const week = mondayOf(date)
  const day = (new Date(date + 'T00:00:00').getDay() + 6) % 7
  const free = availability.some((a) => a.memberId === trainerId && a.weekStart === week && a.day === day && toMin(a.start) <= toMin(start) && toMin(a.end) >= toMin(end))
  return free ? 'free' : 'unmarked'
}

/** Every trainer with their status for one slot, free ones first. */
export const rankTrainers = (trainers, date, start, end, ctx) => {
  const order = ['free', 'unmarked', 'busy']
  return trainers.map((m) => ({ m, st: trainerSlotStatus(m.id, date, start, end, ctx) })).sort((a, b) => order.indexOf(a.st) - order.indexOf(b.st))
}

export const SLOT_BADGE = {
  free: ['Free', 'bg-emerald-500/15 text-emerald-400'],
  busy: ['Already booked', 'bg-rose-500/15 text-rose-400'],
  unmarked: ['Not marked free', 'bg-amber-500/15 text-amber-400'],
}

/** Trainers: anyone with Trainer access, or a member / ops / admin who also takes sessions. */
export const isTrainer = (m) => !!m && (m.access === 'trainer' || !!m.isTrainer)

export const sessionDue = (s, todayIso) => s.status === 'Scheduled' && s.date <= todayIso

/** No feedback an hour after the class ended (class times are Dubai time, UTC+4). Same rule as the alert in the database. */
export const reportLate = (s) => ['Scheduled', 'Booked'].includes(s.status) && Date.parse(`${s.date}T${s.end}:00+04:00`) + 3600e3 <= Date.now()
