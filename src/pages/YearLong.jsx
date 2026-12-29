// Year-long students: which course each one is on, what comes next, and who needs the next course now.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Pencil, Plus, UserPlus } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, Badge, EmptyState, PageHeader, Pills } from '../components/ui'
import { EditStudentPlan, PlanEditor, PlanNames, PlanPath, PutOnPlan, StartCourse } from '../components/YearPlans'
import { useOpenParam } from '../components/useOpenParam'
import { NEED_ORDER, needText, planState } from '../data/plans'
import { fmtDay } from '../data/dates'

export default function YearLong() {
  const store = useStore()
  const { plans, planStudents, students, can, sees } = store
  const runs = can('yearlong')
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'plans' ? 'plans' : 'students'
  const [openId, setOpenId] = useOpenParam()
  const [plan, setPlan] = useState('')
  const [show, setShow] = useState('current')
  const [starting, setStarting] = useState(null)
  const [editing, setEditing] = useState(null)
  const [putting, setPutting] = useState(null)
  const all = planStudents.map((row) => ({ row, s: students.find((x) => x.id === row.studentId), st: planState(row, store) })).filter((x) => x.s)
  const waiting = all.filter((x) => x.st.need)
  const rows = all.filter(({ row, st }) => (!plan || row.planId === plan) && (show === 'need' ? st.need : show === 'past' ? ['Completed', 'Stopped'].includes(row.status) : ['Active', 'Paused'].includes(row.status)))
    .sort((a, b) => NEED_ORDER.indexOf(a.st.need) - NEED_ORDER.indexOf(b.st.need) || a.s.name.localeCompare(b.s.name))
  const opened = planStudents.find((x) => x.id === openId)
  return (
    <>
      <PageHeader title="Year-long" subtitle={sees('yearlong') ? 'Every year-long student, the course they are on and the one that comes next.' : 'The year-long students you teach, the course they are on and the one that comes next.'}
        action={runs && <div className="flex flex-wrap items-center gap-2">
          <button className="btn-ghost" onClick={() => setEditing('new')}><Plus size={16} /> New plan</button>
          <button className="btn-primary" onClick={() => setPutting({})}><UserPlus size={16} /> Add students</button>
        </div>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Pills label="Show" value={view} onChange={(v) => setParams(v === 'plans' ? { view: v } : {})} options={[['students', 'Students'], ['plans', 'Plans']]} />
        {view === 'students' && plans.length > 0 && <>
          <select aria-label="Which students" className="input h-9 w-52" value={show} onChange={(e) => setShow(e.target.value)}><option value="current">On a plan now</option><option value="need">Need the next course ({waiting.length})</option><option value="past">Completed or stopped</option></select>
          <select aria-label="Plan" className="input h-9 w-52" value={plan} onChange={(e) => setPlan(e.target.value)}><option value="">All plans</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </>}
      </div>
      {!plans.length ? <EmptyState text={runs ? 'No plan yet. Press New plan, name it, and add its courses in the order students take them.' : 'No plan yet.'} /> : view === 'plans' ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {plans.map((p) => {
            const n = planStudents.filter((x) => x.planId === p.id && ['Active', 'Paused'].includes(x.status)).length
            return (
              <li key={p.id} className="anim-item panel flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><h2 className="font-display text-lg font-bold leading-snug tracking-tight text-zinc-100">{p.name}</h2><p className="text-sm text-zinc-500">{[p.audience, `${p.courseIds.length} courses`, `${n} ${n === 1 ? 'student' : 'students'} now`].filter(Boolean).join(', ')}</p></div>
                  {runs && <button className="btn-ghost h-8 px-2 text-xs" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}><Pencil size={14} /> Edit</button>}
                </div>
                <PlanNames ids={p.courseIds} />
                {p.note && <p className="text-sm text-zinc-400">{p.note}</p>}
                <div className="mt-auto flex flex-wrap gap-2">{runs && <button className="btn-ghost h-8 border border-white/10 px-3 text-xs" onClick={() => setPutting({ planId: p.id })} aria-label={`Add students to ${p.name}`}><UserPlus size={14} /> Add students</button>}
                  {n > 0 && <button className="btn-ghost h-8 px-3 text-xs" onClick={() => { setPlan(p.id); setShow('current'); setParams({}) }} aria-label={`See students on ${p.name}`}>See students</button>}</div>
              </li>
            )
          })}
        </ul>
      ) : rows.length === 0 ? <EmptyState text={show === 'need' ? 'Nobody is waiting for the next course.' : runs ? 'No students here yet. Press Add students.' : 'No students here yet.'} /> : (
        <ul className="space-y-3">
          {rows.map(({ row, s, st }) => (
            <li key={row.id} className={`anim-item panel relative flex flex-wrap items-center gap-x-5 gap-y-3 p-4 ${st.need ? 'ring-2 ring-amber-500' : ''}`}>
              <div className="flex w-56 min-w-0 items-center gap-3">
                <Avatar name={s.name} size="h-10 w-10" />
                <div className="min-w-0"><Link to={`/students/${s.id}`} className="block truncate font-display text-base font-bold tracking-tight text-zinc-100 hover:underline">{s.name}</Link>
                  <p className="truncate text-xs text-zinc-500">{[s.grade, plans.find((p) => p.id === row.planId)?.name].filter(Boolean).join(', ')}</p></div>
              </div>
              <div className="min-w-60 flex-1">
                <PlanPath steps={st.steps} />
                <p className={`mt-2 text-sm ${st.need ? 'font-medium text-amber-400' : 'text-zinc-500'}`}>{needText(st) || `${st.doneCount} of ${st.steps.length} courses finished${row.endDate ? `, until ${fmtDay(row.endDate)}` : ''}`}</p>
              </div>
              <div className="flex items-center gap-2">
                {row.status !== 'Active' && <Badge value={row.status} />}
                {runs && <button className="btn-ghost h-9 px-3 text-sm" onClick={() => setOpenId(row.id)} aria-label={`Change plan for ${s.name}`}>Change plan</button>}
                {runs && st.next && row.status === 'Active' && <button className={`${st.need ? 'btn-primary' : 'btn-ghost border border-white/10'} h-9 px-3 text-sm`} onClick={() => setStarting(row)} aria-label={`Start next course for ${s.name}`}>Start next course</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <PlanEditor plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {putting && <PutOnPlan planId={putting.planId} onClose={() => setPutting(null)} />}
      {starting && <StartCourse row={starting} onClose={() => setStarting(null)} />}
      {runs && opened && <EditStudentPlan key={openId} row={opened} onClose={() => setOpenId('')} />}
    </>
  )
}
