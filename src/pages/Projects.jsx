import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, Badge, Modal, PageHeader, Pills, RecordForm, EmptyState, Ring } from '../components/ui'
import { TEAMS } from '../data/constants'
import { projectFields } from './projectFields'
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

export default function Projects() {
  const { projects, tasks, members, add, memberName, isOps } = useStore()
  const [open, setOpen] = useState(false)
  const [team, setTeam] = useState('All')
  const navigate = useNavigate()
  const shown = projects.filter((p) => team === 'All' || p.team === team)

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Client installations, camps and internal initiatives."
        action={isOps && <button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> New project</button>}
      />
      <div className="mb-5"><Pills label="Team" value={team} onChange={setTeam} options={['All', ...TEAMS].map((t) => [t, t])} /></div>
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
                    <Avatar name={memberName(p.ownerId)} size="h-8 w-8" />
                  </span>
                </span>
              </Link>
            )
          })}
        </div>
      )}
      <Modal open={open} title="New project" onClose={() => setOpen(false)}>
        <RecordForm
          fields={projectFields(members)}
          initial={{ status: 'Planning', team: 'Operations' }}
          submitLabel="Create project"
          onSubmit={async (data) => { const p = await add('projects', data); setOpen(false); if (p) navigate(`/projects/${p.id}`) }}
        />
      </Modal>
    </>
  )
}
