// A personal to-do list: type in plain words, break a to-do into steps, repeat it, write notes in it.
import { useMemo, useState } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronRight, ListChecks, Plus, Repeat, Sparkles, Star, StickyNote, Trash2, X } from 'lucide-react'
import { useStore } from '../data/store'
import { addDaysIso, dueLabel, fmtDate, mondayOf, today } from '../data/dates'
import { REPEATS, byUrgency, newStep, nextDue, readTodo, repeatLabel } from '../data/todos'
import { celebrate } from '../data/celebrate'
import { EmptyState } from './ui'

const whenLabel = (iso) => (iso ? dueLabel(iso).text : 'No date')

function Tick({ done, label, onClick, small }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={label} onClick={onClick} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full">
      <span className={`flex items-center justify-center rounded-full border-2 transition-colors ${small ? 'h-4.5 w-4.5' : 'h-5.5 w-5.5'} ${done ? 'border-brand-500 bg-brand-500 text-on-brand' : 'border-zinc-500 hover:border-brand-400'}`}>
        {done && <Check size={small ? 11 : 14} strokeWidth={3} aria-hidden="true" />}
      </span>
    </button>
  )
}

function AddTodo({ onAdd }) {
  const [text, setText] = useState('')
  const [plain, setPlain] = useState(false) // keep the words as typed
  const read = readTodo(text)
  const got = [read.due && whenLabel(read.due), read.repeat && repeatLabel(read.repeat).toLowerCase(), read.important && 'important', read.due === '' && 'no date'].filter(Boolean)
  const add = (e) => {
    e.preventDefault()
    if (!text.trim()) return
    onAdd([plain ? { title: text.trim() } : read]); setText(''); setPlain(false)
  }
  // A pasted list becomes one to-do per line.
  const paste = (e) => {
    const rows = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.replace(/^[\s\-•*]+|^\s*\d+[.)]\s+/g, '').trim()).filter(Boolean)
    if (rows.length < 2) return
    e.preventDefault(); onAdd(rows.slice(0, 50).map((r) => readTodo(r)))
  }
  return (
    <form onSubmit={add} className="mb-4">
      <div className="flex gap-2">
        <input aria-label="Add a to-do" aria-describedby="todo-hint" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setPlain(false) }} onPaste={paste} maxLength={300} placeholder="Add a to-do" className="input" />
        <button className="btn-primary shrink-0" disabled={!text.trim()}><Plus size={16} aria-hidden="true" /> Add</button>
      </div>
      <p id="todo-hint" className="mt-2 flex min-h-6 flex-wrap items-center gap-2 text-xs text-zinc-500">
        {got.length > 0 && !plain
          ? <><span className="rounded-full bg-sun px-2.5 py-1 font-medium text-on-sun">{read.title}: {got.join(', ')}</span><button type="button" className="min-h-6 underline underline-offset-2" onClick={() => setPlain(true)}>Keep my words as typed</button></>
          : 'Try “Call the school tomorrow !” or “Charge robots every Friday”. Paste a list to add many.'}
      </p>
    </form>
  )
}

function Editor({ t, save, onDelete }) {
  const [title, setTitle] = useState(t.title)
  const [note, setNote] = useState(t.note)
  const [step, setStep] = useState('')
  const t0 = today()
  const quick = [['Today', t0], ['Tomorrow', addDaysIso(t0, 1)], ['Next week', addDaysIso(mondayOf(t0), 7)], ['No date', '']]
  const id = (k) => `td-${k}-${t.id}`
  const addStep = (e) => { e.preventDefault(); if (step.trim()) { save({ steps: [...t.steps, newStep(step)] }); setStep('') } }
  return (
    <div className="mb-3 ml-9 space-y-4 rounded-lg bg-zinc-800/60 p-4">
      <form onSubmit={addStep}><label className="label" htmlFor={id('step')}>Add a subtask</label>
        <div className="flex gap-2"><input id={id('step')} value={step} onChange={(e) => setStep(e.target.value)} maxLength={200} className="input" placeholder="Type it and press Enter" />
          <button className="btn-ghost shrink-0" disabled={!step.trim()}><Plus size={15} aria-hidden="true" /> Add subtask</button></div>
      </form>
      <div role="group" aria-label="Do it" className="flex flex-wrap items-end gap-2">
        {quick.map(([l, d]) => <button key={l} type="button" aria-pressed={(t.due || '') === d} onClick={() => save({ due: d, ...(d === '' && { repeat: '' }) })} className={`rounded-full px-3 py-1.5 text-sm ${(t.due || '') === d ? 'bg-brand-500 font-medium text-on-brand' : 'bg-zinc-900 text-zinc-300 hover:underline'}`}>{l}</button>)}
        <div><label className="sr-only" htmlFor={id('due')}>Date</label><input id={id('due')} type="date" className="input h-9 w-40" value={t.due || ''} onChange={(e) => save({ due: e.target.value })} /></div>
        <div><label className="sr-only" htmlFor={id('rep')}>Repeat</label><select id={id('rep')} className="input h-9" value={t.repeat} onChange={(e) => save({ repeat: e.target.value, ...(e.target.value && !t.due && { due: t0 }) })}>{REPEATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor={id('title')}>To-do</label><input id={id('title')} className="input" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => (title.trim() ? title.trim() !== t.title && save({ title: title.trim() }) : setTitle(t.title))} /></div>
        <div><label className="label" htmlFor={id('note')}>Notes</label><textarea id={id('note')} rows={2} className="input" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== t.note && save({ note })} placeholder="Anything worth remembering" /></div>
      </div>
      <button type="button" className="btn text-rose-400 hover:bg-rose-500/10" onClick={onDelete}><Trash2 size={15} aria-hidden="true" /> Delete to-do</button>
    </div>
  )
}

function Todo({ t, open, setOpen, save, tick, onDelete }) {
  const done = !!t.doneAt
  const due = dueLabel(t.due)
  const stepsDone = t.steps.filter((s) => s.done).length
  return (
    <li>
      <div className="flex items-start gap-2 py-2">
        <Tick done={done} label={t.title} onClick={() => tick(t)} />
        <button type="button" aria-expanded={open} onClick={() => setOpen(open ? '' : t.id)} className="min-w-0 flex-1 rounded pt-0.5 text-left">
          <span className={`block break-words text-[15px] ${done ? 'text-zinc-500 line-through' : 'text-zinc-100'}`}>{t.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-zinc-500 empty:hidden">
            {done ? <span>Done {fmtDate(String(t.doneAt).slice(0, 10))}</span> : t.due && <span className={`flex items-center gap-1 ${due.tone}`}><CalendarDays size={12} aria-hidden="true" />{due.text}</span>}
            {t.repeat && <span className="flex items-center gap-1"><Repeat size={12} aria-hidden="true" />{repeatLabel(t.repeat)}</span>}
            {t.steps.length > 0 && <span className="flex items-center gap-1"><ListChecks size={12} aria-hidden="true" />{stepsDone} of {t.steps.length}</span>}
            {t.note && !open && <span className="flex min-w-0 items-center gap-1"><StickyNote size={12} aria-hidden="true" className="shrink-0" /><span className="max-w-64 truncate">{t.note}</span></span>}
          </span>
        </button>
        <button type="button" aria-pressed={t.important} aria-label={`Important: ${t.title}`} onClick={() => save({ important: !t.important })} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${t.important ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-300'}`}><Star size={17} aria-hidden="true" fill={t.important ? 'currentColor' : 'none'} /></button>
      </div>
      {t.steps.length > 0 && (!done || open) && (
        <ul aria-label={`Subtasks of ${t.title}`} className="mb-2 ml-9">
          {t.steps.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5">
              <Tick small done={s.done} label={s.text} onClick={() => save({ steps: t.steps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })} />
              <span className={`min-w-0 flex-1 break-words text-sm ${s.done ? 'text-zinc-500 line-through' : 'text-zinc-300'}`}>{s.text}</span>
              {open && <button type="button" aria-label={`Remove subtask: ${s.text}`} onClick={() => save({ steps: t.steps.filter((x) => x.id !== s.id) })} className="flex h-7 w-7 items-center justify-center text-zinc-500 hover:text-rose-400"><X size={14} aria-hidden="true" /></button>}
            </li>
          ))}
        </ul>
      )}
      {open && <Editor t={t} save={save} onDelete={onDelete} />}
    </li>
  )
}

export default function TodoList({ suggestions = [], sees }) {
  const { me, todos, add, update, remove } = useStore()
  const [open, setOpen] = useState('')
  const [showDone, setShowDone] = useState(false)
  const t0 = today()
  const groups = useMemo(() => {
    const mine = todos.filter((t) => t.memberId === me), left = mine.filter((t) => !t.doneAt).sort(byUrgency)
    return {
      now: left.filter((t) => t.due && t.due <= t0), next: left.filter((t) => t.due > t0), any: left.filter((t) => !t.due),
      done: mine.filter((t) => t.doneAt).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt))),
    }
  }, [todos, me, t0])
  const late = groups.now.filter((t) => t.due < t0)

  // Without a date in the words, a new to-do is for today.
  const addAll = async (rows) => {
    for (const r of rows) if (r.title) await add('todos', { memberId: me, title: r.title.slice(0, 300), note: '', due: r.due ?? t0, important: !!r.important, repeat: r.repeat || '', steps: [], doneAt: '' })
  }
  const tick = async (t) => {
    if (t.doneAt) {
      // Undo: take back the next turn that finishing it created.
      const next = todos.find((x) => x.memberId === me && !x.doneAt && x.repeat && x.title === t.title && x.id !== t.id && Date.parse(x.createdAt) >= Date.parse(t.doneAt) - 5000)
      if (next) await remove('todos', next.id)
      update('todos', t.id, { doneAt: '', ...(next && { repeat: next.repeat }) })
      return
    }
    update('todos', t.id, { doneAt: new Date().toISOString(), steps: t.steps.map((s) => ({ ...s, done: true })), repeat: '' })
    if (t.repeat) add('todos', { memberId: me, title: t.title, note: t.note, due: nextDue(t.due, t.repeat, t0), important: t.important, repeat: t.repeat, steps: t.steps.map((s) => ({ ...s, done: false })), doneAt: '' })
    if (groups.now.length === 1 && groups.now[0].id === t.id) celebrate()
  }
  const row = (t) => <Todo key={t.id} t={t} open={open === t.id} setOpen={setOpen} tick={tick} save={(p) => update('todos', t.id, p)} onDelete={() => { remove('todos', t.id); setOpen('') }} />
  const have = new Set([...groups.now, ...groups.next, ...groups.any].map((t) => t.title))
  const ideas = suggestions.filter((s) => !have.has(s.label) && !groups.done.some((t) => t.title === s.label)).slice(0, 4)
  const part = (title, rows, extra) => rows.length > 0 && (
    <section className="mt-5 first:mt-0">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 border-b border-zinc-700/70 pb-1"><h3 className="font-display text-base font-bold tracking-tight text-zinc-100">{title} <span className="font-sans text-sm font-normal text-zinc-500">{rows.length}</span></h3>{extra}</div>
      <ul className="divide-y divide-zinc-700/50">{rows.map(row)}</ul>
    </section>
  )

  return (
    <section aria-labelledby="todos" className="anim-item panel p-5">
      <h2 id="todos" className="font-display text-xl font-bold tracking-tight text-zinc-100">My to-dos</h2>
      <p className="mb-4 text-sm text-zinc-500">{sees}</p>
      <AddTodo onAdd={addAll} />
      {ideas.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 flex items-center gap-1 text-xs text-zinc-500"><Sparkles size={12} aria-hidden="true" /> From your work:</span>
          {ideas.map((s) => <button key={s.id} onClick={() => addAll([{ title: s.label }])} className="rounded-full border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-brand-500 hover:text-brand-400"><span className="sr-only">Add </span>{s.label}</button>)}
        </div>
      )}
      {!groups.now.length && !groups.next.length && !groups.any.length && <EmptyState text={groups.done.length ? 'All done. Add the next one above.' : 'No to-dos yet. Add the first one above.'} />}
      {part('Today', groups.now, late.length > 0 && <button className="btn-ghost text-sm" onClick={() => late.forEach((t) => update('todos', t.id, { due: t0 }))}>Move {late.length} late to today</button>)}
      {part('Coming up', groups.next)}
      {part('Any time', groups.any)}
      {groups.done.length > 0 && (
        <section className="mt-5">
          <h3><button type="button" aria-expanded={showDone} onClick={() => setShowDone((s) => !s)} className="flex min-h-8 items-center gap-1.5 text-sm font-medium text-zinc-400">{showDone ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />} Done, {groups.done.length}</button></h3>
          {showDone && <ul className="divide-y divide-zinc-700/50">{groups.done.slice(0, 30).map(row)}</ul>}
        </section>
      )}
    </section>
  )
}
