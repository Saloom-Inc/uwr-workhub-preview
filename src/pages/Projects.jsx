import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookOpen, CalendarClock, FlaskConical, FolderKanban, Lightbulb, Plus, Square } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, Modal, PageHeader, Pills, RecordForm, EmptyState } from '../components/ui'
import { Card, Cards, Face } from '../components/ui/card'
import ProjectCover from '../components/ProjectCover'
import { TEAMS } from '../data/constants'
import { PROJECT_TYPES, planFor, taskCount } from '../data/projectTypes'
import { projectFields } from './projectFields'
import { dueLabel } from '../data/dates'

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
        {mine && <p className="mb-5 text-sm text-zinc-300">You will lead this project: you add its issues and tasks and give them to people.</p>}
        <RecordForm key={type.key === 'blank' ? 'blank' : 'typed'} fields={projectFields(members, mine)} initial={{ ownerId: me || '', status: 'Planning', team: type.key === 'blank' ? 'Operations' : 'Technical' }} submitLabel="Create project" onSubmit={create} />
      </>)}
    </Modal>
  )
}

export default function Projects() {
  const { projects, tasks, memberName, level, me } = useStore()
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
      <div className="mb-5 flex flex-wrap items-center gap-3">{myOwn > 0 && myOwn < projects.length && <Pills label="Whose" value={who} onChange={setWho} options={[['all', 'Everyone'], ['mine', 'I lead']]} />}<Pills label="Team" value={team} onChange={setTeam} options={['All', ...TEAMS].map((t) => [t, t])} /></div>
      {shown.length === 0 ? <EmptyState text="No projects yet." /> : (
        <Cards>
          {shown.map((p) => {
            const pt = tasks.filter((t) => t.projectId === p.id && t.type !== 'Epic' && t.type !== 'Subtask')
            const done = pt.filter((t) => t.status === 'Done').length
            const pct = pt.length ? Math.round((done / pt.length) * 100) : 0
            const due = dueLabel(p.due)
            return (
              <li key={p.id} className="anim-item">
                <Card to={`/projects/${p.id}`} cover={<ProjectCover p={p} pct={pct} />} badge={p.status} face={p.ownerId ? <Avatar name={memberName(p.ownerId)} size="h-12 w-12" /> : <Face icon={FolderKanban} />}
                  title={p.name} meta={[p.client, p.team].filter(Boolean).join(', ')} ring={{ pct, label: `${pct}% done` }} line={`${done} of ${pt.length} tasks done`} sub={p.ownerId ? `Led by ${memberName(p.ownerId)}` : 'No lead yet'}
                  foot={<><CalendarClock size={15} aria-hidden="true" /><span className={due.tone}>{due.text}</span></>} />
              </li>
            )
          })}
        </Cards>
      )}
      {open && <NewProject onClose={() => setOpen(false)} />}
    </>
  )
}
