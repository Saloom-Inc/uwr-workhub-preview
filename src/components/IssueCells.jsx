// Status, priority and assignee of a task, shown in the row and changed right there. Used by the list and the timeline.
import { ChevronDown, ChevronUp, ChevronsUp, Equal, User } from 'lucide-react'
import { useStore } from '../data/store'
import { celebrate } from '../data/celebrate'
import { PRIORITIES, TASK_STATUSES } from '../data/constants'
import { Avatar, Badge } from './ui'

/** What the row shows, with the computer's or phone's own menu lying over it. Whoever may not change the task just sees the value. */
function Pick({ label, value, options, onChange, may, children, className = '' }) {
  if (!may) return <span className={`flex min-h-6 min-w-0 items-center ${className}`}>{children}</span>
  return (
    <span onClick={(e) => e.stopPropagation()} className={`relative -mx-1 flex min-h-6 min-w-0 items-center gap-1 rounded-md px-1 hover:bg-white/[0.06] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-brand-500 ${className}`}>
      {children}<ChevronDown size={13} aria-hidden="true" className="shrink-0 text-zinc-500 in-data-[compact]:hidden" />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </span>
  )
}
const same = (list) => list.map((x) => [x, x])

export function StatusCell({ t }) {
  const { update, mayChangeTask, issueKey } = useStore()
  return <Pick label={`Status of ${issueKey(t)}`} may={mayChangeTask(t)} value={t.status} options={same(TASK_STATUSES)} onChange={(status) => { if (status === 'Done') celebrate(); update('tasks', t.id, { status }) }} className="w-fit whitespace-nowrap"><Badge value={t.status} /></Pick>
}

const MARK = { Urgent: [ChevronsUp, 'text-rose-400'], High: [ChevronUp, 'text-rose-400'], Medium: [Equal, 'text-amber-400'], Low: [ChevronDown, 'text-sky-400'] }
export function PriorityCell({ t, small }) {
  const { update, mayChangeTask, issueKey } = useStore()
  const [Icon, tone] = MARK[t.priority] ?? MARK.Medium
  return (
    <Pick label={`Priority of ${issueKey(t)}`} may={mayChangeTask(t)} value={t.priority} options={same([...PRIORITIES].reverse())} onChange={(priority) => update('tasks', t.id, { priority })} className="w-fit whitespace-nowrap">
      {small ? <Icon size={16} role="img" aria-label={`${t.priority} priority`} className={tone} /> : <Badge value={t.priority} kind="priority" />}
    </Pick>
  )
}

/** A face and a name, or a grey "Unassigned". */
export function Who({ id, small, none = 'Unassigned' }) {
  const { memberName } = useStore()
  const name = id ? memberName(id) : none
  if (id) return <span className="flex min-w-0 items-center gap-2"><Avatar name={name} size="h-6 w-6" />{!small && <span className="truncate" title={name}>{name}</span>}</span>
  return <span className="flex min-w-0 items-center gap-2 text-zinc-500"><span role={small ? 'img' : undefined} aria-label={small ? none : undefined} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-800"><User size={13} aria-hidden="true" /></span>{!small && <span className="truncate">{none}</span>}</span>
}
export function AssigneeCell({ t, small }) {
  const { update, mayChangeTask, issueKey, members } = useStore()
  return (
    <Pick label={`Assignee of ${issueKey(t)}`} may={mayChangeTask(t)} value={t.assigneeId || ''} options={[['', 'Unassigned'], ...members.map((m) => [m.id, m.name])]} onChange={(assigneeId) => update('tasks', t.id, { assigneeId })} className={small ? '' : 'w-fit max-w-full max-sm:mx-0 sm:w-full sm:[&>:first-child]:grow'}>
      <Who id={t.assigneeId} small={small} />
    </Pick>
  )
}
