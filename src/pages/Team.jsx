import { useState } from 'react'
import { Badge as AxBadge } from '@astryxdesign/core/Badge'
import { Plus, Eye, KeyRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useStore } from '../data/store'
import Robot from '../components/Robot'
import { Avatar, Modal, PageHeader, RecordForm } from '../components/ui'
import { Card, CardButton, Cards } from '../components/ui/card'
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

/** Everyone gets their own robot, in the next colours down the list. It frowns when they have overdue work. */
const ROBOTS = [['#8fe0b8', '#0b3a2a', '#ffffff'], ['#ffcf45', '#c23a22', '#ffffff'], ['#8ccbf5', '#142f3f', '#ffcf45'], ['#c3b3f5', '#35215f', '#ffffff'], ['#ffab7a', '#ffffff', '#35215f'], ['#0a7a4c', '#ffcf45', '#0b3a2a'], ['#142f3f', '#8fe0b8', '#142f3f'], ['#c23a22', '#ffffff', '#c23a22']]
function PersonArt({ n, busy }) {
  const [ground, head, ink] = ROBOTS[n % ROBOTS.length]
  return (
    <span aria-hidden="true" className="flex h-28 w-full items-end justify-center overflow-hidden rounded-t-lg" style={{ background: ground }}>
      <span className="cover-part -mb-5" style={{ '--to': 'translateY(-12px) rotate(-3deg)' }}><Robot size={112} head={head} ink={ink} happy={!busy} /></span>
    </span>
  )
}

export default function Team() {
  const { members, tasks, trainings, content, add, update, remove, amOwner, canPreview, startPreview, me, previewing } = useStore()
  const [editing, setEditing] = useState(null)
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
        action={<div className="flex flex-wrap items-center gap-2">{amOwner && <Link to="/access" className="btn-ghost"><KeyRound size={16} aria-hidden="true" /> Who can do what</Link>}<button className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Add person</button></div>}
      />
      {teams.map((team) => (
        <section key={team} className="mb-8">
          <h2 className="mb-3 font-display text-xl font-bold tracking-tight">{team}</h2>
          <Cards>
            {members.filter((m) => m.team === team).map((m) => {
              const open = tasks.filter((t) => t.assigneeId === m.id && t.status !== 'Done')
              const overdue = open.filter((t) => daysFromToday(t.due) < 0).length
              const sessions = trainings.filter((t) => t.trainerId === m.id && daysFromToday(t.date) >= 0).length
              const items = content.filter((c) => c.ownerId === m.id && c.stage !== 'Published').length
              const also = [m.isTrainer && m.access !== 'trainer' && 'Trainer', m.contentLead && 'Content', ...(m.alsoTeams || [])].filter(Boolean)
              return (
                <li key={m.id} className="anim-item">
                  <Card onClick={() => setEditing(m)} cover={<PersonArt n={members.indexOf(m)} busy={overdue > 0} />} badge={<AxBadge label={m.isOwner ? 'Owner' : ACCESS_LABEL[m.access] || 'Member'} variant="neutral" />} face={<Avatar name={m.name} size="h-12 w-12" />}
                    title={m.name} meta={m.role || 'No job title yet'} figure={open.length} line={open.length === 1 ? 'open task' : 'open tasks'} sub={`${sessions} ${sessions === 1 ? 'workshop' : 'workshops'} ahead, ${items} content ${items === 1 ? 'item' : 'items'}`}
                    foot={overdue > 0 ? <span className="font-medium text-rose-400">{overdue} overdue</span> : also.length ? `Also ${also.join(', ')}` : 'Nothing overdue'}
                    actions={canPreview && !previewing && m.id !== me && <CardButton onClick={() => { startPreview(m.id); window.scrollTo(0, 0) }} aria-label={`Preview WorkHub as ${m.name}`} title={`See WorkHub as ${m.name}`}><Eye size={14} aria-hidden="true" /> Preview</CardButton>} />
                </li>
              )
            })}
          </Cards>
        </section>
      ))}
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
