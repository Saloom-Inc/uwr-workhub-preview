// The helper on every page: people ask how to do something and get the steps, with links.
// With an Anthropic key on the server the answers come from Claude (supabase/functions/wh-help). Without one, or if it fails, from the list in guideList.js.
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { RotateCcw, SendHorizontal, X } from 'lucide-react'
import Robot from './Robot'
import { useStore } from '../data/store'
import { AREAS, areaOf } from '../data/areas'
import { canFollow, findGuides } from '../data/guide'
import { GUIDES } from '../data/guideList'
import { helpCall } from '../data/google'
import { NAV_ITEMS, canSee } from '../data/nav'
import { mayRequest } from '../data/requests'

/** The few marks an answer may have: **bold**, [links](/to/a/page) and numbered or dashed lists. Anything else stays plain text. */
function Marks({ text, onGo }) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/).map((t, i) => {
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t)
    if (link) return NAV_ITEMS.some((n) => n.to === link[2].split('?')[0]) ? <Link key={i} to={link[2]} onClick={onGo} className="font-medium text-brand-400 underline underline-offset-4">{link[1]}</Link> : <Fragment key={i}>{link[1]}</Fragment>
    return /^\*\*.+\*\*$/.test(t) ? <strong key={i} className="font-semibold text-zinc-100">{t.slice(2, -2)}</strong> : <Fragment key={i}>{t}</Fragment>
  })
}
function Answer({ text, onGo }) {
  const parts = []
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const item = /^(\d+[.)]|[-*•])\s+(.*)/.exec(line), kind = !item ? 'p' : /^\d/.test(item[1]) ? 'ol' : 'ul'
    if (item && parts.at(-1)?.kind === kind) parts.at(-1).rows.push(item[2]); else parts.push({ kind, rows: [item ? item[2] : line] })
  }
  return parts.map(({ kind: K, rows }, i) => (K === 'p' ? <p key={i}><Marks text={rows[0]} onGo={onGo} /></p>
    : <K key={i} className={`space-y-1 pl-5 ${K === 'ol' ? 'list-decimal' : 'list-disc'}`}>{rows.map((r, n) => <li key={n}><Marks text={r} onGo={onGo} /></li>)}</K>))
}

/** The answer without AI: the steps that fit the words. */
const fromList = (question, m) => {
  const hits = findGuides(question), head = mayRequest(m)
  if (!hits.length) return `I couldn’t find that. Try other words, for example “book a class” or “student report”.\n${m?.isOwner ? 'If WorkHub can’t do it yet, ask Claude to build it.' : head ? 'If WorkHub can’t do it yet, ask for it on [Requests](/requests).' : 'If WorkHub can’t do it yet, tell your head.'}`
  const [g, ...rest] = hits
  const page = NAV_ITEMS.find((n) => n.to === g.to.split('?')[0])
  return [`**${g.title}**`, ...g.steps.map((s, i) => `${i + 1}. ${s}`),
    canFollow(g, m) ? `[Open ${page.label}](${g.to})` : `You don’t have access to ${g.area ? areaOf(g.area).label : page.label} for this. ${head ? 'Ask for it on [Requests](/requests).' : 'Ask your head or Mukhtar.'}`,
    rest.length ? `You can also ask about: ${rest.map((r) => r.title.toLowerCase()).join(', ')}.` : ''].filter(Boolean).join('\n')
}

const STARTERS = ['Book a class', 'Fill in a class report with feedback', 'Free trials', 'Add an enquiry', 'Plan posts', 'Find teaching files', 'Start a project', 'Give a task to someone', 'Own to-do list with subtasks', 'End-of-day report', 'Meeting minutes and actions']

export default function AskWorkHub() {
  const { myself, live, level, previewing } = useStore()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [chat, setChat] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [ai, setAi] = useState(null)
  const opener = useRef(null), input = useRef(null), end = useRef(null), turn = useRef(0)

  useEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => { if (open && live && ai === null) helpCall('status').then((d) => setAi(!!d?.ai)).catch(() => setAi(false)) }, [open, live, ai])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [chat, busy])

  const close = () => { setOpen(false); opener.current?.focus() }
  const ask = async (question) => {
    const q = question.trim()
    if (!q || busy) return
    const mine = ++turn.current, next = [...chat, { role: 'user', content: q }]
    setChat(next); setText(''); setBusy(true)
    let answer = ''
    if (live && ai !== false) {
      try {
        answer = (await helpCall('ask', { messages: next.map(({ role, content }) => ({ role, content })), page: `/${pathname.split('/')[1]}`, head: mayRequest(myself), levels: Object.fromEntries(AREAS.map((a) => [a.key, level(a.key)])) })).answer
      } catch (e) { if (/lot of questions/.test(e.message)) answer = e.message }
    }
    if (mine !== turn.current) return // cleared meanwhile
    setChat([...next, { role: 'assistant', content: answer || fromList(q, myself) }]); setBusy(false)
    input.current?.focus()
  }
  const clear = () => { turn.current++; setChat([]); setBusy(false); input.current?.focus() }
  // On a phone the panel covers the page, so a link closes it. On a wider screen it stays, so the steps can be followed.
  const onGo = () => { if (window.innerWidth < 640) setOpen(false) }
  const starters = STARTERS.map((t) => GUIDES.find((g) => g.title === t)).filter((g) => g && canFollow(g, myself) && canSee(NAV_ITEMS.find((n) => n.to === g.to.split('?')[0]), myself)).slice(0, 5)

  return (
    <div className="print:hidden">
      <button ref={opener} type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={`fixed bottom-5 right-5 z-30 flex h-14 items-center gap-2 rounded-full bg-board py-1.5 pl-2 pr-5 font-display text-base font-bold text-board-type shadow-xl transition-transform hover:-translate-y-0.5 ${open ? 'max-sm:hidden' : ''}`}>
        <Robot size={40} /> Ask
      </button>
      {open && (
        <section role="dialog" aria-label="Ask WorkHub" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}
          className="anim-pop panel fixed inset-x-3 bottom-3 z-40 flex h-[min(36rem,calc(100dvh-5.5rem))] flex-col overflow-hidden shadow-xl sm:inset-x-auto sm:bottom-24 sm:right-5 sm:w-[25rem]">
          <header className="flex items-center gap-2 bg-board px-4 py-3 text-board-type">
            <Robot size={32} />
            <h2 className="flex-1 font-display text-lg font-bold tracking-tight text-inherit">Ask WorkHub</h2>
            {chat.length > 0 && <button type="button" onClick={clear} aria-label="Start again" className="rounded-md p-2 hover:bg-white/10"><RotateCcw size={16} /></button>}
            <button type="button" onClick={close} aria-label="Close Ask WorkHub" className="rounded-md p-2 hover:bg-white/10"><X size={18} /></button>
          </header>
          <div className="flex-1 overflow-y-auto p-4 text-sm leading-relaxed text-zinc-200" tabIndex={0} role="region" aria-label="Questions and answers">
            <p>What do you want to do? Write it in your own words and I’ll show you the steps.</p>
            {!chat.length && starters.length > 0 && <ul className="mt-3 flex flex-col items-start gap-2">{starters.map((g) => <li key={g.title}><button type="button" onClick={() => ask(g.title)} className="min-h-8 rounded-full bg-zinc-800 px-3.5 py-1.5 text-left text-sm text-zinc-100 transition-colors hover:bg-zinc-700">{g.title}</button></li>)}</ul>}
            <div role="log" aria-label="Chat" className="mt-4 space-y-4">
              {chat.map((m, i) => (m.role === 'user' ? <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-line break-words rounded-lg bg-sun px-3.5 py-2 text-on-sun"><span className="sr-only">You: </span>{m.content}</p>
                : <div key={i} className="space-y-2 break-words"><span className="sr-only">WorkHub: </span><Answer text={m.content} onGo={onGo} /></div>))}
              {busy && <p className="text-zinc-500">Looking it up…</p>}
            </div>
            <span ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); ask(text) }} className="border-t border-zinc-700/70 p-3">
            <div className="flex items-end gap-2">
              <textarea ref={input} rows={1} maxLength={1000} aria-label="Your question" placeholder="How do I…" className="input field-sizing-content max-h-28 min-h-10 flex-1 resize-none" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(text) } }} />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send question" className="btn-primary h-10 w-10 shrink-0 justify-center p-0"><SendHorizontal size={17} /></button>
            </div>
            <p className="mt-2 text-xs text-zinc-500">{ai ? 'Answers come from AI and can be wrong. Don’t write parents’ or students’ details here.' : 'It finds the steps by your words. It can’t see your classes or students.'}{previewing ? ' You are previewing someone else.' : ''}</p>
          </form>
        </section>
      )}
    </div>
  )
}
