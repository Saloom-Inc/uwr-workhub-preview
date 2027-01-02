// WhatsApp broadcasts: one approved message to many parents or leads who agreed to it, sent through UWR's own connection with Meta.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Check, Copy, Loader2, MessageCircle, Pause, Play, Plus, RefreshCw, Send, Settings2, Square, UserCheck, Wallet, Users } from 'lucide-react'
import { useStore } from '../data/store'
import { LEAD_CHANNELS } from '../data/constants'
import { fmtDate, today } from '../data/dates'
import { PRICE, STARTERS, blanksOf, filled, formQuestions, sampleText } from '../data/broadcasts'
import { FILLS } from '../../supabase/functions/wh-whatsapp/rules.js'
import { Stat, useOptions } from './growth'
import { Badge, EmptyState, Modal, Pills } from './ui'

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const people = (n) => many(n, 'person', 'people')
const WHO = [['leads', 'Leads'], ['parents', 'Parents of students'], ['both', 'Both']]
const ALL = { who: 'leads', channels: [], program: '', from: '', to: '', lost: false, question: '' }
const approval = (t) => (t.why ? 'Can’t be used' : { APPROVED: 'Approved', PENDING: 'Waiting for Meta', PAUSED: 'Paused', DELETED: 'Can’t be used', DISABLED: 'Can’t be used' }[t.status] ?? 'Not approved')
const usable = (t) => t.status === 'APPROVED' && !t.why
const quiet = 'btn-ghost border border-zinc-700'

/** The message the way a parent sees it. */
function Bubble({ template: t, text }) {
  return (
    <div className="max-w-sm rounded-lg bg-zinc-800 p-3 text-sm text-zinc-100">
      {t.header && <p className="mb-1 font-semibold">{t.header}</p>}
      <p className="whitespace-pre-wrap break-words">{text}</p>
      {t.footer && <p className="mt-1.5 text-xs text-zinc-400">{t.footer}</p>}
      {t.buttons.length > 0 && <ul aria-label="Buttons" className="mt-2 divide-y divide-zinc-700 border-t border-zinc-700 text-center font-medium">{t.buttons.map((b) => <li key={b} className="py-1.5">{b}</li>)}</ul>}
    </div>
  )
}

/** Who a message is for. */
function Audience({ value: a, onChange, questions }) {
  const { programOpts } = useOptions()
  const set = (k, v) => onChange({ ...a, [k]: v })
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="label">Who is it for?</legend>
      <Pills label="Who is it for" value={a.who} onChange={(v) => set('who', v)} options={WHO} />
      {a.who !== 'parents' && (
        <div role="group" aria-label="Where the leads came from" className="flex flex-wrap gap-x-5 gap-y-1">
          {LEAD_CHANNELS.map((c) => <label key={c} className="flex min-h-7 items-center gap-2 text-sm text-zinc-200"><input type="checkbox" className="h-4 w-4 accent-brand-500" checked={a.channels.includes(c)} onChange={(e) => set('channels', e.target.checked ? [...a.channels, c] : a.channels.filter((x) => x !== c))} /> {c}</label>)}
          <p className="w-full text-xs text-zinc-500">Nothing ticked means leads from everywhere.</p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <p><label className="label" htmlFor="wa-program">Program</label><select id="wa-program" className="input" value={a.program} onChange={(e) => set('program', e.target.value)}><option value="">Any program</option>{programOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></p>
        {a.who !== 'parents' && <>
          <p><label className="label" htmlFor="wa-from">Leads from</label><input id="wa-from" type="date" className="input" value={a.from} max={today()} onChange={(e) => set('from', e.target.value)} /></p>
          <p><label className="label" htmlFor="wa-to">Until</label><input id="wa-to" type="date" className="input" value={a.to} min={a.from} max={today()} onChange={(e) => set('to', e.target.value)} /></p>
        </>}
      </div>
      {a.who !== 'parents' && <label className="flex min-h-7 items-center gap-2 text-sm text-zinc-200"><input type="checkbox" className="h-4 w-4 accent-brand-500" checked={a.lost} onChange={(e) => set('lost', e.target.checked)} /> Include leads marked Lost</label>}
      {questions?.length > 0 && a.who === 'leads' && <p><label className="label" htmlFor="wa-question">Only leads who answered yes to</label><select id="wa-question" className="input" value={a.question} onChange={(e) => set('question', e.target.value)}><option value="">Any answer</option>{questions.map((q) => <option key={q}>{q}</option>)}</select></p>}
    </fieldset>
  )
}

/** Counts the people in an audience, a moment after the last change. */
function useCount(audience) {
  const { waAction } = useStore()
  const [got, setGot] = useState(null) // { key, r } or { key, err }
  const key = JSON.stringify(audience)
  useEffect(() => {
    let on = true
    const t = setTimeout(() => waAction('preview', { audience: JSON.parse(key) }).then((r) => on && setGot({ key, r }), (e) => on && setGot({ key, err: e.message })), 250)
    return () => { on = false; clearTimeout(t) }
  }, [key, waAction])
  return { count: got?.r, err: got?.err, busy: got?.key !== key }
}

const Count = ({ count: c, err, busy, children }) => (
  <div role="status" className="space-y-1 rounded-lg bg-zinc-800/60 p-3 text-sm text-zinc-300">
    {err ? <p className="text-rose-400">{err}</p> : !c ? <p className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Counting…</p> : <>
      {children}
      {(c.unasked > 0 || c.stopped > 0 || c.badNumber > 0) && <p className="text-xs text-zinc-400">{[c.unasked && `${people(c.unasked)} without an opt-in`, c.stopped && `${people(c.stopped)} asked to stop`, c.badNumber && `${people(c.badNumber)} without a usable number`].filter(Boolean).join(', ')}.</p>}
      {busy && <span className="sr-only">Counting again</span>}
    </>}
  </div>
)

function BroadcastDialog({ broadcast, on, onClose, onNote }) {
  const { waTemplates, add, update, remove, heads, waAction } = useStore()
  const list = waTemplates.filter((t) => t.status !== 'DELETED')
  const [form, setForm] = useState({ name: broadcast?.name ?? '', templateId: broadcast?.templateId ?? list.find(usable)?.id ?? '' })
  const [vars, setVars] = useState(broadcast?.vars ?? [])
  const [audience, setAudience] = useState({ ...ALL, ...broadcast?.audience })
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [sure, setSure] = useState(false), [id_, setId] = useState(broadcast?.id)
  const t = list.find((x) => x.id === form.templateId), blanks = blanksOf(t, vars)
  const { count, err: countErr, busy: counting } = useCount(audience)
  const ready = count?.ready ?? 0
  const fill = (i, patch) => { setSure(false); setVars(blanks.map((v, n) => (n === i ? { ...v, ...patch } : v))) }
  const save = async () => {
    const data = { name: form.name.trim(), templateId: form.templateId, vars: blanks, audience }
    if (!data.name) { setErr('Give it a name, so you can find it later.'); return null }
    const r = id_ ? await update('broadcasts', id_, data) : await add('broadcasts', { ...data, ...(!on.live && { status: 'Draft', counts: {}, note: '', startedAt: '' }) })
    if (!r) { setErr('It could not be saved. Try again.'); return null }
    if (!id_) setId(r.id)
    return id_ ?? r.id
  }
  const run = async (what) => {
    setBusy(what); setErr('')
    try {
      const id = await save()
      if (id && what === 'save') { onNote('Saved as a draft. Nothing has been sent.'); onClose(); return }
      if (id && what === 'test') { await waAction('test', { id }); onNote('A test is on its way to your own WhatsApp number.'); onClose(); return }
      if (id && what === 'send') { const n = await waAction('start', { id }); onNote(`Sending to ${people(n)}. Messages go out between 9:00 and 18:00.`); onClose(); return }
    } catch (e) { setErr(e.message); setSure(false) }
    setBusy('')
  }
  const why = !t ? 'Choose a message.' : !usable(t) ? 'Meta has not approved this message yet.' : !filled(t, blanks) ? 'Fill in every blank.' : !on.state?.on ? 'Sending is switched off.' : !ready ? 'Nobody in this group has agreed yet.' : ''
  return (
    <Modal open title={broadcast ? broadcast.name : 'New broadcast'} onClose={busy ? () => {} : onClose} width={720}>
      <form onSubmit={(e) => { e.preventDefault(); run('save') }} onChange={() => setSure(false)} className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <p><label className="label" htmlFor="wa-name">Name, only for your team</label><input id="wa-name" className="input" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Winter camp, last places" /></p>
          <p><label className="label" htmlFor="wa-template">Message</label><select id="wa-template" className="input" value={form.templateId} onChange={(e) => { setForm({ ...form, templateId: e.target.value }); setVars([]) }}><option value="">Choose a message</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}{usable(x) ? '' : ` (${approval(x).toLowerCase()})`}</option>)}</select></p>
        </div>
        {t && (
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="min-w-0 space-y-3"><legend className="label">Fill in the blanks</legend>
              {blanks.length === 0 && <p className="text-sm text-zinc-400">This message has none.</p>}
              {blanks.map((v, i) => (
                <div key={i} className="space-y-2">
                  <label className="label" htmlFor={`wa-fill-${i}`}>Blank {i + 1}</label>
                  <select id={`wa-fill-${i}`} className="input" value={v.fill} onChange={(e) => fill(i, { fill: e.target.value })}>{FILLS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
                  {v.fill === 'text' && <input aria-label={`Words for blank ${i + 1}`} className="input" maxLength={200} value={v.text ?? ''} onChange={(e) => fill(i, { text: e.target.value })} placeholder="For example: Saturday 16 January" />}
                </div>
              ))}
            </fieldset>
            <section aria-label="How it looks"><p className="label">How it looks</p><Bubble template={t} text={sampleText(t, blanks, count?.sample)} /></section>
          </div>
        )}
        <Audience value={audience} onChange={(a) => { setSure(false); setAudience(a) }} />
        <Count count={count} err={countErr} busy={counting}><p><b className="font-display text-lg text-zinc-100">{ready}</b> of {people(count?.people ?? 0)} will get it. About AED {(ready * PRICE).toFixed(2)} in Meta charges, before VAT.</p></Count>
        {err && <p role="alert" className="text-sm text-rose-400">{err}</p>}
        {sure && <p role="alert" className="flex items-start gap-2 text-sm text-amber-400"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> This sends to {people(ready)} and can’t be taken back. Press again to send.</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {broadcast && <button type="button" className="btn mr-auto text-rose-400 hover:bg-rose-500/10" disabled={!!busy} onClick={() => { remove('broadcasts', broadcast.id); onClose() }}>Delete draft</button>}
          <button className={quiet} disabled={!!busy}>{busy === 'save' && <Loader2 size={15} className="animate-spin" />} Save draft</button>
          {heads('marketing') && <>
            <button type="button" className={quiet} disabled={!!busy || !t || !usable(t) || !filled(t, blanks)} onClick={() => run('test')}>{busy === 'test' && <Loader2 size={15} className="animate-spin" />} Send me a test</button>
            <button type="button" className="btn-primary" disabled={!!busy || !!why || counting} onClick={() => (sure ? run('send') : setSure(true))}>{busy === 'send' ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {sure ? `Yes, send to ${people(ready)}` : 'Send'}</button>
          </>}
        </div>
        {heads('marketing') ? why && <p className="text-right text-xs text-zinc-400">{why}</p> : <p className="text-right text-xs text-zinc-400">Whoever is in charge of Marketing sends it.</p>}
      </form>
    </Modal>
  )
}

function ConsentDialog({ onClose, onNote }) {
  const { waAction, leads } = useStore()
  const [audience, setAudience] = useState(ALL), [how, setHow] = useState(''), [day, setDay] = useState(today()), [true_, setTrue] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const { count, err: countErr, busy: counting } = useCount(audience)
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { const n = await waAction('consent', { audience, how, on: day }); onNote(`${people(n)} added to the opt-ins.`); onClose() } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal open title="Record who agreed" onClose={busy ? () => {} : onClose} width={680}>
      <form onSubmit={save} className="space-y-5">
        <p className="text-sm text-zinc-300">WhatsApp only allows messages to people who said yes to them. Giving a phone number for one enquiry is not a yes to promotions. Choose only people who really agreed.</p>
        <Audience value={audience} onChange={(a) => { setTrue(false); setAudience(a) }} questions={formQuestions(leads)} />
        <Count count={count} err={countErr} busy={counting}><p><b className="font-display text-lg text-zinc-100">{count?.unasked ?? 0}</b> new of {people(count?.people ?? 0)}. {count?.ready ? `${people(count.ready)} already recorded.` : ''}</p></Count>
        <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
          <p><label className="label" htmlFor="wa-how">Where did they agree?</label><input id="wa-how" required minLength={10} maxLength={300} className="input" value={how} onChange={(e) => setHow(e.target.value)} placeholder="Meta form, question “WhatsApp updates from UWR?”" /></p>
          <p><label className="label" htmlFor="wa-on">On or before</label><input id="wa-on" type="date" required max={today()} className="input" value={day} onChange={(e) => setDay(e.target.value)} /></p>
        </div>
        <label className="flex items-start gap-2 text-sm text-zinc-200"><input type="checkbox" required className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500" checked={true_} onChange={(e) => setTrue(e.target.checked)} /> Everyone in this group agreed to WhatsApp messages from UWR, and we can show it. My name is kept with it.</label>
        {err && <p role="alert" className="text-sm text-rose-400">{err}</p>}
        <p className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="btn-primary" disabled={busy || counting || !true_ || !count?.unasked}><UserCheck size={15} /> Record {people(count?.unasked ?? 0)}</button></p>
      </form>
    </Modal>
  )
}

function SettingsDialog({ state, onClose, onDone }) {
  const { waAction } = useStore()
  const [f, setF] = useState({ on: state.on, limit: state.limit, reserve: state.reserve }), [err, setErr] = useState('')
  const save = async (e) => { e.preventDefault(); try { await waAction('settings', { on: f.on, limit: Number(f.limit), reserve: Number(f.reserve) }); onDone(f.on ? 'Sending is on.' : 'Sending is off.'); onClose() } catch (x) { setErr(x.message) } }
  return (
    <Modal open title="WhatsApp sending" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <label className="flex items-start gap-2 text-sm text-zinc-200"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-500" checked={f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} /> <span><b>Sending is on</b><span className="block text-xs text-zinc-400">Switching it off also holds back what is still waiting.</span></span></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <p><label className="label" htmlFor="wa-limit">People a day that Meta allows</label><input id="wa-limit" type="number" min="1" max="100000" required className="input" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} /></p>
          <p><label className="label" htmlFor="wa-reserve">Keep free for session alerts</label><input id="wa-reserve" type="number" min="0" required className="input" value={f.reserve} onChange={(e) => setF({ ...f, reserve: e.target.value })} /></p>
        </div>
        <p className="text-xs text-zinc-400">Meta starts at 250 people in 24 hours for all UWR numbers together. See WhatsApp Manager, Account tools, Messaging limits.</p>
        {err && <p role="alert" className="text-sm text-rose-400">{err}</p>}
        <p className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary">Save</button></p>
      </form>
    </Modal>
  )
}

function Results({ b, onNote }) {
  const { heads, waAction } = useStore(), c = b.counts ?? {}
  const go = (status, said) => waAction('set', { id: b.id, status }).then(() => onNote(said), (e) => onNote(e.message))
  const [stop, setStop] = useState(false)
  return (
    <div className="mt-2 space-y-2">
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-zinc-300">{[['Sent', c.sent], ['Arrived', c.delivered], ['Read', c.read], ['Replied', c.replies], ['Stopped', c.stops], ['Failed', c.failed], ['Left out', c.skipped], ['Waiting', c.waiting]].filter(([k, n]) => n || ['Sent', 'Read', 'Replied'].includes(k)).map(([k, n]) => <div key={k} className="flex gap-1.5"><dt className="text-zinc-400">{k}</dt><dd className="font-semibold tabular-nums text-zinc-100">{n ?? 0}</dd></div>)}</dl>
      {b.note && <p className="flex items-start gap-2 text-sm text-amber-400"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" /> Paused by WorkHub: {b.note}</p>}
      {Object.keys(c.errors ?? {}).length > 0 && <ul className="text-xs text-zinc-400">{Object.entries(c.errors).map(([why, n]) => <li key={why}>{n} failed: {why}</li>)}</ul>}
      {heads('marketing') && ['Sending', 'Paused'].includes(b.status) && <p className="flex flex-wrap gap-2">
        {b.status === 'Sending' ? <button className={quiet} onClick={() => go('Paused', 'Paused. Messages already sent can’t be taken back.')}><Pause size={14} /> Pause</button> : <button className={quiet} onClick={() => go('Sending', 'Sending again.')}><Play size={14} /> Go on</button>}
        <button className={`${quiet} text-rose-400`} onClick={() => (stop ? go('Stopped', 'Stopped. The rest will not be sent.') : setStop(true))}><Square size={14} /> {stop ? 'Yes, stop it for good' : 'Stop'}</button>
      </p>}
    </div>
  )
}

function Templates({ onNote, missing }) {
  const { waTemplates, waAction, mayEdit, previewing } = useStore()
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState('')
  const sync = async () => { setBusy(true); try { const r = await waAction('templates'); if (r) onNote(`${many(r.templates, 'message')} read from Meta.`) } catch (e) { onNote(e.message) } setBusy(false) }
  const copy = (t) => navigator.clipboard.writeText(t.body).then(() => setCopied(t.id), () => onNote('Copying did not work. Select the text instead.'))
  const list = waTemplates.filter((t) => t.status !== 'DELETED'), starters = STARTERS.filter((s) => !list.some((t) => t.name === s.name))
  return (
    <section className="space-y-5">
      <p className="max-w-3xl text-sm text-zinc-400">Meta approves every message before it can go to many people. Write it in WhatsApp Manager under Message templates, category Marketing, always with a “Stop promotions” button. Then read it in here.</p>
      {mayEdit('broadcasts') && !previewing && <button className="btn-primary" disabled={busy || missing.length > 0} onClick={sync}>{busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Read from Meta</button>}
      {list.length > 0 && <ul className="grid gap-4 lg:grid-cols-2">{list.map((t) => (
        <li key={t.id} className="panel space-y-3 p-4"><p className="flex flex-wrap items-center justify-between gap-2"><b className="break-all text-sm text-zinc-100">{t.name}</b><Badge value={approval(t)} /></p><Bubble template={t} text={t.body} />{t.why && <p className="text-sm text-amber-400">{t.why}</p>}</li>
      ))}</ul>}
      {starters.length > 0 && <div className="space-y-3"><h3 className="font-display text-base font-bold tracking-tight">Ready to copy into Meta</h3><ul className="grid gap-4 lg:grid-cols-2">{starters.map((t) => (
        <li key={t.id} className="panel space-y-3 p-4"><p className="break-all text-sm font-semibold text-zinc-100">{t.name}</p><Bubble template={t} text={t.body} /><button className={quiet} onClick={() => copy(t)}>{copied === t.id ? <Check size={14} /> : <Copy size={14} />} {copied === t.id ? 'Copied' : 'Copy the text'}</button></li>
      ))}</ul></div>}
    </section>
  )
}

function Replies({ onNote, refresh }) {
  const { waReplies, update, waAction, broadcasts, previewing } = useStore()
  const list = [...waReplies].sort((a, b) => a.handled - b.handled || b.createdAt.localeCompare(a.createdAt))
  const [asking, setAsking] = useState('')
  const out = async (r) => { try { await waAction('optOut', { phone: r.phone }); await update('waReplies', r.id, { handled: true }); onNote(`${r.name || `+${r.phone}`} will get no more broadcasts.`); refresh() } catch (e) { onNote(e.message) } setAsking('') }
  return (
    <section>
      <p className="mb-4 max-w-3xl text-sm text-zinc-400">What people answer. “Open chat” starts a chat from your own WhatsApp. Whoever writes STOP is taken off by itself.</p>
      {list.length === 0 ? <EmptyState text="No replies yet." /> : (
        <ul className="panel divide-y divide-zinc-700/70">{list.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-sm"><b className="text-zinc-100">{r.name || `+${r.phone}`}</b> <span className="text-xs text-zinc-400">{r.name && `+${r.phone}, `}{fmtDate(r.createdAt.slice(0, 10))}{r.broadcastId && `, about ${broadcasts.find((b) => b.id === r.broadcastId)?.name ?? 'a broadcast'}`}</span></p>
              <p className="break-words text-sm text-zinc-300">{r.body}</p>
            </div>
            {r.stopped ? <Badge value="Stopped" /> : !previewing && <span className="flex flex-wrap gap-2">
              <a className={quiet} href={`https://wa.me/${r.phone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Open chat<span className="sr-only"> with {r.name || r.phone}</span></a>
              <button className={quiet} aria-pressed={r.handled} onClick={() => update('waReplies', r.id, { handled: !r.handled })}><Check size={14} className={r.handled ? 'text-emerald-400' : ''} /> {r.handled ? 'Done' : 'Mark done'}<span className="sr-only">: {r.name || r.phone}</span></button>
              <button className={quiet} onClick={() => (asking === r.id ? out(r) : setAsking(r.id))}>{asking === r.id ? 'Yes, no more broadcasts' : 'Take off the list'}<span className="sr-only">: {r.name || r.phone}</span></button>
            </span>}
          </li>
        ))}</ul>
      )}
    </section>
  )
}

export default function Broadcasts() {
  const { live, broadcasts, waReplies, waTemplates, waAction, mayEdit, heads, previewing } = useStore()
  const [view, setView] = useState('list'), [open, setOpen] = useState(null), [note, setNote] = useState(''), [state, setState] = useState(null), [missing, setMissing] = useState([]), [problem, setProblem] = useState('')
  const refresh = useCallback(() => waAction('state').then((s) => { setState(s); setProblem('') }, () => setProblem('WhatsApp broadcasts are not set up in the database yet.')), [waAction])
  const moving = JSON.stringify(broadcasts.map((b) => b.counts))
  useEffect(() => { refresh() }, [refresh, moving])
  const edits = mayEdit('broadcasts') && !previewing
  useEffect(() => { if (edits) waAction('status').then((s) => setMissing(s?.missing ?? []), () => setMissing(['the wh-whatsapp function'])) }, [edits, waAction])
  const said = (x) => { setNote(x); refresh() }
  const list = [...broadcasts].sort((a, b) => (a.status !== 'Draft') - (b.status !== 'Draft') || (b.startedAt || b.createdAt).localeCompare(a.startedAt || a.createdAt))
  const waiting = waReplies.filter((r) => !r.handled).length, room = state ? Math.max(0, state.limit - state.reserve - state.used) : 0
  const on = { live, state }
  return (
    <section>
      <h2 className="font-display text-xl font-bold tracking-tight">WhatsApp broadcasts</h2>
      <p className="mt-0.5 max-w-3xl text-sm text-zinc-500">One message to many parents or leads, through WhatsApp’s official connection. Only people who agreed get it, between 9:00 and 18:00.</p>
      {!live && <p className="mt-3 text-sm font-medium text-amber-400">Test site: everything works with sample data, and nothing is ever sent.</p>}
      {problem ? <p role="alert" className="mt-4 text-sm text-amber-400">{problem}</p> : <>
        {state && <div className="stat-grid mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Sending" value={state.on ? 'On' : 'Off'} hint={state.maySwitch ? 'You can change this under Settings' : 'An admin switches it on'} icon={Send} tone="text-brand-400" />
          <Stat label="Agreed to messages" value={state.agreed} hint={`${people(state.stopped)} asked to stop`} icon={Users} tone="text-emerald-400" />
          <Stat label="Can still get one today" value={room} hint={`Meta allows ${state.limit} in 24 hours, ${state.reserve} kept for session alerts`} icon={MessageCircle} tone="text-sky-400" />
          <Stat label="Price of a message" value={`AED ${PRICE.toFixed(2)}`} hint="Meta’s price for a UAE number, before VAT" icon={Wallet} tone="text-amber-400" />
        </div>}
        {live && missing.length > 0 && <p className="mt-4 flex items-start gap-2 text-sm text-amber-400"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Not connected to Meta yet. Still missing: {missing.join(', ')}. Drafts and opt-ins already work.</p>}
        <p className="my-5 flex flex-wrap items-center gap-3">
          {edits && <button className="btn-primary" onClick={() => setOpen('new')}><Plus size={15} /> New broadcast</button>}
          {edits && heads('marketing') && <button className={quiet} onClick={() => setOpen('consent')}><UserCheck size={15} /> Record who agreed</button>}
          {state?.maySwitch && !previewing && <button className={quiet} onClick={() => setOpen('settings')}><Settings2 size={15} /> Settings</button>}
        </p>
        {note && <p role="status" className="mb-4 text-sm text-zinc-300">{note}</p>}
        <div className="mb-4"><Pills label="Show" value={view} onChange={setView} options={[['list', 'Broadcasts'], ['replies', 'Replies', waiting || undefined], ['templates', 'Messages']]} /></div>
        {view === 'templates' ? <Templates onNote={setNote} missing={missing} /> : view === 'replies' ? <Replies onNote={setNote} refresh={refresh} /> : list.length === 0 ? <EmptyState text="No broadcasts yet. Start with an approved message and a small group." /> : (
          <ul className="panel divide-y divide-zinc-700/70">{list.map((b) => (
            <li key={b.id} className="px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {b.status === 'Draft' && edits ? <button className="min-h-6 text-left text-sm font-semibold text-zinc-100 hover:underline" onClick={() => setOpen(b.id)}>{b.name}</button> : <b className="text-sm text-zinc-100">{b.name}</b>}
                <Badge value={b.status} />
              </div>
              <p className="text-xs text-zinc-400">{[WHO.find(([k]) => k === b.audience.who)?.[1], waTemplates.find((t) => t.id === b.templateId)?.name ?? 'No message chosen', b.startedAt && `sent ${fmtDate(b.startedAt.slice(0, 10))}`].filter(Boolean).join(', ')}</p>
              {b.status !== 'Draft' && <Results b={b} onNote={said} />}
            </li>
          ))}</ul>
        )}
      </>}
      {open === 'consent' ? <ConsentDialog onClose={() => setOpen(null)} onNote={said} /> : open === 'settings' ? <SettingsDialog state={state} onClose={() => setOpen(null)} onDone={said} /> : open && <BroadcastDialog broadcast={broadcasts.find((b) => b.id === open)} on={on} onClose={() => setOpen(null)} onNote={said} />}
    </section>
  )
}
