// Turns rows from the student sheet into checked rows: what will be added, and what is wrong with each one.
import { parseDate } from './csv'

const COLS = {
  name: ['student name', 'student'], grade: ['grade or age', 'grade', 'age'], school: ['school'], className: ['class or group', 'class', 'group'],
  guardianName: ['parent name', 'parent', 'guardian'], guardianPhone: ['parent phone', 'phone', 'guardian phone'], guardianEmail: ['parent email', 'email', 'guardian email'],
  course: ['course'], trainer: ['trainer'], sessionsPlanned: ['sessions in the course', 'sessions'], startDate: ['start date', 'start'], notes: ['notes'],
  plan: ['year-long plan', 'year long plan', 'year-long', 'year long'], comps: ['competitions', 'competition'],
}
const norm = (v) => String(v ?? '').toLowerCase().replace(/\*/g, '').replace(/\s+/g, ' ').trim()
const text = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim())
const phone = (v) => text(v).replace(/[^\d+]/g, '')
// The last 9 digits are the same with or without the country code.
const samePerson = (name, tel) => `${norm(name)}|${phone(tel).replace(/\D/g, '').slice(-9)}`

export function headerRow(rows) {
  return rows.findIndex((r) => r.some((c) => COLS.name.includes(norm(c))) && r.some((c) => COLS.course.includes(norm(c))))
}

export function checkRows(rows, { courses, members, students, enrolments, plans = [], competitions = [] }) {
  const h = headerRow(rows)
  if (h < 0) return null
  const at = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, rows[h].findIndex((c) => names.includes(norm(c)))]))
  const trainers = members.filter((m) => m.isTrainer || m.access === 'trainer')
  const findTrainer = (v) => {
    const exact = trainers.find((m) => norm(m.name) === norm(v) || norm(m.email) === norm(v))
    if (exact) return exact
    const first = trainers.filter((m) => norm(m.name).split(' ')[0] === norm(v))
    return first.length === 1 ? first[0] : null
  }
  const known = new Map(students.map((s) => [samePerson(s.name, s.guardianPhone), s.id]))
  const taken = new Set(enrolments.filter((e) => e.status !== 'Cancelled').map((e) => `${e.studentId}|${e.courseId}`))
  return rows.slice(h + 1).map((r, i) => {
    const get = (k) => (at[k] < 0 ? '' : text(r[at[k]]))
    const row = { line: h + i + 2, name: get('name'), problems: [], notes: [] }
    if (!Object.keys(COLS).some((k) => get(k))) return null
    const plan = plans.find((p) => norm(p.name) === norm(get('plan')))
    const course = get('course') || !plan ? courses.find((c) => norm(c.name) === norm(get('course'))) : courses.find((c) => c.id === plan.courseIds[0])
    const trainer = findTrainer(get('trainer'))
    if (!row.name) row.problems.push('no student name')
    if (!get('course') && !plan) row.problems.push('no course'); else if (!course) row.problems.push(`course "${get('course')}" is not in WorkHub`)
    if (!get('trainer')) row.problems.push('no trainer'); else if (!trainer) row.problems.push(`"${get('trainer')}" is not a trainer in WorkHub`)
    if (get('plan') && !plan) row.problems.push(`year-long plan "${get('plan')}" is not in WorkHub`)
    const named = get('comps').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)
    row.comps = named.map((n) => competitions.find((c) => norm(c.name) === norm(n)))
    named.forEach((n, j) => { if (!row.comps[j]) row.problems.push(`competition "${n}" is not in WorkHub`) })
    row.plan = plan
    const email = get('guardianEmail')
    if (email && !/^\S+@\S+\.\S+$/.test(email)) row.problems.push('parent email looks wrong')
    const date = get('startDate')
    if (date && !parseDate(date)) row.problems.push('start date looks wrong')
    if (!get('guardianName') || !phone(get('guardianPhone'))) row.notes.push('parent name or phone missing')
    row.person = samePerson(row.name, get('guardianPhone'))
    row.studentId = known.get(row.person)
    row.student = { name: row.name, grade: get('grade'), school: get('school'), className: get('className'), guardianName: get('guardianName'), guardianPhone: phone(get('guardianPhone')), guardianEmail: email, notes: get('notes'), status: 'Active', notifyGuardian: true }
    row.course = course; row.trainer = trainer
    const planned = parseInt(get('sessionsPlanned'), 10)
    row.enrolment = { courseId: course?.id, trainerId: trainer?.id, sessionsPlanned: planned > 0 ? planned : Number(course?.sessionsPlanned) || 12, startDate: parseDate(date), status: 'Active' }
    if (course && row.name) {
      const key = `${row.studentId || row.person}|${course.id}`
      row.already = taken.has(key)
      taken.add(key)
    }
    return row
  }).filter(Boolean)
}
