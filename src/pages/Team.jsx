import { useState } from 'react'
import { Plus, Crown, Eye, KeyRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useStore } from '../data/store'
import Robot from '../components/Robot'
import { Modal, PageHeader, RecordForm } from '../components/ui'
import { DOMAINS, TEAMS } from '../data/constants'
import { daysFromToday } from '../data/dates'

export const ACCESS_LABEL = { member: 'Member', trainer: 'Trainer', ops: 'Ops admin', admin: 'Admin' }
const ACCESS_OPTIONS = [
  { value: 'member', label: 'Member (works on issues)' },
  { value: 'trainer', label: 'Trainer (availability, sessions, student feedback)' },
  { value: 'ops', label: 'Ops admin (projects, scheduling, students)' },
  { value: 'admin', label: 'Admin (everything, manages the team)' },
]
const baseFields = [
  { name: 'name', label: 'Name', required: true },
  { name: 'role', label: 'Job title' },
  { name: 'team', label: 'Main team', type: 'select', options: TEAMS },
  { name: 'email', label: 'Login email (same as UWR Leave)', type: 'email', required: true },
  { name: 'access', label: 'Access', type: 'select', options: ACCESS_OPTIONS },
  { name: 'isTrainer', label: 'Also takes training sessions?', type: 'select', options: [{ value: 'false', label: 'No' }, { value: 'true', label: 'Yes: also a trainer (availability, sessions, feedback)' }] },
  { name: 'alsoTeams', label: 'Also works on', type: 'checks', options: DOMAINS, hint: 'Tick as many as you need. Sales and Marketing open those pages, and that team’s head also sees this person’s to-dos.' },
  { name: 'contentLead', label: 'Manages content?', type: 'select', options: [{ value: 'false', label: 'No' }, { value: 'true', label: 'Yes: runs the content library and pipeline' }] },
  { name: 'managerId', label: 'Who sees their to-dos and daily report?', type: 'select', options: [] },
  { name: 'phone', label: 'WhatsApp number (with country code)', placeholder: '+971 50 123 4567' },
  { name: 'notifyWhatsapp', label: 'WhatsApp session alerts', type: 'select', options: [{ value: 'true', label: 'On: new session + 15-minute reminder' }, { value: 'false', label: 'Off' }] },
]
const toForm = (m) => ({ ...m, isTrainer: String(!!m.isTrainer), contentLead: String(!!m.contentLead), notifyWhatsapp: String(m.notifyWhatsapp !== false) })
const fromForm = (d) => ({ ...d, alsoTeams: (d.alsoTeams || []).filter((t) => t !== d.team), phone: (d.phone || '').replace(/[^\d+]/g, ''), isTrainer: d.isTrainer === 'true' || d.access === 'trainer', contentLead: d.contentLead === 'true', notifyWhatsapp: d.notifyWhatsapp !== 'false' })

const Chip = ({ children }) => <span className="inline-flex items-center gap-1 rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs font-medium text-zinc-200">{children}</span>

/** Everyone gets their own robot, in the next colours down the list. It frowns when they have overdue work. */
const ROBOTS = [['var(--art-mint)', 'var(--art-pine)', '#ffffff'], ['var(--art-sun)', 'var(--art-brick)', '#ffffff'], ['var(--art-sky)', 'var(--art-night)', 'var(--art-sun)'], ['var(--art-lilac)', 'var(--art-plum)', '#ffffff'], ['var(--art-peach)', '#ffffff', 'var(--art-plum)'], ['var(--art-leaf)', 'var(--art-sun)', 'var(--art-pine)'], ['var(--art-night)', 'var(--art-mint)', 'var(--art-night)'], ['var(--art-brick)', '#ffffff', 'var(--art-brick)']]
function PersonArt({ n, busy }) {
  const [ground, head, ink] = ROBOTS[n % ROBOTS.length]
  return (
    <span aria-hidden="true" className="flex w-28 shrink-0 items-end justify-center overflow-hidden rounded-l-lg" style={{ background: ground }}>
      <span className="cover-part -mb-5" style={{ '--to': 'translateY(-12px) rotate(-3deg)' }}><Robot size={96} head={head} ink={ink} happy={!busy} /></span>
    </span>
  )
}

export default function Team() {
  const { members, tasks, trainings, content, add, update, remove, amOwner, canPreview, startPreview, me, previewing, myAccess } = useStore()
  const [editing, setEditing] = useState(null)
  const [person, setPerson] = useState(null)
  const mayEdit = myAccess === 'admin' // as in the database
  // Only the owner makes or changes admins (the database enforces this too). The owner always stays admin.
  const editingOwner = editing && editing !== 'new' && editing.isOwner
  const editingAdmin = editing && editing !== 'new' && editing.access === 'admin'
  const accessOpts = editingOwner ? ACCESS_OPTIONS.filter((o) => o.value === 'admin')
    : amOwner ? ACCESS_OPTIONS
      : editingAdmin ? ACCESS_OPTIONS.filter((o) => o.value === 'admin') : ACCESS_OPTIONS.filter((o) => o.value !== 'admin')
  const heads = [{ value: '', label: 'Only the owner' }, ...members.filter((m) => !m.isOwner && m.id !== editing?.id).map((m) => ({ value: m.id, label: `${m.name} and the owner` }))]
  const fields = baseFields.filter((f) => !(editingOwner && f.name === 'managerId')) // nobody sees the owner's
    .map((f) => (f.name === 'access' ? { ...f, options: accessOpts } : f.name === 'managerId' ? { ...f, options: heads } : f))
  const teams = TEAMS.filter((t) => members.some((m) => m.team === t))

  return (
    <>
      <PageHeader
        title="Team"
        subtitle={`${members.length} people across ${teams.length} teams. People log in with their UWR Google or UWR Leave email.`}
        action={<div className="flex flex-wrap items-center gap-2">{amOwner && <Link to="/access" className="btn-ghost"><KeyRound size={16} aria-hidden="true" /> Who can do what</Link>}{mayEdit && <button className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Add person</button>}</div>}
      />
      {teams.map((team) => (
        <section key={team} className="mb-8">
          <h2 className="mb-3 font-display text-xl font-bold tracking-tight">{team}</h2>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {members.filter((m) => m.team === team).map((m) => {
              const open = tasks.filter((t) => t.assigneeId === m.id && t.status !== 'Done')
              const overdue = open.filter((t) => daysFromToday(t.due) < 0).length
              const sessions = trainings.filter((t) => t.trainerId === m.id && daysFromToday(t.date) >= 0).length
              const items = content.filter((c) => c.ownerId === m.id && c.stage !== 'Published').length
              return (
                <div key={m.id} className="cover-host anim-item lift panel relative flex flex-col">
                  <button onClick={() => (mayEdit ? setEditing(m) : setPerson(m))} className="flex flex-1 items-stretch rounded-lg text-left">
                    <PersonArt n={members.indexOf(m)} busy={overdue > 0} />
                    <span className="flex min-w-0 flex-1 flex-col p-4">
                      <span className="font-display text-lg font-bold pr-20 leading-snug tracking-tight text-zinc-100">{m.name}</span>
                      <span className="text-sm text-zinc-500">{m.role || 'No job title yet'}</span>
                      <span className="mt-2.5 flex min-h-6 flex-wrap gap-1.5">
                        {m.isOwner && <Chip><Crown size={12} aria-hidden="true" /> Owner</Chip>}
                        {m.access && m.access !== 'member' && <Chip>{ACCESS_LABEL[m.access]}</Chip>}
                        {m.isTrainer && m.access !== 'trainer' && <Chip>Trainer</Chip>}
                        {m.contentLead && <Chip>Content</Chip>}
                        {(m.alsoTeams || []).map((t) => <Chip key={t}>{t}</Chip>)}
                      </span>
                      <span className="mt-auto flex w-full gap-5 pt-3 text-xs text-zinc-500">
                        {[[open.length, open.length === 1 ? 'task' : 'tasks'], [sessions, 'sessions'], [items, 'content']].map(([n, l]) => <span key={l}><span className="figure block text-xl text-zinc-100">{n}</span>{l}</span>)}
                      </span>
                      {overdue > 0 && <span className="mt-2 text-xs font-medium text-rose-400">{overdue} overdue</span>}
                    </span>
                  </button>
                  {canPreview && !previewing && m.id !== me && (
                    <button onClick={() => { startPreview(m.id); window.scrollTo(0, 0) }} title={`See WorkHub as ${m.name}`} className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 shadow-[var(--shadow-stock)] transition-transform hover:scale-105">
                      <Eye size={14} aria-hidden="true" /> Preview
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}
      <Modal open={!!person} title={person?.name} onClose={() => setPerson(null)} width={420}>
        {person && <dl className="space-y-3 text-sm">
          {[['Job', person.role || 'No job title yet'], ['Team', [person.team, ...(person.alsoTeams || [])].join(', ')], ['Email', person.email && <a href={`mailto:${person.email}`} className="break-all text-brand-400 underline underline-offset-4">{person.email}</a>]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-xs text-zinc-500">{k}</dt><dd className="text-zinc-100">{v}</dd></div>)}
        </dl>}
      </Modal>
      <Modal open={!!editing} title={editing === 'new' ? 'Add person' : 'Edit person'} onClose={() => setEditing(null)}>
        <RecordForm
          fields={fields}
          initial={editing === 'new' ? { team: 'Technical', access: 'member', isTrainer: 'false', contentLead: 'false', notifyWhatsapp: 'true' } : editing && toForm(editing)}
          onSubmit={(raw) => { const data = fromForm(raw); if (editing === 'new') add('members', data); else update('members', editing.id, data); setEditing(null) }}
          onDelete={editing && editing !== 'new' && !editing.isOwner && (amOwner || editing.access !== 'admin') ? () => { remove('members', editing.id); setEditing(null) } : undefined}
        />
      </Modal>
    </>
  )
}
