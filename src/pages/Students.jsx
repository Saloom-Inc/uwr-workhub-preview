import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, FileSpreadsheet, Plus, Search } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, Badge, EmptyState, PageHeader } from '../components/ui'
import { Card, Cards, SceneCover, ViewToggle, useView } from '../components/ui/card'
import AddStudent from '../components/AddStudent'
import StudentImport from '../components/StudentImport'
import CourseCover from '../components/CourseCover'
import { STUDENT_STATUSES, enrolmentProgress } from '../data/training'
import { currentPlan } from '../data/plans'
import { fmtDate, today } from '../data/dates'

export const studentFields = [
  { name: 'name', label: 'Student name', required: true },
  { name: 'status', label: 'Status', type: 'select', options: STUDENT_STATUSES },
  { name: 'school', label: 'School' },
  { name: 'grade', label: 'Grade or age' },
  { name: 'className', label: 'Class or group (optional)' },
  { name: 'guardianName', label: 'Parent / guardian' },
  { name: 'guardianPhone', label: 'Guardian phone' },
  { name: 'guardianEmail', label: 'Guardian email', type: 'email' },
  { name: 'notifyGuardian', label: 'Booking confirmations to the parent', type: 'select', options: [{ value: 'true', label: 'Send by email and WhatsApp' }, { value: 'false', label: "Don't send" }] },
  { name: 'notes', label: 'Notes (allergies, needs, goals)', type: 'textarea' },
]

function StudentCard({ s, progress, next, courses, memberName }) {
  const main = progress[0]
  const course = main && courses.find((c) => c.id === main.e.courseId)
  return (
    <Card to={`/students/${s.id}`} cover={course ? <CourseCover course={course} className="h-28 rounded-t-lg" /> : <SceneCover page="/students" />} badge={s.status} face={<Avatar name={s.name} size="h-12 w-12" />}
      title={s.name} meta={[s.school, s.grade, s.className].filter(Boolean).join(', ') || 'No school added'}
      ring={main && { pct: main.pct, label: `${main.pct}% of ${course?.name} done` }} figure={main ? undefined : 0} line={main ? course?.name : 'Not enrolled yet'} sub={main ? `${main.done} of ${main.planned} classes, with ${memberName(main.e.trainerId)}` : 'Add a course on their page'}
      foot={<><CalendarClock size={15} aria-hidden="true" />{next ? <>Next class {fmtDate(next.date)}, {next.start}</> : 'No class booked'}{progress.length > 1 && <span className="text-xs">({progress.length} courses)</span>}</>} />
  )
}

export default function Students() {
  const { students, enrolments, sessions, courses, plans, planStudents, competitions, entries, memberName, can, sees, me } = useStore()
  const runs = can('classes')
  const [group, setGroup] = useState('')
  const [view, setView] = useView('students')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('Active')
  const [trainer, setTrainer] = useState('')
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const t0 = today()

  const rows = students
    .filter((s) => (!status || s.status === status) && (!q || `${s.name} ${s.school} ${s.className}`.toLowerCase().includes(q.toLowerCase())))
    .map((s) => {
      const ens = enrolments.filter((e) => e.studentId === s.id && e.status !== 'Cancelled')
      const progress = ens.map((e) => ({ e, ...enrolmentProgress(e, sessions) }))
      const next = sessions.filter((x) => x.studentId === s.id && x.status === 'Scheduled' && x.date >= t0).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0]
      return { s, ens, progress, next }
    })
    .filter((r) => !group || (group === 'year' ? !!currentPlan(planStudents, r.s.id) : entries.some((e) => e.studentId === r.s.id && e.competitionId === group && e.status !== 'Withdrawn')))
    .filter((r) => !trainer || r.ens.some((e) => e.trainerId === trainer))
  const trainers = [...new Set(enrolments.map((e) => e.trainerId).filter(Boolean))]

  return (
    <>
      <PageHeader title="Students"
        subtitle={runs || sees('classes') ? `${students.filter((s) => s.status === 'Active').length} active students, ${courses.length} courses` : sees('yearlong') || can('competitions') ? 'Every student, for the area you look after. Please keep these records private.' : 'Students you teach. Only their own trainer and the people in charge can see student records.'}
        action={runs && <div className="flex flex-wrap items-center gap-2"><button className="btn-ghost" onClick={() => setImporting(true)}><FileSpreadsheet size={16} /> Import from Excel</button><button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add student</button></div>} />
      {importing && <StudentImport onClose={() => setImporting(false)} />}
      <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="relative"><Search size={14} className="absolute left-2.5 top-2.5 text-zinc-500" /><input aria-label="Search students" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search students" className="input h-9 w-56 pl-8" /></div>
          <select aria-label="Status" className="input h-9 w-36" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{STUDENT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          {sees('classes') && <select aria-label="Trainer" className="input h-9 w-44" value={trainer} onChange={(e) => setTrainer(e.target.value)}><option value="">Any trainer</option>{trainers.map((t) => <option key={t} value={t}>{memberName(t)}{t === me ? ' (me)' : ''}</option>)}</select>}
          {(plans.length > 0 || competitions.length > 0) && <select aria-label="Year-long or competition" className="input h-9 w-56" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">Year-long and others</option>{plans.length > 0 && <option value="year">Year-long only</option>}{competitions.map((c) => <option key={c.id} value={c.id}>In {c.name}</option>)}</select>}
          <ViewToggle view={view} setView={setView} />
      </div>
      {view === 'cards' ? (rows.length ? (
        <Cards>
          {rows.map((r) => <li key={r.s.id} className="anim-item"><StudentCard {...r} courses={courses} memberName={memberName} /></li>)}
        </Cards>
      ) : <EmptyState text={students.length ? 'No students match.' : runs ? 'No students yet. Add your first student.' : 'No students assigned to you yet.'} />) : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b border-white/[0.06] text-left text-xs text-zinc-500">
              <th className="px-4 py-2.5 font-medium">Student</th><th className="px-3 py-2.5 font-medium">Course and progress</th><th className="px-3 py-2.5 font-medium">Trainer</th><th className="px-3 py-2.5 font-medium">Next session</th><th className="px-3 py-2.5 font-medium">Status</th>
            </tr></thead>
            <tbody>
              {rows.map(({ s, progress, next }) => (
                <tr key={s.id} className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5"><Link to={`/students/${s.id}`} className="flex items-center gap-2.5 hover:text-brand-400"><Avatar name={s.name} size="h-7 w-7" /><span><span className="block font-medium">{s.name}</span><span className="block text-xs text-zinc-500">{[s.school, s.grade, s.className].filter(Boolean).join(', ')}</span></span></Link></td>
                  <td className="px-3 py-2.5">
                    {progress.map(({ e, done, planned, pct }) => (
                      <div key={e.id} className="mb-1 last:mb-0">
                        <div className="flex justify-between gap-3 text-xs"><span className="text-zinc-300">{courses.find((c) => c.id === e.courseId)?.name}</span><span className="tabular-nums text-zinc-500">{done}/{planned}</span></div>
                        <div className="mt-1 h-1.5 w-56 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} /></div>
                      </div>
                    ))}
                    {!progress.length && <span className="text-xs text-zinc-500">Not enrolled</span>}
                  </td>
                  <td className="px-3 py-2.5 text-zinc-300">{[...new Set(progress.map(({ e }) => memberName(e.trainerId)))].join(', ') || '—'}</td>
                  <td className="px-3 py-2.5 text-zinc-400">{next ? `${fmtDate(next.date)} ${next.start}` : '—'}</td>
                  <td className="px-3 py-2.5"><Badge value={s.status} /></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-zinc-500">{students.length ? 'No students match.' : runs ? 'No students yet. Add your first student.' : 'No students assigned to you yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {adding && <AddStudent fields={studentFields} onClose={() => setAdding(false)} />}
    </>
  )
}
