// Year-long students: which course each one is on, what comes next, and who needs the next course now.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge as AxBadge } from '@astryxdesign/core/Badge'
import { Plus, Route, UserPlus } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, EmptyState, PageHeader, Pills } from '../components/ui'
import { Card, CardButton, Cards, Face, SceneCover } from '../components/ui/card'
import CourseCover from '../components/CourseCover'
import { EditStudentPlan, PlanEditor, PlanNames, PlanPath, PutOnPlan, StartCourse } from '../components/YearPlans'
import { useOpenParam } from '../components/useOpenParam'
import { NEED_ORDER, needText, planState } from '../data/plans'
import { fmtDay } from '../data/dates'

export default function YearLong() {
  const store = useStore()
  const { plans, planStudents, students, courses, can, sees } = store
  const course = (id) => courses.find((c) => c.id === id)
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
        <Cards>
          {plans.map((p) => {
            const n = planStudents.filter((x) => x.planId === p.id && ['Active', 'Paused'].includes(x.status)).length, c = course(p.courseIds[0])
            const see = () => { setPlan(p.id); setShow('current'); setParams({}) }
            return (
              <li key={p.id} className="anim-item">
                <Card onClick={runs ? () => setEditing(p) : see} cover={c ? <CourseCover course={c} className="h-28 rounded-t-lg" /> : <SceneCover page="/year-long" />} face={<Face icon={Route} />} badge={p.audience ? <AxBadge label={p.audience} variant="neutral" /> : undefined}
                  title={p.name} meta={p.note || `${p.courseIds.length} courses, one after the other`} figure={n} line={`${n === 1 ? 'student' : 'students'} on it now`} sub={`${p.courseIds.length} courses`}
                  actions={<>{runs && <CardButton onClick={() => setPutting({ planId: p.id })} aria-label={`Add students to ${p.name}`}><UserPlus size={14} /> Add students</CardButton>}{n > 0 && <CardButton onClick={see} aria-label={`See students on ${p.name}`}>See students</CardButton>}</>}>
                  <PlanNames ids={p.courseIds} />
                </Card>
              </li>
            )
          })}
        </Cards>
      ) : rows.length === 0 ? <EmptyState text={show === 'need' ? 'Nobody is waiting for the next course.' : runs ? 'No students here yet. Press Add students.' : 'No students here yet.'} /> : (
        <Cards>
          {rows.map(({ row, s, st }) => {
            const now = st.steps.find((x) => x.state === 'now') || st.steps.find((x) => x.state === 'next') || st.steps.at(-1)
            return (
              <li key={row.id} className="anim-item">
                <Card to={`/students/${s.id}`} hot={!!st.need} cover={now ? <CourseCover course={now.course} className="h-28 rounded-t-lg" /> : <SceneCover page="/year-long" />} badge={row.status} face={<Avatar name={s.name} size="h-12 w-12" />}
                  title={s.name} meta={[s.grade, plans.find((p) => p.id === row.planId)?.name].filter(Boolean).join(', ')} ring={{ pct: st.steps.length ? Math.round((st.doneCount / st.steps.length) * 100) : 0, text: `${st.doneCount}/${st.steps.length}`, label: `${st.doneCount} of ${st.steps.length} courses finished` }}
                  line={needText(st) || `${st.doneCount} of ${st.steps.length} courses finished`} sub={row.endDate ? `Until ${fmtDay(row.endDate)}` : 'No end date'}
                  actions={runs && <><CardButton onClick={() => setOpenId(row.id)} aria-label={`Change plan for ${s.name}`}>Change plan</CardButton>
                    {st.next && row.status === 'Active' && <CardButton strong={!!st.need} onClick={() => setStarting(row)} aria-label={`Start next course for ${s.name}`}>Start next course</CardButton>}</>}>
                  <PlanPath steps={st.steps} />
                </Card>
              </li>
            )
          })}
        </Cards>
      )}
      {editing && <PlanEditor plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {putting && <PutOnPlan planId={putting.planId} onClose={() => setPutting(null)} />}
      {starting && <StartCourse row={starting} onClose={() => setStarting(null)} />}
      {runs && opened && <EditStudentPlan key={openId} row={opened} onClose={() => setOpenId('')} />}
    </>
  )
}
