import { useState } from 'react'
import { useOpenParam } from '../components/useOpenParam'
import { Plus } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, Badge, DateLeaf, Modal, PageHeader, Pills, RecordForm, EmptyState } from '../components/ui'
import { TRAINING_MODES, TRAINING_STATUSES } from '../data/constants'
import { daysFromToday } from '../data/dates'

const fields = (members) => [
  { name: 'title', label: 'Workshop title', required: true, full: true },
  { name: 'location', label: 'School or location' },
  { name: 'mode', label: 'Mode', type: 'select', options: TRAINING_MODES },
  { name: 'trainerId', label: 'Trainer', type: 'select', options: members.map((m) => ({ value: m.id, label: m.name })) },
  { name: 'status', label: 'Status', type: 'select', options: TRAINING_STATUSES },
  { name: 'date', label: 'Date', type: 'date', required: true },
  { name: 'time', label: 'Start time', type: 'time' },
  { name: 'durationHrs', label: 'Duration (hours)', type: 'number', step: '0.5' },
  { name: 'participants', label: 'Participants', type: 'number' },
  { name: 'notes', label: 'Notes and feedback', type: 'textarea' },
]

const MODE_TONE = { 'On-site': 'var(--color-leaf)', Online: '#245bcc', Hybrid: '#7a4bd0' }

export default function Workshops() {
  const { trainings, members, add, update, remove, memberName } = useStore()
  const [tab, setTab] = useState('Upcoming')
  const [openId, setOpenId] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const editing = adding ? 'new' : trainings.find((t) => t.id === openId) || null
  const setEditing = (t) => { setAdding(t === 'new'); if (t !== 'new') setOpenId(t?.id || '') }

  const list = trainings
    .filter((t) => (tab === 'Upcoming' ? daysFromToday(t.date) >= 0 : daysFromToday(t.date) < 0))
    .sort((a, b) => (tab === 'Upcoming' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)))
  const delivered = trainings.filter((t) => t.status === 'Delivered')
  const hours = delivered.reduce((s, t) => s + Number(t.durationHrs || 0), 0)
  const learners = delivered.reduce((s, t) => s + Number(t.participants || 0), 0)

  return (
    <>
      <PageHeader
        title="Workshops"
        subtitle={`${delivered.length} ${delivered.length === 1 ? 'workshop' : 'workshops'} delivered, ${hours} hours, ${learners} learners reached`}
        action={<button className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Schedule workshop</button>}
      />
      <div className="mb-5"><Pills label="When" value={tab} onChange={setTab} options={[['Upcoming', 'Upcoming'], ['Past', 'Past']]} /></div>
      {list.length === 0 ? <EmptyState text={`No ${tab.toLowerCase()} workshops.`} /> : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {list.map((t) => (
            <li key={t.id} className="anim-item">
              <button type="button" onClick={() => setEditing(t)} className="panel lift flex h-full w-full items-center gap-4 p-4 text-left">
                <DateLeaf date={t.date} tone={MODE_TONE[t.mode]} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><span className="font-display text-lg font-bold leading-snug tracking-tight text-zinc-100">{t.title}</span><Badge value={t.status} /></span>
                  <span className="mt-1 block text-sm text-zinc-500">{[t.time, `${t.durationHrs} hours`, t.mode, t.location].filter(Boolean).join(', ')}</span>
                  <span className="mt-3 flex items-center gap-2 text-sm text-zinc-300"><Avatar name={memberName(t.trainerId)} size="h-6 w-6" />{memberName(t.trainerId)}</span>
                </span>
                <span className="shrink-0 text-center"><span className="figure block text-3xl text-zinc-100">{t.participants || 0}</span><span className="text-xs text-zinc-500">learners</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!editing} title={editing === 'new' ? 'Schedule workshop' : 'Edit workshop'} onClose={() => setEditing(null)}>
        <RecordForm
          fields={fields(members)}
          initial={editing === 'new' ? { status: 'Scheduled', mode: 'On-site', durationHrs: 2 } : editing}
          onSubmit={(data) => { if (editing === 'new') add('trainings', data); else update('trainings', editing.id, data); setEditing(null) }}
          onDelete={editing && editing !== 'new' ? () => { remove('trainings', editing.id); setEditing(null) } : undefined}
        />
      </Modal>
    </>
  )
}
