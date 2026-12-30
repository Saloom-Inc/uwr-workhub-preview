// One trainer's day with what they wrote after each class. The alert "… has finished for today" opens this.
import { Link } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Clock, X } from 'lucide-react'
import { Avatar } from './ui'
import { useStore } from '../data/store'
import { dayByTrainer } from '../data/opsDay'
import { RATING_WORDS } from '../data/training'
import { slotText } from '../data/trials'

const SAYS = { in: ['Report is in', CheckCircle2, 'text-emerald-400'], missing: ['Report is missing', AlertCircle, 'text-amber-400'], coming: ['Still to come', Clock, 'text-zinc-500'] }
const Line = ({ label, children }) => (children ? <div className="sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-3"><dt className="text-zinc-500">{label}</dt><dd className="min-w-0 whitespace-pre-line break-words text-zinc-200">{children}</dd></div> : null)

const attended = (a) => { const all = Object.values(a || {}); return all.length ? `${all.filter((v) => v === 'Present').length} of ${all.length} present` : '' }

/** What was written, whichever kind of class it was: [[label, text]]. */
function written(item, trainer, date, { sessions, trials, schoolLogs, courses, enrolments }) {
  const s = sessions.find((x) => x.id === item.id)
  if (s) {
    const skills = Object.entries(s.ratings || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k}: ${RATING_WORDS[v]}`).join(', ')
    return [['Course', courses.find((c) => c.id === enrolments.find((e) => e.id === s.enrolmentId)?.courseId)?.name], ['Attendance', s.attendance], ['Covered', s.topics], ['Skills', skills], ['Feedback', s.feedback], ['Next step', s.homework]]
  }
  const t = trials.find((x) => x.id === item.id)
  if (t) return [['How it went', [t.level, t.report].filter(Boolean).join('. ')], ['Best course', courses.find((c) => c.id === t.fitCourseId)?.name]]
  const logs = schoolLogs.filter((l) => l.groupId === item.id && l.kind === 'session' && l.date === date)
  const log = logs.find((l) => l.trainerId === trainer) || logs[0]
  return log ? [['Attendance', attended(log.attendance)], ['Covered', log.covered], ['Activities', log.activities], ['Next step', log.next]] : []
}

export default function DayReports({ trainer, date, onOpen, onClose }) {
  const store = useStore()
  const items = dayByTrainer(date, store).find((r) => r.id === trainer)?.items ?? []
  const name = store.memberName(trainer)
  const link = 'min-h-7 text-sm font-medium text-brand-400 underline underline-offset-4'
  return (
    <section aria-labelledby="day-reports" className="anim-item panel mb-5 p-5">
      <div className="flex items-start gap-3">
        <Avatar name={name} size="h-9 w-9" />
        <div className="min-w-0 flex-1"><h2 id="day-reports" className="font-display text-lg font-bold leading-snug tracking-tight text-zinc-100">Reports from {name}</h2>
          <p className="text-sm text-zinc-500">{slotText({ date })}, {items.length} {items.length === 1 ? 'class' : 'classes'}</p></div>
        <button type="button" onClick={onClose} aria-label="Close the reports" className="btn-ghost p-2"><X size={16} aria-hidden="true" /></button>
      </div>
      {!items.length ? <p className="mt-3 text-sm text-zinc-500">No classes on this day any more.</p> : (
        <ul className="mt-3 divide-y divide-zinc-800">{items.map((i) => {
          const [says, Icon, tone] = SAYS[i.state]
          const lines = i.state === 'in' ? written(i, trainer, date, store).filter(([, v]) => v) : []
          return (
            <li key={i.id} className="py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="min-w-0 break-words font-medium text-zinc-100">{i.time && <span className="mr-2 tabular-nums text-zinc-400">{i.time}</span>}{i.title}</h3>
                <span className={`flex items-center gap-1.5 text-sm ${tone}`}><Icon size={15} aria-hidden="true" />{says}</span>
                {i.to.startsWith('/sessions') ? <button type="button" className={`${link} sm:ml-auto`} aria-label={`Open the class, ${i.title}`} onClick={() => onOpen(i.id)}>Open the class</button>
                  : <Link className={`${link} sm:ml-auto`} to={i.to} aria-label={`Open ${i.title}`}>Open it</Link>}
              </div>
              {lines.length > 0 && <dl className="mt-2 space-y-1.5 text-sm">{lines.map(([l, v]) => <Line key={l} label={l}>{v}</Line>)}</dl>}
            </li>
          )
        })}</ul>
      )}
    </section>
  )
}
