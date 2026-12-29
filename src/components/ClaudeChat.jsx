// Claude inside the Ask popup, for people who work in Sales and Marketing. What it can see and do is in data/assistant.js.
// Free: WorkHub writes a brief to paste into the person's own Claude, and reads the answer that is pasted back.
// Direct: the person's own API key, kept in their browser only. Anthropic doesn't let other apps use a Claude subscription, so that one is paid per use.
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, KeyRound, Loader2, SendHorizontal, Square, X } from 'lucide-react'
import { useStore } from '../data/store'
import { MODELS, brief, checkKey, converse, forgetKey, getKey, getModel, parseReply, plan, saveKey, saveModel } from '../data/assistant'

const IDEAS = ['How are my ads doing this month?', 'Which leads need a follow-up today?', 'Plan 3 posts for next week', 'Save this week’s ad spend']
let n = 0
const nid = () => `c${++n}`

/** Lives in the Ask popup's parent, so the chat is still there after the popup was closed. */
// eslint-disable-next-line react-refresh/only-export-components
export function useClaude() {
  const store = useStore(), now = useRef(store)
  useEffect(() => { now.current = store })
  const [key, setKey] = useState(getKey), [model, setModelState] = useState(getModel)
  const [items, setItems] = useState([]), [busy, setBusy] = useState(false)
  const history = useRef([]), stopper = useRef(null), waiting = useRef(new Map())
  const push = (item) => { const id = nid(); setItems((l) => [...l, { ...item, id }]); return id }
  const mark = (id, state) => setItems((l) => l.map((x) => (x.id === id ? { ...x, state } : x)))

  const decide = async (item, yes) => {
    if (!yes) mark(item.id, 'no')
    let done = 'no'
    if (yes) {
      mark(item.id, 'saving')
      // Planned again with the data of this moment, because the lead may have changed since.
      const fresh = plan(now.current, item.change.name, item.change.input)
      try { done = !fresh.error && await fresh.save() ? 'saved' : 'failed' } catch { done = 'failed' }
      mark(item.id, done)
    }
    waiting.current.get(item.id)?.(done); waiting.current.delete(item.id)
  }
  const stop = () => stopper.current?.abort()
  const ask = async (question) => {
    const control = new AbortController(); stopper.current = control
    push({ kind: 'you', text: question }); setBusy(true)
    const approve = (change, signal) => new Promise((ok, fail) => {
      const id = push({ kind: 'change', change, state: 'open' })
      waiting.current.set(id, ok)
      signal.addEventListener('abort', () => { if (waiting.current.delete(id)) { mark(id, 'no'); fail(new DOMException('Stopped', 'AbortError')) } }, { once: true })
    })
    try {
      history.current = await converse({ key, model, history: history.current, question, store: () => now.current, approve, onText: (text) => push({ kind: 'claude', text }), signal: control.signal })
    } catch (e) { if (e.name !== 'AbortError') push({ kind: 'error', text: e.message }); else if (stopper.current === control) push({ kind: 'note', text: 'Stopped.' }) }
    if (stopper.current === control) { stopper.current = null; setBusy(false) }
  }
  const paste = (text) => {
    const r = parseReply(text)
    if (r.text) push({ kind: 'claude', text: r.text })
    if (r.error) push({ kind: 'error', text: r.error })
    for (const c of r.changes) { const p = plan(now.current, c.name, c.input); push(p.error ? { kind: 'error', text: p.error } : { kind: 'change', change: { ...p, ...c }, state: 'open' }) }
  }
  const clear = () => { const c = stopper.current; stopper.current = null; c?.abort(); waiting.current.clear(); history.current = []; setBusy(false); setItems([]) }
  return {
    items, busy, key, model, ask, stop, decide, paste, clear, push,
    connect: (k, stay) => { saveKey(k, stay); setKey(k) }, disconnect: () => { clear(); forgetKey(); setKey('') }, setModel: (m) => { saveModel(m); setModelState(m) },
    briefFor: (q) => brief(now.current, q),
  }
}

const STATE = { saving: 'Saving…', saved: 'Saved in WorkHub', failed: 'Not saved. Something changed or you may not edit this.', no: 'Not saved' }
function Change({ item, onDecide }) {
  const { change, state } = item
  return (
    <div role="group" aria-label={change.title} className="rounded-lg border border-zinc-700 bg-zinc-900 p-3">
      <p className="font-semibold text-zinc-100">{change.title}</p>
      <ul className="mt-1 space-y-0.5 text-zinc-300">{change.lines.map((l, i) => <li key={i} className="whitespace-pre-line break-words">{l}</li>)}</ul>
      {state === 'open' ? (
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => onDecide(item, true)} className="btn-primary h-9 px-3.5 text-sm"><Check size={15} /> Save</button>
          <button type="button" onClick={() => onDecide(item, false)} className="btn h-9 border border-zinc-700 px-3.5 text-sm text-zinc-200 hover:bg-white/5">Don’t save</button>
        </div>
      ) : <p role="status" className="mt-2 text-xs text-zinc-400">{STATE[state]}</p>}
    </div>
  )
}

function Connect({ onConnect, onClose }) {
  const [key, setKey] = useState(''), [stay, setStay] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const go = async (e) => {
    e.preventDefault(); e.stopPropagation()
    const k = key.trim()
    if (!/^sk-ant-\S{20,}$/.test(k)) return setErr('An API key starts with sk-ant-. Copy the whole key.')
    setBusy(true); setErr('')
    try { await checkKey(k); onConnect(k, stay) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <form onSubmit={go} className="space-y-3 rounded-lg border border-zinc-700 bg-zinc-900 p-3">
      <div className="flex items-start gap-2"><h3 className="flex-1 font-semibold text-zinc-100">Connect directly</h3><button type="button" onClick={onClose} aria-label="Close connect" className="rounded-md p-1 text-zinc-300 hover:bg-white/5"><X size={16} /></button></div>
      <p className="text-zinc-300">Claude then answers right here. This is <strong className="font-semibold text-zinc-100">paid per question</strong> with an API key. A Claude subscription can’t be used inside other apps.</p>
      <p><a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-400 underline underline-offset-4">Make an API key <ExternalLink size={13} /></a></p>
      <label className="block"><span className="mb-1 block text-xs text-zinc-300">API key</span><input type="password" autoComplete="off" spellCheck={false} className="input w-full" value={key} onChange={(e) => setKey(e.target.value)} aria-invalid={!!err} aria-describedby={err ? 'claude-key-error' : undefined} /></label>
      <label className="flex items-start gap-2 text-zinc-300"><input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} className="mt-1" /> Stay connected on this computer. Leave this off on a shared one.</label>
      {err && <p id="claude-key-error" role="alert" className="text-rose-400">{err}</p>}
      <button type="submit" disabled={busy || !key.trim()} className="btn-primary h-9 px-3.5 text-sm">{busy ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />} Connect</button>
      <p className="text-xs text-zinc-400">The key stays in this browser and only goes to Anthropic. Set a monthly limit for it in the Claude Console.</p>
    </form>
  )
}

export default function ClaudeChat({ claude, Answer, onGo }) {
  const { previewing } = useStore()
  const { items, busy, key, model } = claude
  const [text, setText] = useState(''), [connecting, setConnecting] = useState(false), [copied, setCopied] = useState(false), [reply, setReply] = useState(''), [hand, setHand] = useState('')
  const input = useRef(null), end = useRef(null)
  useEffect(() => { input.current?.focus() }, [key])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [items, busy])

  const send = async () => {
    const q = text.trim()
    if (!q || busy) return
    if (key) { setText(''); claude.ask(q); return }
    const b = claude.briefFor(q)
    try { await navigator.clipboard.writeText(b); setCopied(true); setHand('') } catch { setHand(b); setCopied(true) }
    claude.push({ kind: 'you', text: q }); setText('')
  }
  const read = () => { claude.paste(reply); setReply(''); setCopied(false); setHand('') }

  return (
    <>
      <div className="flex-1 overflow-y-auto p-4 text-sm leading-relaxed text-zinc-200" tabIndex={0} role="region" aria-label="Chat with Claude">
        {key ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>Connected.</span>
            <label className="flex items-center gap-1.5"><span className="sr-only">Claude model</span><select className="select h-8 text-xs" value={model} disabled={busy} onChange={(e) => claude.setModel(e.target.value)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
            <button type="button" onClick={claude.disconnect} className="rounded-md px-2 py-1 text-zinc-200 underline underline-offset-4 hover:bg-white/5">Disconnect</button>
          </div>
        ) : connecting ? <Connect onClose={() => setConnecting(false)} onConnect={(k, stay) => { claude.connect(k, stay); setConnecting(false); setCopied(false) }} />
          : !items.length && (
            <div className="space-y-2">
              <p>Ask about leads, ad costs, campaigns and posts, or tell Claude what to add. You check every change before it is saved.</p>
              <p><strong className="font-semibold text-zinc-100">Free with your own Claude:</strong> write your question, paste it into Claude, and paste the answer back here.</p>
              <button type="button" onClick={() => setConnecting(true)} className="btn h-9 border border-zinc-700 px-3.5 text-sm text-zinc-200 hover:bg-white/5"><KeyRound size={15} /> Connect directly (paid)</button>
            </div>
          )}
        {!items.length && !connecting && <ul className="mt-4 flex flex-col items-start gap-2">{IDEAS.map((t) => <li key={t}><button type="button" onClick={() => { setText(t); input.current?.focus() }} className="min-h-8 rounded-full bg-zinc-800 px-3.5 py-1.5 text-left text-sm text-zinc-100 transition-colors hover:bg-zinc-700">{t}</button></li>)}</ul>}
        <div role="log" aria-label="Messages" className="mt-4 space-y-3">
          {items.map((m) => (m.kind === 'you' ? <p key={m.id} className="ml-auto w-fit max-w-[85%] whitespace-pre-line break-words rounded-lg bg-sun px-3.5 py-2 text-on-sun"><span className="sr-only">You: </span>{m.text}</p>
            : m.kind === 'change' ? <Change key={m.id} item={m} onDecide={claude.decide} />
              : m.kind === 'claude' ? <div key={m.id} className="space-y-2 break-words"><span className="sr-only">Claude: </span><Answer text={m.text} onGo={onGo} /></div>
                : <p key={m.id} className={m.kind === 'error' ? 'text-rose-400' : 'text-zinc-400'}>{m.text}</p>))}
          {busy && !items.some((m) => m.state === 'open') && <p className="flex items-center gap-2 text-zinc-400"><Loader2 size={14} className="animate-spin" /> Claude is working…</p>}
        </div>
        {!key && copied && (
          <div className="mt-3 space-y-2 rounded-lg border border-zinc-700 bg-zinc-900 p-3">
            {hand ? <label className="block"><span className="mb-1 block">Copy all of this:</span><textarea readOnly rows={3} className="input w-full resize-none text-xs" value={hand} onFocus={(e) => e.target.select()} /></label> : <p className="flex items-center gap-1.5 font-medium text-zinc-100"><Copy size={14} /> Your question is copied, with the numbers it needs.</p>}
            <p>1. <a href="https://claude.ai/new" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-400 underline underline-offset-4">Open Claude <ExternalLink size={13} /></a>, paste, and send.</p>
            <label className="block"><span className="mb-1 block">2. Copy Claude’s whole answer and paste it here:</span><textarea rows={3} className="input w-full resize-none" value={reply} onChange={(e) => setReply(e.target.value)} /></label>
            <button type="button" onClick={read} disabled={!reply.trim()} className="btn-primary h-9 px-3.5 text-sm">Read the answer</button>
          </div>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send() }} className="border-t border-zinc-700/70 p-3">
        <div className="flex items-end gap-2">
          <textarea ref={input} rows={1} maxLength={8000} aria-label="Message to Claude" placeholder="Ask Claude…" className="input field-sizing-content max-h-28 min-h-10 flex-1 resize-none" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
          {busy ? <button type="button" onClick={claude.stop} aria-label="Stop Claude" className="btn-primary h-10 w-10 shrink-0 justify-center p-0"><Square size={15} /></button>
            : <button type="submit" disabled={!text.trim()} aria-label={key ? 'Send to Claude' : 'Copy for Claude'} className={`btn-primary h-10 shrink-0 justify-center ${key ? 'w-10 p-0' : 'px-3 text-sm'}`}>{key ? <SendHorizontal size={17} /> : <><Copy size={15} /> Copy</>}</button>}
        </div>
        <p className="mt-2 text-xs text-zinc-500">Claude gets names, notes and numbers from Sales and Marketing. WorkHub leaves out phone numbers and emails.{previewing ? ' You are previewing someone else, so nothing can be saved.' : ''}</p>
      </form>
    </>
  )
}
