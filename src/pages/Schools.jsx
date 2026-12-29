// Work in schools: after-school activities (attendance and a report per session) and school programs (weekly or monthly reports, slides).
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge as AxBadge } from '@astryxdesign/core/Badge'
import { CalendarClock, CalendarDays, CalendarPlus, FileText, GraduationCap, ImagePlus, Pencil, Plus, Printer, School, UserRound, X } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, EmptyState, Modal, PageHeader, Pills } from '../components/ui'
import { Card, CardButton, Cards, DateFace, Face, Facts, SceneCover, Section } from '../components/ui/card'
import CourseCover from '../components/CourseCover'
import { Materials, Photos } from '../components/Media'
import { useOpenParam } from '../components/useOpenParam'
import { uploadMedia } from '../data/media'
import { isTrainer } from '../data/training'
import { GROUP_STATUSES, KINDS, cameTo, lastPeriods, meetsOn, periodStart, periodText, reportState, scheduleText } from '../data/schools'
import { DAY_NAMES, fmtDate, fmtDay, today } from '../data/dates'

const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
const Problem = ({ children }) => <p role="alert" className="text-sm font-medium text-rose-400">{children}</p>
const names = (text) => [...new Set(text.split(/[\n,;]+/).map((t) => t.trim()).filter(Boolean))]

/** Set up or change a group. Only whoever is in charge of schools gets here. */
function GroupForm({ group, kind, onClose }) {
  const { members, add, update, remove, schoolLogs, error, heads } = useStore()
  const navigate = useNavigate()
  const activity = kind === 'activity'
  const [f, setF] = useState(() => ({ school: '', name: '', grades: '', start: '', end: '', startDate: today(), endDate: '', reportEvery: 'week', status: 'Active', note: '', trainerIds: [], days: [], ...group, students: (group?.students || []).join('\n') }))
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const flip = (k, v) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] })
  const people = members.filter((m) => isTrainer(m) || f.trainerIds.includes(m.id))
  const reports = schoolLogs.filter((l) => l.groupId === group?.id).length
  const save = async (e) => {
    e.preventDefault()
    if (f.start && f.end && f.end <= f.start) { setProblem('The end time is before the start time.'); return }
    if (activity && !f.days.length) { setProblem('Choose at least one day.'); return }
    if (!f.trainerIds.length) { setProblem('Choose at least one trainer.'); return }
    const data = { kind, school: f.school.trim(), name: f.name.trim(), grades: f.grades.trim(), start: f.start, end: f.start ? f.end : '', startDate: f.startDate, endDate: f.endDate, reportEvery: f.reportEvery, status: f.status, note: f.note.trim(), trainerIds: f.trainerIds, days: [...f.days].sort(), students: names(f.students) }
    const ok = group ? await update('schoolGroups', group.id, data) : await add('schoolGroups', data)
    if (!ok) { setProblem(error || 'That did not save. Try again.'); return }
    onClose(); if (!group) navigate(`/schools/${ok.id}`)
  }
  return (
    <Modal open title={group ? 'Edit' : activity ? 'Add an after-school activity' : 'Add a school program'} onClose={onClose}>
      <form onSubmit={save} className="grid grid-cols-2 gap-3">
        <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="sg-school">School</label><input id="sg-school" required className="input" value={f.school} onChange={set('school')} /></div>
        <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="sg-name">{activity ? 'Activity' : 'Program'}</label><input id="sg-name" required className="input" value={f.name} onChange={set('name')} placeholder={activity ? 'Robotics club' : 'STEM in the timetable'} /></div>
        <div className="col-span-2"><label className="label" htmlFor="sg-grades">Grades or class</label><input id="sg-grades" className="input" value={f.grades} onChange={set('grades')} placeholder="Grades 4 to 6" /></div>
        <fieldset className="col-span-2"><legend className="label">Trainers</legend>
          <div className="flex max-h-36 flex-wrap gap-x-5 gap-y-1 overflow-y-auto">{people.map((m) => <label key={m.id} className="flex min-h-7 items-center gap-2 text-sm text-zinc-200"><input type="checkbox" className="h-4 w-4 accent-brand-500" checked={f.trainerIds.includes(m.id)} onChange={() => flip('trainerIds', m.id)} />{m.name}</label>)}</div></fieldset>
        <fieldset className="col-span-2"><legend className="label">Days</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">{DAY_NAMES.map((d, i) => <label key={d} className="flex min-h-7 items-center gap-1.5 text-sm text-zinc-200"><input type="checkbox" className="h-4 w-4 accent-brand-500" checked={f.days.includes(i)} onChange={() => flip('days', i)} />{d}</label>)}</div></fieldset>
        <div><label className="label" htmlFor="sg-start">Starts at{!activity && ' (optional)'}</label><input id="sg-start" type="time" required={activity} className="input" value={f.start} onChange={set('start')} /></div>
        <div><label className="label" htmlFor="sg-end">Ends at{!activity && ' (optional)'}</label><input id="sg-end" type="time" required={activity} className="input" value={f.end} onChange={set('end')} /></div>
        <div><label className="label" htmlFor="sg-from">First day</label><input id="sg-from" type="date" className="input" value={f.startDate} onChange={set('startDate')} /></div>
        <div><label className="label" htmlFor="sg-to">Last day (optional)</label><input id="sg-to" type="date" className="input" value={f.endDate} onChange={set('endDate')} /></div>
        {!activity && <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="sg-every">Trainers report every</label><select id="sg-every" className="input" value={f.reportEvery} onChange={set('reportEvery')}><option value="week">Week</option><option value="month">Month</option></select></div>}
        {group && <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="sg-status">Status</label><select id="sg-status" className="input" value={f.status} onChange={set('status')}>{GROUP_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>}
        {activity && <div className="col-span-2"><label className="label" htmlFor="sg-students">Students, one name per line</label><textarea id="sg-students" rows={5} className="input" value={f.students} onChange={set('students')} placeholder={'Adam R.\nMaya S.'} /><p className="mt-1 text-xs text-zinc-500">You can paste a column from Excel. The trainer can change this list too.</p></div>}
        <div className="col-span-2"><label className="label" htmlFor="sg-note">Notes for the trainers (optional)</label><textarea id="sg-note" rows={2} className="input" value={f.note} onChange={set('note')} placeholder="Room, contact at the school, where the kits are" /></div>
        {problem && <div className="col-span-2"><Problem>{problem}</Problem></div>}
        {asking ? <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.04] p-3 text-sm"><span>Delete this with its {many(reports, 'report')}, photos and files? This can’t be undone.</span><span className="flex gap-2"><button type="button" className="btn-ghost" onClick={() => setAsking(false)}>Keep it</button><button type="button" className="btn-primary" onClick={async () => { if (await remove('schoolGroups', group.id)) navigate('/schools') }}>Yes, delete it</button></span></div>
          : <div className="col-span-2 flex items-center justify-between gap-2">{group && heads('schools') ? <button type="button" className="btn text-rose-400 hover:bg-rose-500/10" onClick={() => setAsking(true)}>Delete</button> : <span />}<button type="submit" className="btn-primary">{group ? 'Save' : 'Add'}</button></div>}
      </form>
    </Modal>
  )
}

/** Photos chosen before the report exists: kept here, uploaded once it is saved. */
function PhotoPicker({ files, setFiles, disabled }) {
  const input = useRef(null)
  return (
    <div><p className="label">Photos (optional)</p>
      <div className="flex flex-wrap items-center gap-2">
        {files.map((f, i) => <span key={f.name + i} className="inline-flex min-h-7 max-w-56 items-center gap-1 rounded-full bg-zinc-800 pl-3 pr-1 text-xs text-zinc-200"><span className="truncate">{f.name}</span><button type="button" className="rounded-full p-1.5 hover:bg-white/10" aria-label={`Leave out ${f.name}`} onClick={() => setFiles(files.filter((_, k) => k !== i))}><X size={12} /></button></span>)}
        <button type="button" disabled={disabled} className="btn-ghost h-9 border border-white/10 px-3 text-sm" onClick={() => input.current?.click()}><ImagePlus size={15} aria-hidden="true" /> Add photos</button>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const more = [...e.target.files]; e.target.value = ''; setFiles([...files, ...more]) }} />
      </div>
    </div>
  )
}

/** The report of one after-school session, or of a week or month in a school. */
function LogForm({ group: g, log: opened, date, onClose }) {
  // Stays as it was when this opened: saving a new report must not turn this into a fresh edit form halfway through the photos.
  const [log] = useState(opened)
  const { add, update, remove, live, error } = useStore()
  const activity = g.kind === 'activity'
  const [f, setF] = useState(() => {
    const kind = log?.kind || (activity ? 'session' : g.reportEvery)
    return { kind, date: log?.date || (activity ? date : periodStart(kind, date)), start: log?.start ?? g.start, end: log?.end ?? g.end, held: log?.held ?? true, covered: log?.covered || '', activities: log?.activities || '', next: log?.next || '', headcount: log?.headcount ?? '' }
  })
  // Everyone on today's list, plus anyone the saved report already has.
  const roster = [...new Set([...Object.keys(log?.attendance || {}), ...(log ? [] : g.students)])]
  const [away, setAway] = useState(() => new Set(Object.entries(log?.attendance || {}).filter(([, v]) => v !== 'Present').map(([n]) => n)))
  const [files, setFiles] = useState([])
  const [saved, setSaved] = useState(log || null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const flip = (n) => setAway((s) => { const next = new Set(s); if (next.has(n)) next.delete(n); else next.add(n); return next })
  const save = async (e) => {
    e.preventDefault()
    if (f.start && f.end && f.end <= f.start) { setProblem('The end time is before the start time.'); return }
    setBusy(true); setProblem('')
    const data = { kind: f.kind, date: f.date, start: activity ? f.start : '', end: activity ? f.end : '', held: f.held, covered: f.covered.trim(), activities: f.activities.trim(), next: f.next.trim(), attendance: f.held ? Object.fromEntries(roster.map((n) => [n, away.has(n) ? 'Absent' : 'Present'])) : {}, headcount: f.held && !roster.length && f.headcount !== '' ? Number(f.headcount) : '' }
    let rec = saved
    if (rec) { if (!await update('schoolLogs', rec.id, data)) rec = null } else { rec = await add('schoolLogs', { ...data, groupId: g.id }); if (rec) setSaved(rec) }
    if (!rec) { setBusy(false); setProblem(/duplicate|unique/i.test(error) ? 'You already have a report for that date. Open it from the list to change it.' : error || 'That did not save. If you already have a report for that date, open it from the list.'); return }
    const left = []
    let why = ''
    for (const file of f.held ? files : []) { try { if (!await uploadMedia(file, { logId: rec.id }, { live, add, asPhoto: true })) left.push(file) } catch (x) { left.push(file); why = x.message } }
    setBusy(false)
    if (left.length) { setFiles(left); setProblem(`The report is saved, but ${many(left.length, 'photo')} did not upload. ${why}`); return }
    onClose()
  }
  const title = activity ? `${log ? 'Edit' : 'Add'} session report` : `${log ? 'Edit' : 'Add'} ${f.kind === 'week' ? 'weekly' : 'monthly'} report`
  return (
    <Modal open title={title} onClose={onClose} width={600}>
      <form onSubmit={save} className="space-y-4">
        <p className="text-sm text-zinc-500">{g.name}, {g.school}</p>
        {activity ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="sl-date">Date</label><input id="sl-date" type="date" required max={today()} className="input" value={f.date} onChange={set('date')} /></div>
            <div><label className="label" htmlFor="sl-start">From</label><input id="sl-start" type="time" className="input" value={f.start} onChange={set('start')} /></div>
            <div><label className="label" htmlFor="sl-end">To</label><input id="sl-end" type="time" className="input" value={f.end} onChange={set('end')} /></div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label" htmlFor="sl-kind">Report for a</label><select id="sl-kind" className="input" disabled={!!saved} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, date: periodStart(e.target.value) })}><option value="week">Week</option><option value="month">Month</option></select></div>
            <div><label className="label" htmlFor="sl-period">Which one</label><select id="sl-period" className="input" value={f.date} onChange={set('date')}>{[...new Set([...lastPeriods(f.kind), f.date])].map((p) => <option key={p} value={p}>{periodText(f.kind, p)}{p === periodStart(f.kind) ? ' (now)' : ''}</option>)}</select></div>
          </div>
        )}
        {activity && <label className="flex min-h-7 items-center gap-2 text-sm text-zinc-200"><input type="checkbox" className="h-4 w-4 accent-brand-500" checked={!f.held} onChange={(e) => setF({ ...f, held: !e.target.checked })} />There was no session (holiday or cancelled)</label>}
        {f.held && activity && (roster.length ? (
          <fieldset><legend className="label">Attendance, {roster.length - away.size} of {roster.length} present</legend>
            <p className="mb-1.5 text-xs text-zinc-500">Untick whoever was absent.</p>
            <div className="grid max-h-56 gap-x-4 overflow-y-auto rounded-lg border border-white/[0.08] p-2 sm:grid-cols-2">{roster.map((n) => <label key={n} className={`flex min-h-8 items-center gap-2 text-sm ${away.has(n) ? 'text-rose-400' : 'text-zinc-200'}`}><input type="checkbox" className="h-4 w-4 accent-brand-500" checked={!away.has(n)} onChange={() => flip(n)} />{n}{away.has(n) && ', absent'}</label>)}</div></fieldset>
        ) : <div><label className="label" htmlFor="sl-count">How many students came?</label><input id="sl-count" type="number" min="0" max="1000" required className="input" value={f.headcount} onChange={set('headcount')} /><p className="mt-1 text-xs text-zinc-500">Add the students’ names on this page to tick them off next time.</p></div>)}
        {f.held ? <>
          <div><label className="label" htmlFor="sl-covered">What did you cover?</label><textarea id="sl-covered" rows={2} required className="input" value={f.covered} onChange={set('covered')} placeholder={activity ? 'e.g. Motors and gears' : 'e.g. Grades 1 and 2: simple machines. Grades 3 to 5: loops in Scratch'} /></div>
          <div><label className="label" htmlFor="sl-did">What did the students do or build?</label><textarea id="sl-did" rows={2} className="input" value={f.activities} onChange={set('activities')} placeholder="e.g. Built a spinning top launcher in pairs" /></div>
          <div><label className="label" htmlFor="sl-next">{activity ? 'Next session' : f.kind === 'week' ? 'Plan for next week' : 'Plan for next month'} (optional)</label><input id="sl-next" className="input" value={f.next} onChange={set('next')} /></div>
          {!activity && <div><label className="label" htmlFor="sl-count">Students taught (optional)</label><input id="sl-count" type="number" min="0" max="1000" className="input" value={f.headcount} onChange={set('headcount')} /></div>}
          {log ? <Photos owner={{ logId: log.id }} mayAdd /> : <PhotoPicker files={files} setFiles={setFiles} disabled={busy} />}
        </> : <div><label className="label" htmlFor="sl-why">Reason (optional)</label><input id="sl-why" className="input" value={f.covered} onChange={set('covered')} /></div>}
        {problem && <Problem>{problem}</Problem>}
        {asking ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.04] p-3 text-sm"><span>Delete this report and its photos?</span><span className="flex gap-2"><button type="button" className="btn-ghost" onClick={() => setAsking(false)}>Keep it</button><button type="button" className="btn-primary" onClick={async () => { if (await remove('schoolLogs', log.id)) onClose() }}>Yes, delete it</button></span></div>
          : <div className="flex items-center justify-between gap-2">{log ? <button type="button" className="btn text-rose-400 hover:bg-rose-500/10" onClick={() => setAsking(true)}>Delete</button> : <span />}<span className="flex gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving' : 'Save report'}</button></span></div>}
      </form>
    </Modal>
  )
}

export default function Schools() {
  const { schoolGroups, schoolLogs, can, sees, memberName } = useStore()
  const runs = can('schools'), all = sees('schools')
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const count = (k) => schoolGroups.filter((g) => g.kind === k && g.status !== 'Finished').length
  const tab = params.get('tab') || (!count('activity') && count('program') ? 'program' : 'activity')
  const list = schoolGroups.filter((g) => g.kind === tab).sort((a, b) => (a.status === 'Finished') - (b.status === 'Finished') || a.school.localeCompare(b.school) || a.name.localeCompare(b.name))
  const activity = tab === 'activity'
  return (
    <>
      <PageHeader title="Schools" subtitle={all ? 'After-school activities and school programs: who teaches where, what was covered and the materials used.' : 'The schools you teach at. Add a report after each session, or for each week or month.'}
        action={runs && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> {activity ? 'Add activity' : 'Add program'}</button>} />
      <div className="mb-5"><Pills label="Kind" value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} options={[['activity', 'After-school activities', count('activity')], ['program', 'School programs', count('program')]]} /></div>
      {!list.length ? <EmptyState text={runs ? (activity ? 'No after-school activities yet. Press Add activity and choose the school, the days and the trainer.' : 'No school programs yet. Press Add program and choose the school and its trainers.') : all ? 'Nothing here yet.' : 'You are not assigned to one yet. Whoever is in charge of Schools adds you, and it appears here.'} /> : (
        <Cards>
          {list.map((g) => {
            const st = reportState(g, schoolLogs), logs = schoolLogs.filter((l) => l.groupId === g.id && l.held)
            return (
              <li key={g.id} className="anim-item">
                <Card to={`/schools/${g.id}`} cover={<SceneCover page="/schools" name={g.school} />} badge={g.status} face={g.trainerIds.length ? <Avatar name={memberName(g.trainerIds[0])} size="h-12 w-12" /> : <Face icon={School} />}
                  title={g.name} meta={[g.school, g.grades].filter(Boolean).join(', ')} figure={logs.length} line={activity ? `${logs.length === 1 ? 'session' : 'sessions'} done${g.students.length ? `, ${many(g.students.length, 'student')}` : ''}` : `${logs.length === 1 ? 'report' : 'reports'} written`} sub={g.trainerIds.length ? `With ${g.trainerIds.map(memberName).join(', ')}` : 'No trainer yet'}
                  foot={<><CalendarClock size={15} aria-hidden="true" /><span>{scheduleText(g) || 'No days set'}{g.status === 'Active' && <span className={`block text-xs ${st.ok ? 'text-zinc-500' : 'font-medium text-rose-400'}`}>{st.text}</span>}</span></>} />
              </li>
            )
          })}
        </Cards>
      )}
      {adding && <GroupForm kind={tab} onClose={() => setAdding(false)} />}
    </>
  )
}

function Report({ l, onEdit }) {
  const { memberName, me, can } = useStore()
  const { came, of, away } = cameTo(l)
  const session = l.kind === 'session', edits = l.trainerId === me || can('schools')
  return (
    <li className="anim-item">
      <Card onClick={edits ? () => onEdit(l) : undefined} cover={<CourseCover course={{ name: l.covered || 'Session' }} className="h-28 rounded-t-lg" />} badge={l.held ? (session ? 'Done' : <AxBadge label={l.kind === 'week' ? 'Week' : 'Month'} variant="neutral" />) : 'Cancelled'} face={<DateFace date={l.date} />}
        title={l.held ? l.covered : `No session${l.covered ? `: ${l.covered}` : ''}`} meta={[session ? fmtDay(l.date) : l.kind === 'week' ? `Week of ${fmtDate(l.date)}` : periodText('month', l.date), session && l.start && l.end && `${l.start}–${l.end}`].filter(Boolean).join(', ')}
        ring={l.held && of ? { pct: Math.round((came / of) * 100), text: `${came}/${of}`, label: `${came} of ${of} present` } : undefined} figure={l.held && !of && came ? came : undefined} line={l.held ? (of || came ? (of ? 'came to the class' : came === 1 ? 'student' : 'students') : memberName(l.trainerId)) : undefined} sub={of ? (away.length ? `Absent: ${away.join(', ')}` : 'Nobody was absent') : undefined}
        foot={`By ${memberName(l.trainerId)}`} actions={edits && <CardButton onClick={() => onEdit(l)} aria-label={`Edit the report of ${fmtDate(l.date)}`}><Pencil size={13} aria-hidden="true" /> Edit</CardButton>}>
        {(l.activities || l.next) && <div className="space-y-1 text-sm">{l.activities && <p className="text-zinc-300">{l.activities}</p>}{l.next && <p className="text-zinc-500">Next: {l.next}</p>}</div>}
        <div className="relative z-[2] empty:hidden"><Photos owner={{ logId: l.id }} bare /></div>
      </Card>
    </li>
  )
}

/** The students of an after-school group and how often each one came. */
function Roster({ g, logs, mayEdit }) {
  const { update } = useStore()
  const [text, setText] = useState(null)
  const [problem, setProblem] = useState('')
  const held = logs.filter((l) => Object.keys(l.attendance || {}).length)
  const all = [...new Set([...g.students, ...held.flatMap((l) => Object.keys(l.attendance))])]
  const save = async (e) => { e.preventDefault(); if (await update('schoolGroups', g.id, { students: names(text) })) setText(null); else setProblem('That did not save. Try again.') }
  return (
    <section className="panel p-5">
      <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold tracking-tight text-zinc-100">Students ({g.students.length})</h2>{mayEdit && text === null && <button type="button" className="btn-ghost h-8 px-2 text-xs print:hidden" onClick={() => setText(g.students.join('\n'))}><Pencil size={13} aria-hidden="true" /> Edit list</button>}</div>
      {text !== null ? <form onSubmit={save} className="mt-3 space-y-2"><label className="label" htmlFor="ro-names">One name per line</label><textarea id="ro-names" rows={10} className="input" value={text} onChange={(e) => setText(e.target.value)} />{problem && <Problem>{problem}</Problem>}<div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setText(null)}>Cancel</button><button type="submit" className="btn-primary">Save list</button></div></form>
        : all.length ? <ul className="mt-2 divide-y divide-zinc-800 text-sm">{all.map((n) => { const there = held.filter((l) => n in l.attendance); return <li key={n} className="flex items-center justify-between gap-3 py-2"><span className="text-zinc-200">{n}{!g.students.includes(n) && <span className="text-zinc-500">, left</span>}</span><span className="text-xs tabular-nums text-zinc-500">{there.length ? `${there.filter((l) => l.attendance[n] === 'Present').length} of ${there.length} sessions` : 'No sessions yet'}</span></li> })}</ul>
          : <p className="mt-2 text-sm text-zinc-500">Add the names once, then tick them off after each session.</p>}
    </section>
  )
}

export function SchoolDetail() {
  const { id } = useParams()
  const { schoolGroups, schoolLogs, can, me, memberName, previewing } = useStore()
  const runs = can('schools')
  const [addDate, setAddDate] = useOpenParam('add')
  const [editing, setEditing] = useState(false)
  const [openLog, setOpenLog] = useState(null)
  const g = schoolGroups.find((x) => x.id === id)
  if (!g) return <p className="text-zinc-400">This was removed, or you are not assigned to it. <Link to="/schools" className="text-brand-400 underline underline-offset-4">Back to schools</Link></p>
  const activity = g.kind === 'activity', mine = g.trainerIds.includes(me)
  const logs = schoolLogs.filter((l) => l.groupId === id).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''))
  const st = reportState(g, schoolLogs)
  // A link from an alert opens the report for that day. If it was written meanwhile, that one opens.
  const day = /^\d{4}-\d{2}-\d{2}$/.test(addDate) ? addDate : ''
  const there = day && logs.find((l) => l.trainerId === me && l.date === (activity ? day : periodStart(g.reportEvery, day)) && l.kind === (activity ? 'session' : g.reportEvery))
  const facts = [[School, 'School', g.school], [GraduationCap, 'Grades', g.grades], [CalendarClock, 'When', scheduleText(g)], [UserRound, activity ? 'Trainers' : 'Trainers here', g.trainerIds.map(memberName).join(', ')], [CalendarDays, 'From', g.startDate && `${fmtDay(g.startDate)}${g.endDate ? ` to ${fmtDay(g.endDate)}` : ''}`], [FileText, 'Reports', !activity && `Every ${g.reportEvery}`]].filter(([, , v]) => v)
  const start = () => setAddDate(activity && st.date && !st.ok ? st.date : activity && !meetsOn(g, today()) && st.date ? st.date : today())
  return (
    <>
      <PageHeader title={g.name} subtitle={`${KINDS[g.kind]} at ${g.school}. ${st.text}.`}
        action={<div className="flex flex-wrap items-center gap-2">
          {logs.length > 0 && <button className="btn-ghost h-9 border border-white/10 px-3 text-sm" onClick={() => window.print()}><Printer size={15} /> Print</button>}
          {runs && <button className="btn-ghost h-9 border border-white/10 px-3 text-sm" onClick={() => setEditing(true)}><Pencil size={15} /> Edit</button>}
          {(runs || mine) && !previewing && <button className="btn-primary" onClick={start}><CalendarPlus size={16} /> {activity ? 'Add session report' : `Add ${g.reportEvery === 'week' ? 'weekly' : 'monthly'} report`}</button>}
        </div>} />
      <Facts items={facts}>{g.note && <p className="mt-4 whitespace-pre-wrap text-sm text-zinc-300">{g.note}</p>}</Facts>
      <Section title={activity ? 'Sessions' : 'Weekly and monthly reports'} count={logs.length} />
      {logs.length ? <Cards>{logs.map((l) => <Report key={l.id} l={l} onEdit={setOpenLog} />)}</Cards> : <EmptyState text={(runs || mine) ? 'No reports yet. Add the first one with the green button at the top.' : 'No reports yet.'} />}
      <div className={`mt-8 grid items-start gap-5 ${activity ? 'lg:grid-cols-2' : ''}`}>
        {activity && <Roster g={g} logs={logs} mayEdit={runs || mine} />}
        <Materials owner={{ groupId: g.id }} mayAdd={(runs || mine) && !previewing} />
      </div>
      {editing && <GroupForm group={g} kind={g.kind} onClose={() => setEditing(false)} />}
      {(openLog || day) && (runs || mine || openLog) && <LogForm key={openLog?.id || day} group={g} log={openLog || there || null} date={day} onClose={() => { setOpenLog(null); setAddDate('') }} />}
    </>
  )
}
