import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BookOpen, FlaskConical, Lightbulb, Plus, Square } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, Badge, Modal, PageHeader, Pills, RecordForm, EmptyState, Ring } from '../components/ui'
import { TEAMS } from '../data/constants'
import { PROJECT_TYPES, planFor, taskCount } from '../data/projectTypes'
import { projectFields, projectHeads } from './projectFields'
import { dueLabel } from '../data/dates'

/** A building plan: the project's key in big letters, and beams that go up as its tasks get done. */
const GROUNDS = { Operations: ['#ffcf45', '#0b3a2a', '#ea5338'], Technical: ['#8ccbf5', '#142f3f', '#ffcf45'], Sales: ['#0a7a4c', '#ffffff', '#ffcf45'], Marketing: ['#c23a22', '#ffffff', '#ffcf45'] }
function ProjectCover({ p, pct }) {
  const [ground, ink, spark] = GROUNDS[p.team] || GROUNDS.Technical
  const built = Math.round((pct / 100) * 12)
  return (
    <span aria-hidden="true" className="flex h-32 items-end justify-between overflow-hidden rounded-t-lg px-5" style={{ background: ground, color: ink }}>
      <span className="cover-part mb-3 font-display text-5xl font-bold tracking-tight" style={{ '--to': 'translateX(6px)' }}>{p.key}</span>
      <svg viewBox="0 0 132 100" className="h-28">
        {Array.from({ length: 12 }, (_, i) => {
          const x = (i % 4) * 33 + 1, y = 72 - Math.floor(i / 4) * 27
          return <rect key={i} className={i < built ? 'cover-part' : ''} style={{ '--to': `translateY(${-3 - Math.floor(i / 4) * 5}px)` }} x={x} y={y} width="29" height="23" rx="5" fill={i < built ? (i % 3 === 1 ? spark : ink) : 'none'} stroke={i < built ? 'none' : ink} strokeWidth="1.5" strokeDasharray="4 3" opacity={i < built ? 1 : 0.5} />
        })}
      </svg>
    </span>
  )
}

const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
const TYPE_ICON = { blank: [Square, '#ffcf45'], research: [FlaskConical, '#8ccbf5'], patent: [Lightbulb, '#c3b3f5'], content: [BookOpen, '#ffab7a'] }

/** Pick the kind of project first; it brings its own stages and first issues. */
function NewProject({ onClose }) {
  const { members, me, add, can } = useStore()
  const mine = can('projects') ? '' : me // someone who doesn't run Projects leads what they start
  const navigate = useNavigate()
  const [type, setType] = useState(PROJECT_TYPES[0])
  const [saved, setSaved] = useState(-1)
  const steps = type.stages.length + taskCount(type)

  const create = async (data) => {
    if (saved >= 0) return
    setSaved(0)
    const plan = type.stages.length ? planFor(type, data.start, data.due) : null
    const p = await add('projects', plan ? { ...data, start: plan.start, due: plan.due } : data)
    if (!p) { setSaved(-1); return }
    const issue = (x) => add('tasks', { projectId: p.id, status: 'To do', priority: 'Medium', assigneeId: '', description: '', labels: [], estimate: '', reporterId: me || '', ...x })
    let n = 0
    for (const stage of plan?.stages ?? []) {
      const epic = await issue({ title: stage.title, type: 'Epic', start: stage.start, due: stage.due, parentId: '' })
      setSaved(++n)
      for (const t of stage.tasks) { await issue({ ...t, type: 'Task', parentId: epic?.id || '' }); setSaved(++n) }
    }
    navigate(`/projects/${p.id}`)
  }

  return (
    <Modal open title="New project" onClose={saved >= 0 ? () => {} : onClose} width={640}>
      {saved >= 0 ? <p role="status" className="py-6 text-center text-sm text-zinc-300">Setting up the project{steps ? `, ${saved} of ${steps} items ready` : ''}</p> : (<>
        <div role="group" aria-label="Kind of project" className="mb-5 grid gap-2 sm:grid-cols-2">
          {PROJECT_TYPES.map((t) => {
            const [Icon, ground] = TYPE_ICON[t.key], on = t.key === type.key
            return (
              <button key={t.key} type="button" aria-pressed={on} onClick={() => setType(t)} className={`flex items-start gap-3 rounded-lg p-3 text-left ${on ? 'bg-zinc-800 ring-2 ring-brand-500' : 'bg-zinc-800/60 hover:bg-zinc-800'}`}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-on-sun" style={{ background: ground }}><Icon size={19} aria-hidden="true" /></span>
                <span><span className="block font-display font-bold tracking-tight text-zinc-100">{t.name}</span><span className="block text-xs text-zinc-500">{t.hint}</span></span>
              </button>
            )
          })}
        </div>
        {type.stages.length > 0 && <p className="mb-5 text-sm text-zinc-400">Adds {taskCount(type)} tasks in {type.stages.length} stages: {type.stages.map(([s]) => s).join(', ')}. Due dates are spread between the start and due date, or over {type.days} days if you leave them empty. You can change or delete anything later.</p>}
        {type.key === 'patent' && <p className="mb-5 rounded-lg bg-sun/25 px-3 py-2 text-sm text-zinc-200">Everyone with “Can view” in Projects can open this project. Keep the invention details in a private Drive folder, not here, until it is filed.</p>}
        {mine && <p className="mb-5 text-sm text-zinc-300">You will lead this project: you add its issues and tasks and give them to people. {list(projectHeads(members, me))} can see and change it too.</p>}
        <RecordForm key={type.key === 'blank' ? 'blank' : 'typed'} fields={projectFields(members, mine)} initial={{ ownerId: me || '', status: 'Planning', team: type.key === 'blank' ? 'Operations' : 'Technical' }} submitLabel="Create project" onSubmit={create} />
      </>)}
    </Modal>
  )
}

export default function Projects() {
  const { projects, tasks, members, memberName, level, me } = useStore()
  const mayStart = level('projects') !== 'none' && !!me
  const myOwn = projects.filter((p) => p.ownerId === me).length
  const [who, setWho] = useState('all')
  const [open, setOpen] = useState(false)
  const [team, setTeam] = useState('All')
  const shown = projects.filter((p) => (team === 'All' || p.team === team) && (who === 'all' || p.ownerId === me))

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Research, patents, course development, client installations and camps."
        action={mayStart && <button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> New project</button>}
      />
      <div className="mb-5 flex flex-wrap gap-x-6 gap-y-3">{myOwn > 0 && myOwn < projects.length && <Pills label="Whose" value={who} onChange={setWho} options={[['all', 'Everyone'], ['mine', 'I lead']]} />}<Pills label="Team" value={team} onChange={setTeam} options={['All', ...TEAMS].map((t) => [t, t])} /></div>
      {shown.length === 0 ? <EmptyState text="No projects yet." /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => {
            const pt = tasks.filter((t) => t.projectId === p.id && t.type !== 'Epic' && t.type !== 'Subtask')
            const done = pt.filter((t) => t.status === 'Done').length
            const pct = pt.length ? Math.round((done / pt.length) * 100) : 0
            const due = dueLabel(p.due)
            return (
              <Link key={p.id} to={`/projects/${p.id}`} className="cover-host anim-item lift panel flex flex-col">
                <ProjectCover p={p} pct={pct} />
                <span className="flex flex-1 flex-col p-5">
                  <span className="flex items-start justify-between gap-3">
                    <h2 className="font-display text-lg font-bold leading-snug tracking-tight">{p.name}</h2>
                    <span className="shrink-0"><Badge value={p.status} /></span>
                  </span>
                  <span className="mt-1 text-sm text-zinc-500">{[p.client, p.team].filter(Boolean).join(', ')}</span>
                  <span className="mt-auto flex items-center gap-3 pt-5 text-sm">
                    <Ring pct={pct} size={48} label={`${pct}% done`} />
                    <span className="min-w-0 flex-1"><span className="block font-medium text-zinc-200">{done} of {pt.length} tasks done</span><span className={`block text-xs ${due.tone}`}>{due.text}</span></span>
                    {p.ownerId && <span className="flex min-w-0 max-w-32 items-center gap-2"><Avatar name={memberName(p.ownerId)} size="h-8 w-8" /><span className="min-w-0 text-xs text-zinc-400">Lead<span className="block truncate font-medium text-zinc-200">{members.find((m) => m.id === p.ownerId)?.name.split(' ')[0]}</span></span></span>}
                  </span>
                </span>
              </Link>
            )
          })}
        </div>
      )}
      {open && <NewProject onClose={() => setOpen(false)} />}
    </>
  )
}
