// Claude working in WorkHub, like it does in Figma: the person writes in their own Claude app, and this page does what Claude asks for.
// The tools are in data/assistant.js, the link is data/claudeLink.js and the add-on for the Claude app is in claude/.
import { useEffect, useRef, useState } from 'react'
import { Check, Download, Eye, Loader2, Plug, X } from 'lucide-react'
import { useStore } from '../data/store'
import { isChange, plan, read } from '../data/assistant'
import { getAuto, link, setAuto, setLinked, wasLinked } from '../data/claudeLink'

const LOOKED = { overview: 'Looked at today’s numbers', find_leads: 'Looked at the leads', lead_costs: 'Looked at the cost per lead', planned_posts: 'Looked at the planned posts' }
const PATIENCE = 45_000 // Claude hears back within this time, also when nobody pressed Save yet
let n = 0

/** Lives in the Ask popup's parent, so Claude can work while the popup is closed. onNeed: a change waits for the person. */
// eslint-disable-next-line react-refresh/only-export-components
export function useClaude({ enabled, onNeed }) {
  const store = useStore(), now = useRef({ store, onNeed })
  useEffect(() => { now.current = { store, onNeed } })
  const [wanted, setWanted] = useState(wasLinked), [state, setState] = useState('looking'), [items, setItems] = useState([]), [auto, setAutoState] = useState(getAuto)
  const autoNow = useRef(auto), waiting = useRef(new Map())
  const push = (item) => { const id = `c${++n}`; setItems((l) => [...l.slice(-49), { ...item, id }]); return id }
  const mark = (id, s) => setItems((l) => l.map((x) => (x.id === id ? { ...x, state: s } : x)))

  const save = async (id, change) => {
    mark(id, 'saving')
    // Planned again with the data of this moment: the lead may have changed while the change was waiting.
    const fresh = plan(now.current.store, change.name, change.input)
    let ok = false
    try { ok = !fresh.error && !!await fresh.save() } catch { /* shown as not saved */ }
    mark(id, ok ? 'saved' : 'failed')
    return ok ? { result: 'Saved in WorkHub.', saved: change.title } : { error: fresh.error || 'WorkHub could not save this. Nothing changed.' }
  }
  const decide = async (item, yes) => {
    const tell = waiting.current.get(item.id); waiting.current.delete(item.id)
    if (yes) { const out = await save(item.id, item.change); tell?.(out) } else { mark(item.id, 'no'); tell?.({ result: 'The person did not want this change. Nothing was saved.' }) }
  }
  const run = async (name, input) => {
    const s = now.current.store
    if (!isChange(name)) { const out = read(s, name, input); if (!out.error) push({ kind: 'look', text: LOOKED[name] ?? 'Looked something up' }); return out }
    if (s.previewing) return { error: 'The person is previewing WorkHub as someone else, so nothing can be saved.' }
    const p = plan(s, name, input)
    if (p.error) return p
    const change = { title: p.title, lines: p.lines, name, input }, id = push({ kind: 'change', change, state: autoNow.current ? 'saving' : 'open' })
    if (autoNow.current) return save(id, change)
    now.current.onNeed()
    return new Promise((ok) => {
      const t = setTimeout(() => ok({ result: 'Not saved yet. The change is waiting in WorkHub until the person presses Save. Don’t send it again.' }), PATIENCE)
      waiting.current.set(id, (out) => { clearTimeout(t); ok(out) })
    })
  }
  const runNow = useRef(run)
  useEffect(() => { runNow.current = run })

  const on = wanted && enabled
  useEffect(() => {
    if (!on) return
    const c = new AbortController()
    link({ signal: c.signal, run: (...a) => runNow.current(...a), onState: (s) => { if (c.signal.aborted) return; if (s === 'taken') { setLinked(false); setWanted(false) } setState(s) } })
    return () => c.abort()
  }, [on])

  return {
    items, state: on ? state : state === 'taken' ? 'taken' : 'off', auto, decide, clear: () => setItems((l) => l.filter((x) => x.state === 'open' || x.state === 'saving')),
    connect: () => { setState('looking'); setLinked(true); setWanted(true) }, disconnect: () => { setState('off'); setLinked(false); setWanted(false) },
    setAuto: (v) => { autoNow.current = v; setAuto(v); setAutoState(v) },
  }
}

const STATE = { saving: 'Saving…', saved: 'Saved', failed: 'Not saved', no: 'You didn’t save this' }
function Change({ item, onDecide }) {
  const { change, state } = item
  return (
    <div role="group" aria-label={change.title} className="rounded-lg border border-zinc-700 bg-zinc-900 p-3">
      <p className="font-semibold text-zinc-100">{change.title}</p>
      <ul className="mt-1 space-y-0.5 text-zinc-300">{change.lines.map((l, i) => <li key={i} className="whitespace-pre-line break-words">{l}</li>)}</ul>
      {state === 'open' ? (
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => onDecide(item, true)} className="btn-primary h-9 px-3.5 text-sm"><Check size={15} /> Save</button>
          <button type="button" onClick={() => onDecide(item, false)} className="btn h-9 border border-zinc-700 px-3.5 text-sm text-zinc-200 hover:bg-white/5"><X size={15} /> Don’t save</button>
        </div>
      ) : <p role="status" className="mt-2 text-xs text-zinc-400">{STATE[state]}</p>}
    </div>
  )
}

const Steps = () => (
  <ol className="list-decimal space-y-2 pl-5">
    <li><a href="/workhub.mcpb" download="workhub.mcpb" className="inline-flex items-center gap-1 font-medium text-brand-400 underline underline-offset-4">Download the WorkHub add-on <Download size={13} /></a></li>
    <li>Double-click it and press <strong className="font-semibold text-zinc-100">Install</strong> in the Claude app. You do this once per computer.</li>
    <li>Come back here and press <strong className="font-semibold text-zinc-100">Connect</strong>. If your browser asks to reach apps on this device, allow it.</li>
  </ol>
)

export default function ClaudeChat({ claude }) {
  const { previewing } = useStore()
  const { items, state } = claude, end = useRef(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [items])
  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm leading-relaxed text-zinc-200" tabIndex={0} role="region" aria-label="Claude">
        <div role="status">
          {state === 'on' ? <p className="flex items-center gap-2 font-semibold text-zinc-100"><Check size={16} className="text-emerald-400" /> Connected to Claude</p>
            : state === 'looking' ? <p className="flex items-center gap-2 font-semibold text-zinc-100"><Loader2 size={16} className="animate-spin" /> Looking for the Claude app…</p>
              : state === 'taken' ? <p>Claude now works in another WorkHub tab. Press Connect to use this one.</p>
                : <p>Write in your own Claude app, and Claude works here in WorkHub: leads, ad spend, campaigns and posts. It is part of your Claude plan, so there is nothing extra to pay.</p>}
        </div>
        {state === 'on' && !items.length && <p>Go to the Claude app and ask, for example: “In WorkHub, how much did a lead cost me this month?” or “Plan 3 posts for next week in WorkHub.”</p>}
        {state === 'looking' && <p>Open the Claude app on this computer. If you haven’t added WorkHub to it yet:</p>}
        {state !== 'on' && <Steps />}
        <div role="log" aria-label="What Claude did" className="space-y-3">
          {items.map((m) => (m.kind === 'change' ? <Change key={m.id} item={m} onDecide={claude.decide} /> : <p key={m.id} className="flex items-center gap-2 text-zinc-400"><Eye size={14} /> {m.text}</p>))}
        </div>
        <div ref={end} />
      </div>
      <div className="space-y-3 border-t border-zinc-700/70 p-3 text-sm text-zinc-200">
        <label className="flex items-start gap-2"><input type="checkbox" checked={claude.auto} onChange={(e) => claude.setAuto(e.target.checked)} className="mt-1" /> Let Claude save without asking me here</label>
        {state === 'off' || state === 'taken' ? <button type="button" onClick={claude.connect} className="btn-primary h-10 w-full justify-center"><Plug size={16} /> Connect</button>
          : <button type="button" onClick={claude.disconnect} className="btn h-10 w-full justify-center border border-zinc-700 text-zinc-200 hover:bg-white/5">Disconnect</button>}
        <p className="text-xs text-zinc-500">Claude gets names, notes and numbers from Sales and Marketing. WorkHub leaves out phone numbers and emails.{previewing ? ' You are previewing someone else, so nothing can be saved.' : ''}</p>
      </div>
    </>
  )
}
