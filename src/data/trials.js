// Free trials: Sales asks, Operations books, the trainer reports, Sales calls. Rules live in supabase/v25_trials.sql.
import { levelOf } from './areas'
import { addDaysIso, fmtDate, today } from './dates'

export const TRIAL_LEVELS = ['Loved it', 'Enjoyed it', 'Not sure yet']

/** The newest trial of an enquiry. */
export const trialOf = (trials, leadId) =>
  trials.filter((t) => t.leadId === leadId).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0]

export const isOpenTrial = (t) => !!t && ['Requested', 'Booked'].includes(t.status)
/** An enquiry that can still ask for a trial: nothing waiting, booked or done. */
export const canRequest = (l, t) => ['New', 'Contacted', 'Follow-up', 'Trial booked'].includes(l.status) && (!t || ['Cancelled', 'No-show'].includes(t.status))
/** The report can be written from the moment the trial starts (times are Dubai time). */
export const trialDue = (t) => t.status === 'Booked' && Date.parse(`${t.date}T${t.start}:00+04:00`) <= Date.now()
export const trialEnded = (t) => t.status === 'Booked' && Date.parse(`${t.date}T${t.end}:00+04:00`) <= Date.now()
export const slotText = (p) => `${new Date(`${p.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}${p.start ? ` at ${p.start}` : ''}`

/** The last moment to call the parent: 48 hours after the trainer's report. */
export const callBy = (t) => {
  const by = new Date(Date.parse(t.reportAt || `${t.date}T${t.end}:00+04:00`) + 48 * 3600e3)
  const day = by.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  return { late: by.getTime() < Date.now(), text: `Call by ${day}, ${by.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` }
}

/** Demo mode only: what the database triggers do to the enquiry, the student list and the alerts. */
export function demoTrialEffects(db, collection, old, uid) {
  if (!old) return db
  const next = { ...db }, at = new Date().toISOString(), t0 = today()
  const tell = (ids, title, body, link) => {
    next.notifications = [...next.notifications, ...[...new Set(ids.filter(Boolean))].map((memberId) => ({ id: uid(), memberId, title, body, link, automationId: '', createdAt: at }))]
  }
  const setLead = (id, patch) => { next.leads = next.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) }
  if (collection === 'trials') {
    const t = db.trials.find((x) => x.id === old.id)
    if (t.status === old.status) return db
    const sales = [t.requestedBy, db.leads.find((l) => l.id === t.leadId)?.ownerId]
    if (t.status === 'Booked') {
      tell([t.trainerId], `Trial class: ${t.childName}`, `${fmtDate(t.date)} at ${t.start}`, `/sessions?open=${t.id}`)
      tell(sales, `Trial booked: tell ${t.parentName}`, `${t.childName}, ${fmtDate(t.date)} at ${t.start}`, `/sales?lead=${t.leadId}`)
      setLead(t.leadId, { status: 'Trial booked', trialDate: t.date, nextFollowUp: t.date })
    } else if (t.status === 'Done') {
      next.trials = next.trials.map((x) => (x.id === t.id ? { ...x, reportAt: at } : x))
      tell(sales, `Call ${t.parentName} by ${fmtDate(addDaysIso(t0, 2))}`, `${t.childName} finished the trial`, `/sales?lead=${t.leadId}`)
      setLead(t.leadId, { status: 'Trial done', trialDate: t.date, nextFollowUp: addDaysIso(t0, 2) })
    } else if (t.status === 'No-show') setLead(t.leadId, { status: 'Follow-up', nextFollowUp: t0 })
    else if (t.status === 'Cancelled' && old.status === 'Booked') setLead(t.leadId, { status: 'Follow-up', trialDate: '', nextFollowUp: t0 })
    return next
  }
  const lead = db.leads.find((x) => x.id === old.id)
  const paid = (s) => ['Paid', 'Active'].includes(s)
  if (!paid(lead.status) || paid(old.status)) return db
  const t = trialOf(db.trials.filter((x) => x.status !== 'Cancelled'), lead.id)
  if (!t || t.studentId) return db
  const student = { id: uid(), name: lead.studentName || t.childName, school: '', grade: lead.grade, className: '', guardianName: lead.parentName, guardianPhone: lead.phone, guardianEmail: '', status: 'Active', notes: t.report ? `Trial: ${t.report}` : '', createdAt: at }
  const course = db.courses.find((c) => c.id === (t.fitCourseId || t.courseId))
  next.students = [...db.students, student]
  if (course) next.enrolments = [...db.enrolments, { id: uid(), studentId: student.id, courseId: course.id, trainerId: t.trainerId, sessionsPlanned: course.sessionsPlanned || 12, startDate: t0, status: 'Active', createdAt: at }]
  next.trials = db.trials.map((x) => (x.id === t.id ? { ...x, studentId: student.id } : x))
  tell(db.members.filter((m) => m.access !== 'admin' && levelOf(m, 'classes') === 'manage').map((m) => m.id), `New student: ${student.name}`, `${course?.name ?? 'Choose a course'}, check the trainer and book the classes`, `/students/${student.id}`)
  return next
}
