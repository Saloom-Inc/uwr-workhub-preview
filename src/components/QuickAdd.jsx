import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { useStore } from '../data/store'

/** Add a task without leaving the List or Timeline: type, press Enter, type the next one. */
export default function QuickAdd({ projectId }) {
  const { tasks, members, me, add } = useStore()
  const blank = { title: '', parentId: '', assigneeId: '', start: '', due: '' }
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const [open, setOpen] = useState(false) // the details show once someone starts typing
  const title = useRef(null)
  const epics = tasks.filter((t) => t.projectId === projectId && t.type === 'Epic')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const wrongDates = f.start && f.due && f.due < f.start

  const submit = async (e) => {
    e.preventDefault()
    if (!f.title.trim() || busy || wrongDates) return
    setBusy(true)
    const rec = await add('tasks', { ...f, title: f.title.trim(), projectId, type: 'Task', status: 'To do', priority: 'Medium', description: '', labels: [], estimate: '', reporterId: me || '' })
    setBusy(false)
    if (!rec) return
    setSaid(`Added: ${rec.title}`)
    // Keep the epic and the person: the next task is often for the same ones.
    setF((x) => ({ ...x, title: '', start: '', due: '' }))
    title.current?.focus()
  }

  return (
    <form onSubmit={submit} aria-label="Add a task" className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
      <div className="min-w-0 flex-1 basis-48"><label className="label" htmlFor="qa-title">New task</label>
        <input id="qa-title" ref={title} className="input" value={f.title} onChange={(e) => { set('title')(e); setOpen(true) }} placeholder="What needs to be done?" /></div>
      {open && epics.length > 0 && <div className="basis-44"><label className="label" htmlFor="qa-epic">Epic</label>
        <select id="qa-epic" className="input" value={f.parentId} onChange={set('parentId')}><option value="">None</option>{epics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></div>}
      {open && <><div className="basis-40"><label className="label" htmlFor="qa-who">Assignee</label>
        <select id="qa-who" className="input" value={f.assigneeId} onChange={set('assigneeId')}><option value="">Unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
      <div><label className="label" htmlFor="qa-start">Start date</label><input id="qa-start" type="date" className="input" value={f.start} onChange={set('start')} /></div>
      <div><label className="label" htmlFor="qa-due">Due date</label><input id="qa-due" type="date" className="input" value={f.due} min={f.start || undefined} onChange={set('due')} /></div></>}
      <button className="btn-primary" disabled={!f.title.trim() || busy || !!wrongDates}><Plus size={16} aria-hidden="true" /> Add task</button>
      <p role="status" className={`basis-full text-sm text-zinc-400 ${said || wrongDates ? '' : 'sr-only'}`}>{wrongDates ? 'The due date is before the start date.' : said}</p>
    </form>
  )
}
