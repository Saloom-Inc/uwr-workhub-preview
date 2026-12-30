// Trainers' leave, as approved in UWR Leave: who is away, and what is still booked for them then.
import { Link } from 'react-router-dom'
import { CalendarOff } from 'lucide-react'
import { Avatar } from './ui'
import { useStore } from '../data/store'
import { fmtDate, today } from '../data/dates'
import { bookedInLeave, leaveDates, leaveOn } from '../data/leave'

/** On a class or trial: its trainer is away then. */
export function LeaveFlag({ x, className = '' }) {
  const { leave, me } = useStore()
  if (!['Scheduled', 'Booked'].includes(x.status) || x.date < today() || !leaveOn(leave, x.trainerId, x.date, x.start, x.end)) return null
  return <span className={`inline-flex w-fit items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-400 ${className}`}><CalendarOff size={12} aria-hidden="true" /> {x.trainerId === me ? 'You are on leave' : 'Trainer on leave'}</span>
}

/** Everybody's leave from today on. needsWork: only leave with something still booked, for Home. */
export default function LeaveList({ needsWork = false }) {
  const store = useStore()
  const { leave, memberName, sees, can } = store
  if (!sees('classes')) return null
  const rows = leave.filter((l) => l.end >= today()).map((l) => ({ l, booked: bookedInLeave(l, store) })).filter((r) => !needsWork || r.booked.length)
    .sort((a, b) => a.l.start.localeCompare(b.l.start))
  if (!rows.length) return null
  return (
    <section aria-labelledby="leave-list" className="anim-item panel p-5">
      <h2 id="leave-list" className="font-display text-lg font-bold tracking-tight text-zinc-100">{needsWork ? 'Trainers on leave with classes booked' : 'Trainers on leave'}</h2>
      <p className="text-sm text-zinc-500">{needsWork ? 'Open each class to choose another trainer or day.' : 'Approved leave comes from UWR Leave by itself. Nobody can be booked during it.'}</p>
      <ul className="mt-2 divide-y divide-zinc-800">
        {rows.map(({ l, booked }) => (
          <li key={l.id} id={needsWork ? undefined : `item-${l.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
            <span className="flex w-44 items-center gap-2 font-medium text-zinc-200"><Avatar name={memberName(l.memberId)} size="h-7 w-7" />{memberName(l.memberId)}</span>
            <span className="w-40 text-zinc-300">{leaveDates(l)}{l.start <= today() && <span className="block text-xs text-zinc-500">Away now</span>}</span>
            {booked.length ? <span className="flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-1.5">
              <span className="mr-1 font-medium text-rose-400">{booked.length} still booked{can('classes') && ':'}</span>
              {booked.map((b) => <Link key={b.id} to={b.to} className="inline-flex min-h-7 items-center rounded-full bg-zinc-800 px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700">{b.title}, {fmtDate(b.date)}{b.time && ` ${b.time}`}</Link>)}
            </span> : <span className="flex-1 text-zinc-500">Nothing booked</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
