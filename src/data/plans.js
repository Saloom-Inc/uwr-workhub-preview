// Year-long plans: a list of courses in order. Works out, for one student, what is done, what is running and what comes next.
import { enrolmentProgress } from './training'

export const PLAN_STATUSES = ['Active', 'Paused', 'Completed', 'Stopped']

export function planState(row, { enrolments, sessions, courses }) {
  const steps = row.courseIds.map((id) => {
    const course = courses.find((c) => c.id === id)
    if (!course) return null
    const mine = enrolments.filter((e) => e.studentId === row.studentId && e.courseId === id && e.status !== 'Cancelled')
    const enrolment = mine.find((e) => e.status !== 'Completed') || mine[0]
    const p = enrolment ? enrolmentProgress(enrolment, sessions) : null
    // A trainer sees only their own classes, so for the other courses trust what the database noted.
    const done = enrolment ? enrolment.status === 'Completed' : (row.finished || []).includes(id)
    const started = !!enrolment || (row.started || []).includes(id)
    return { id, course, enrolment, p, state: done ? 'done' : started ? 'now' : 'later' }
  }).filter(Boolean)
  const next = steps.find((s) => s.state === 'later') || null
  if (next) next.state = 'next'
  const running = steps.filter((s) => s.state === 'now')
  const now = running.at(-1) || null
  const left = now?.p ? Math.max(0, now.p.planned - now.p.done) : null
  const nearEnd = !now || (left != null && left <= 2)
  const need = row.status !== 'Active' || !steps.length ? '' : next ? (nearEnd ? (now ? 'soon' : 'start') : '') : (nearEnd ? 'end' : '')
  return { steps, next, now, left, need, doneCount: steps.filter((s) => s.state === 'done').length }
}

/** What to do about this student, in words. */
export const needText = ({ need, now, next, left }) => {
  const ending = left === 0 ? `${now?.course.name} is finished` : `${now?.course.name} has ${left} ${left === 1 ? 'class' : 'classes'} left`
  if (need === 'start') return `Start ${next.course.name}`
  if (need === 'soon') return `${ending}. Next: ${next.course.name}`
  if (need === 'end') return now ? `${ending}, and it is the last course` : 'All courses are finished'
  return ''
}
export const NEED_ORDER = ['start', 'soon', 'end', '']

/** The plan this student is on now, if any. */
export const currentPlan = (planStudents, studentId) => planStudents.find((x) => x.studentId === studentId && ['Active', 'Paused'].includes(x.status))
