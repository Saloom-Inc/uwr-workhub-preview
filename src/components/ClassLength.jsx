// Change how long a student's classes are, midway or from the start. The hours of the course decide how many classes are left.
import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { Modal } from './ui'
import { useStore } from '../data/store'
import { fmtDate, today } from '../data/dates'
import { classHours, courseHours, enrolmentProgress } from '../data/training'
import { classWord, lengthText, lengthsWith, planLength, startPlan, usualMinutes } from '../data/classLength'

const dates = (list) => list.slice(0, 4).map((s) => fmtDate(s.date)).join(', ') + (list.length > 4 ? ` and ${list.length - 4} more` : '')

/** What a new length does to the rest of the course, in plain words. */
export function LengthEffect({ plan, cancel, setCancel }) {
  const { done, doneHours, total, leftHours, ahead, sizes, changes, clashes, surplus, missing } = plan
  return (
    <div aria-live="polite" className="space-y-3 rounded-lg bg-zinc-800/60 p-4 text-sm text-zinc-300">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-display text-2xl font-bold tracking-tight text-zinc-100">{ahead ? `${classWord(ahead)} left` : 'No classes left'}</p>
        {ahead > 0 && <p>{sizes.map(([m, n]) => `${n} of ${lengthText(m)}`).join(', ')}</p>}
      </div>
      <p>{doneHours} of {total} hours done in {classWord(done)}, so {leftHours} hours are left. The course becomes {classWord(plan.planned)} in total.</p>
      <ul className="list-disc space-y-1 pl-5">
        {changes.length > 0 && <li>{classWord(changes.length)} already booked {changes.length === 1 ? 'gets' : 'get'} the new end time. The trainer gets one alert.</li>}
        {clashes.length > 0 && <li>The trainer has something else straight after on {dates(clashes)}. {clashes.length === 1 ? 'That class keeps its' : 'Those classes keep their'} length, and the hours are counted that way.</li>}
        {missing > 0 && <li>{classWord(missing)} still to book.</li>}
      </ul>
      {surplus.length > 0 && !setCancel && <p>{classWord(surplus.length)} at the end {surplus.length === 1 ? 'is' : 'are'} booked beyond the course hours: {dates(surplus.map((x) => x.s))}.</p>}
      {surplus.length > 0 && setCancel && <label className="flex cursor-pointer items-start gap-2 font-medium text-zinc-100"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-brand-500" checked={cancel} onChange={(e) => setCancel(e.target.checked)} /><span>Cancel the {surplus.length === 1 ? 'class' : `${surplus.length} classes`} booked beyond the course hours: {dates(surplus.map((x) => x.s))}</span></label>}
    </div>
  )
}

/** Classes that were already too many before the change are not cancelled unless somebody says so. */
// eslint-disable-next-line react-refresh/only-export-components
export const cancelByDefault = (ctx, plan) => plan.surplus.length > 0 && planLength({ ...ctx, minutes: 0, from: '' }).surplus.length === 0

const startsAt = (s) => Date.parse(`${s.date}T${s.start}:00+04:00`) // class times are Dubai time

export function ClassLength({ enrolment, onClose, onBook }) {
  const { students, courses, sessions, trials, setClassLength } = useStore()
  const course = courses.find((c) => c.id === enrolment.courseId), ctx = { enrolment, course, sessions, trials }
  const usual = usualMinutes(enrolment, course, sessions)
  const [now] = useState(() => Date.now())
  const ahead = sessions.filter((s) => s.enrolmentId === enrolment.id && s.status === 'Scheduled' && startsAt(s) > now).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  const [f, setF] = useState(() => ({ minutes: usual || 60, from: ahead[0] ? `${ahead[0].date} ${ahead[0].start}` : `${today()} 00:00`, hours: courseHours(enrolment, sessions, course).total || '' }))
  const [cancel, setCancel] = useState(null)
  const [state, setState] = useState({})
  const plan = planLength({ ...ctx, minutes: f.minutes, hours: f.hours, from: f.from })
  const drop = cancel ?? cancelByDefault(ctx, plan)
  const p = enrolmentProgress(enrolment, sessions)
  const save = async (e) => {
    e.preventDefault()
    setState({ busy: true })
    const problem = await setClassLength(enrolment.id, plan, drop)
    setState(problem === '' ? { saved: plan } : { problem: problem || 'That did not save. Try again.' })
  }
  const name = students.find((s) => s.id === enrolment.studentId)?.name ?? 'this student'
  return (
    <Modal open title={`Class length for ${name}`} onClose={onClose}>
      {state.saved ? (
        <div className="space-y-4">
          <p role="status" className="text-sm text-zinc-200">Saved. Classes are now {lengthText(state.saved.each)}, with {classWord(state.saved.ahead)} left.{state.saved.missing > 0 && ` ${state.saved.missing} of them ${state.saved.missing === 1 ? 'is' : 'are'} not booked yet.`}</p>
          <div className="flex justify-end gap-2"><button type="button" className={state.saved.missing ? 'btn-ghost' : 'btn-primary'} onClick={onClose}>Done</button>{state.saved.missing > 0 && <button type="button" className="btn-primary" onClick={() => onBook(enrolment.id)}><CalendarPlus size={16} aria-hidden="true" /> Book {classWord(state.saved.missing)}</button>}</div>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <p className="text-sm text-zinc-400">{course?.name}. Now {classWord(p.planned)}{usual > 0 && ` of ${lengthText(usual)}`}, {p.done} done.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="label" htmlFor="cl-min">New class length</label><select id="cl-min" className="input" value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })}>{lengthsWith(f.minutes, usual).map((m) => <option key={m} value={m}>{lengthText(m)}</option>)}</select></div>
            <div><label className="label" htmlFor="cl-from">Starting with</label><select id="cl-from" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} disabled={!ahead.length}>
              {!ahead.length && <option value={f.from}>The next class</option>}
              {ahead.map((s, i) => <option key={s.id} value={`${s.date} ${s.start}`}>{fmtDate(s.date)}, {s.start}{i === 0 ? ' (next)' : ''}</option>)}
            </select></div>
            <div><label className="label" htmlFor="cl-hours">Hours in the course</label><input id="cl-hours" type="number" min="0.5" max="2000" step="0.25" className="input" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} placeholder={String(plan.total)} /></div>
          </div>
          <LengthEffect plan={plan} cancel={drop} setCancel={setCancel} />
          {state.problem && <p role="alert" className="text-sm font-medium text-rose-400">{state.problem}</p>}
          <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn-primary" disabled={state.busy}>{state.busy ? 'Saving' : 'Save the new length'}</button></div>
        </form>
      )}
    </Modal>
  )
}

/** Class length and number of classes when a course starts. value: { minutes, planned }, both empty = as the course says. */
export function StartLength({ id, course, value, onChange }) {
  const plan = startPlan(course, value.minutes, value.planned), usual = Math.round(classHours(course?.duration) * 60)
  const each = Number(value.minutes) || usual
  return (
    <>
      <div><label className="label" htmlFor={`${id}-min`}>Class length</label><select id={`${id}-min`} className="input" value={value.minutes} onChange={(e) => onChange({ ...value, minutes: e.target.value })}>
        <option value="">{usual ? `${lengthText(usual)}, as the course` : 'As the course'}</option>{lengthsWith().filter((m) => m !== usual).map((m) => <option key={m} value={m}>{lengthText(m)}</option>)}
      </select></div>
      <div><label className="label" htmlFor={`${id}-n`}>Classes</label><input id={`${id}-n`} type="number" min="1" max="500" className="input" value={value.planned} onChange={(e) => onChange({ ...value, planned: e.target.value })} placeholder={String(plan.sessionsPlanned)} aria-describedby={`${id}-sum`} />
        <p id={`${id}-sum`} aria-live="polite" className="mt-1 text-xs text-zinc-500">{classWord(plan.sessionsPlanned)}{each > 0 && `, ${Math.round((plan.courseHours || (plan.sessionsPlanned * each) / 60) * 100) / 100} hours`}</p></div>
    </>
  )
}
