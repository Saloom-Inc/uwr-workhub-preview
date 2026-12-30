// Lead sheets: Marketing connects a Google Sheet (or a downloaded copy), says which channel and program it is for, and its rows become leads in Sales.
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, FileSpreadsheet, Link2, Loader2, Plus, RefreshCw, Search, Upload } from 'lucide-react'
import { useStore } from '../data/store'
import { LEAD_CHANNELS } from '../data/constants'
import { addDaysIso, fmtDate, today } from '../data/dates'
import { readTabs } from '../data/leadSources'
import { connectGoogle, leadsCall, openSheet, takeGoogleResult } from '../data/google'
import { syncSheet } from '../../supabase/functions/wh-leads/read.js'
import { FIELDS, detectMapping, headerAt, toLeads } from '../../supabase/functions/wh-leads/rows.js'
import { useOptions } from './growth'
import { Badge, EmptyState, Modal, Pills } from './ui'

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const ago = (at) => {
  if (!at) return 'Not checked yet'
  const min = Math.round((Date.now() - new Date(at)) / 60000)
  return min < 1 ? 'Checked just now' : min < 60 ? `Checked ${min} min ago` : min < 1440 ? `Checked ${many(Math.round(min / 60), 'hour')} ago` : `Checked ${many(Math.round(min / 1440), 'day')} ago`
}
const said = (r) => [r.added && `${many(r.added, 'new lead')} added`, r.matched && `${many(r.matched, 'lead')} Sales already had ${r.matched === 1 ? 'was' : 'were'} matched to ${r.matched === 1 ? 'its' : 'their'} ad`].filter(Boolean).join(', ') || 'No new leads'

/** A dropdown of programs that can also add one. What is added stays in every program list. */
export function ProgramSelect({ id, value, onChange, label = 'Program', hideLabel, className = 'input' }) {
  const { programs, add } = useStore()
  const { programOpts } = useOptions()
  const [name, setName] = useState(null)
  const save = async () => {
    const n = name.trim()
    if (!n) return
    const have = programs.find((p) => p.name.toLowerCase() === n.toLowerCase())
    const p = have ?? await add('programs', { name: n, active: true, sort: Math.max(0, ...programs.map((x) => x.sort || 0)) + 1 })
    if (p) { onChange(p.id); setName(null) }
  }
  return (
    <>
      <label className={hideLabel ? 'sr-only' : 'label'} htmlFor={id}>{label}</label>
      {name === null ? (
        <select id={id} value={value || ''} onChange={(e) => (e.target.value === '+' ? setName('') : onChange(e.target.value))} className={className}>
          <option value="">Choose a program</option>
          {programOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          <option value="+">Add a new program…</option>
        </select>
      ) : (
        <span className="flex gap-2">
          <input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } }} placeholder="Name of the program" className={className} />
          <button type="button" className="btn-primary shrink-0" onClick={save}>Add</button>
          <button type="button" className="btn-ghost shrink-0" onClick={() => setName(null)}>Cancel</button>
        </span>
      )}
    </>
  )
}

const connectMine = (email) => connectGoogle({ content: true, email, back: '/marketing?tab=sheets' })
/** Your own spreadsheets in Google Drive, newest first. */
function DrivePicker({ busy, onPick }) {
  const [text, setText] = useState(''), [files, setFiles] = useState(null), [err, setErr] = useState('')
  useEffect(() => {
    let on = true
    const t = setTimeout(async () => { try { const r = await leadsCall('find', { text }); if (on) { setFiles(r.files); setErr('') } } catch (e) { if (on) { setErr(e.message); setFiles([]) } } }, text ? 350 : 0)
    return () => { on = false; clearTimeout(t) }
  }, [text])
  return (
    <section>
      <label className="label" htmlFor="ls-find">Search your Google Sheets</label>
      <span className="relative block"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden="true" /><input id="ls-find" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name of the spreadsheet" className="input pl-9" /></span>
      <div aria-live="polite">
        {files === null ? <p className="mt-3 flex items-center gap-2 text-sm text-zinc-400"><Loader2 size={14} className="animate-spin" /> Looking in your Google Drive…</p>
          : err ? <p role="alert" className="mt-3 text-sm text-rose-400">{err}</p>
            : files.length === 0 && <p className="mt-3 text-sm text-zinc-400">No spreadsheet found{text && ` with “${text}” in its name`}. Is it shared with this Google account?</p>}
      </div>
      {files?.length > 0 && (
        <ul aria-label="Your spreadsheets" className="mt-3 max-h-64 divide-y divide-zinc-700/70 overflow-y-auto rounded-lg border border-zinc-700">
          {files.map((f) => (
            <li key={f.id}><button type="button" disabled={!!busy} onClick={() => onPick(f)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-white/5 disabled:opacity-60">
              {busy === f.id ? <Loader2 size={17} className="shrink-0 animate-spin" /> : <FileSpreadsheet size={17} className="shrink-0 text-brand-400" aria-hidden="true" />}
              <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium text-zinc-100">{f.name}</span><span className="block text-xs text-zinc-500">{[f.modified && `Changed ${fmtDate(f.modified.slice(0, 10))}`, f.owner && `from ${f.owner}`].filter(Boolean).join(', ')}</span></span>
            </button></li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Connect a sheet, or change how one is connected. account: the Google account of this person, see LeadSheets. */
function SheetDialog({ sheet, account, onClose, onDone }) {
  const { live, campaigns, leadSheets, add, update, importLeads, myself } = useStore()
  const { memberOpts } = useOptions()
  const [kind, setKind] = useState(sheet?.kind ?? (live && account && !account.off ? 'pick' : 'link'))
  const [url, setUrl] = useState('')
  const [found, setFound] = useState(null) // { id, name, tabs: [{ title, gid, rows? }], tab, gid, rows }
  const [form, setForm] = useState({ label: sheet?.label ?? '', channel: sheet?.channel ?? LEAD_CHANNELS[0], programId: sheet?.programId ?? '', campaignId: sheet?.campaignId ?? '', ownerId: sheet?.ownerId ?? '', since: sheet?.since ?? addDaysIso(today(), -28) })
  const [mapping, setMapping] = useState(sheet?.mapping ?? {})
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }))

  const show = (f) => {
    const h = headerAt(f.rows)
    setFound(f)
    if (h < 0) { setPreview(null); setErr(`I could not find column names such as full_name and phone_number in ${f.tab ? `the tab “${f.tab}”` : 'this sheet'}.${f.tabs.length > 1 ? ' Try another tab.' : ''}`); return }
    setErr('')
    const heads = f.rows[h].map((x) => String(x ?? '').trim()).filter(Boolean)
    const keep = sheet && Object.values(sheet.mapping).every((x) => heads.includes(x))
    setMapping(keep ? sheet.mapping : detectMapping(heads))
    if (!sheet) setForm((x) => ({ ...x, label: x.label || f.tab || f.name }))
  }
  const look = async (tab, file) => {
    setBusy(file?.id ?? 'look'); setErr('')
    if (file) setUrl(`https://docs.google.com/spreadsheets/d/${file.id}/edit`)
    const at = (file ? `https://docs.google.com/spreadsheets/d/${file.id}/edit` : url.trim()) || `https://docs.google.com/spreadsheets/d/${sheet?.spreadsheetId}/edit#gid=${sheet?.gid}`
    try { show(live ? await leadsCall('look', { url: at, ...(tab && { tab }) }) : await openSheet(at)) } catch (e) { setErr(e.message) }
    setBusy('')
  }
  const choose = async (file) => {
    if (!file) return
    setErr('')
    try {
      const tabs = (await readTabs(file)).map((t, i) => ({ title: t.name, gid: String(i), rows: t.rows })), name = file.name.replace(/\.(xlsx|csv)$/i, '')
      const on = tabs.find((t) => sheet?.tab && t.title === sheet.tab) ?? tabs.find((t) => headerAt(t.rows) >= 0) ?? tabs[0]
      show({ id: '', name, tabs, tab: on.title, gid: '', rows: on.rows })
    } catch { setErr('This file could not be read. In Google Sheets use File, Download, Microsoft Excel (.xlsx), then choose that file.') }
  }
  const pickTab = (title) => { const t = found.tabs.find((x) => x.title === title); if (t.rows) show({ ...found, tab: title, rows: t.rows }); else look(title) }
  const heads = found && headerAt(found.rows) >= 0 ? found.rows[headerAt(found.rows)].map((x) => String(x ?? '').trim()).filter(Boolean) : []

  useEffect(() => {
    let on = true
    if (heads.length) toLeads(found.rows, mapping).then((r) => on && setPreview(r))
    return () => { on = false }
  }, [found, mapping]) // eslint-disable-line react-hooks/exhaustive-deps

  const fresh = preview?.leads.filter((l) => l.date >= form.since) ?? []
  const twin = !sheet && found && leadSheets.find((s) => (found.id ? s.spreadsheetId === found.id : s.spreadsheetName === found.name) && s.tab === found.tab)
  const canRead = mapping.phone || mapping.email || mapping.name || mapping.first_name
  const save = async (e) => {
    e.preventDefault()
    if (!form.programId) { setErr('Choose the program these leads are for.'); return }
    if (!canRead) { setErr('Choose at least the column with the phone, email or name.'); return }
    setBusy('save'); setErr('')
    const data = { ...form, label: form.label.trim() || found?.tab || found?.name || 'Lead sheet', mapping, ...(found && { kind: kind === 'pick' ? 'link' : kind, spreadsheetId: found.id, spreadsheetName: found.name, tab: found.tab, gid: found.gid }) }
    const saved = sheet ? (await update('leadSheets', sheet.id, data)) && sheet : await add('leadSheets', { ...data, active: true })
    if (!saved) { setBusy(''); setErr('The sheet could not be saved. Try again.'); return }
    try {
      onDone(preview ? `${data.label}: ${said(await importLeads(saved.id, preview.leads))}.` : `${data.label} is saved.`)
    } catch (x) { onDone(`${data.label} is saved, but its leads could not be added: ${x.message}`) }
    onClose()
  }
  const wrongTab = found && !heads.length

  return (
    <Modal open title={sheet ? `Lead sheet: ${sheet.label}` : 'Connect a lead sheet'} onClose={busy ? () => {} : onClose} width={680}>
      <form onSubmit={save} className="space-y-5">
        {!sheet && <Pills label="How to connect" value={kind} onChange={(k) => { setKind(k); setFound(null); setPreview(null); setErr('') }} options={[...(live && account && !account.off ? [['pick', 'My Google Sheets']] : []), ['link', 'Google Sheet link'], ['file', 'Upload a file']]} />}
        {kind === 'pick' ? (account?.connected ? (found && !err ? <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-200"><Check size={16} className="text-emerald-400" aria-hidden="true" /> <b className="min-w-0 break-words">{found.name}</b> <button type="button" className="rounded-md px-1 font-medium text-brand-400 underline underline-offset-4" disabled={!!busy} onClick={() => { setFound(null); setPreview(null) }}>Choose another</button></p> : <DrivePicker busy={busy} onPick={(f) => look('', f)} />) : (
          <section className="space-y-3 text-sm text-zinc-300">
            <p>Connect your UWR Google account once, and choose any sheet you can open. WorkHub only reads your sheets; it never changes them.</p>
            <button type="button" className="btn-primary" onClick={() => connectMine(myself?.email).catch((x) => setErr(x.message))}>Connect my Google account</button>
          </section>
        )) : kind === 'link' ? (!sheet || err || !found) && (
          <section>
            <label className="label" htmlFor="ls-url">{sheet ? 'Link, only if the sheet has moved' : 'Link to the tab with the leads'}</label>
            <span className="flex gap-2"><input id="ls-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className="input" />
              <button type="button" className="btn-ghost shrink-0 border border-zinc-700" disabled={!!busy || (!url.trim() && !sheet)} onClick={() => look()}>{busy === 'look' ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />} {sheet ? 'Read the sheet' : 'Open'}</button></span>
            <p className="mt-2 text-xs text-zinc-500">{live ? 'Keep the sheet private: WorkHub reads it with your own Google account and never changes it. New rows arrive about every 10 minutes.' : 'This is a test site without a Google login, so it only opens sheets that anyone with the link can view. Use a copy with made-up leads. New rows arrive while this page is open.'}</p>
            {/Connect Google/.test(err) && <button type="button" className="btn-ghost mt-2 border border-zinc-700" onClick={() => connectMine(myself?.email).catch((x) => setErr(x.message))}>Connect Google</button>}
          </section>
        ) : (
          <section>
            <label className="label" htmlFor="ls-file">{sheet ? 'Newer copy of the sheet (.xlsx or .csv)' : 'Lead sheet (.xlsx or .csv)'}</label>
            <input id="ls-file" type="file" accept=".xlsx,.csv" disabled={!!busy} onChange={(e) => choose(e.target.files[0])} className="input h-auto py-1.5" />
            <p className="mt-2 text-xs text-zinc-500">In Google Sheets: File, Download, Microsoft Excel. {sheet ? 'Only rows that are new are added.' : 'Later, upload a newer copy here and only the new rows are added.'}</p>
          </section>
        )}
        {found?.tabs.length > 1 && (
          <section><label className="label" htmlFor="ls-tab">Tab</label>
            <select id="ls-tab" value={found.tab} disabled={!!busy} onChange={(e) => pickTab(e.target.value)} className="input">{found.tabs.map((t) => <option key={t.gid + t.title}>{t.title}</option>)}</select>
            {!sheet && <p className="mt-1 text-xs text-zinc-500">Each tab is connected by itself, so every form can have its own program.</p>}
            {found.guess && <p className="mt-1 text-sm text-amber-400">Check that this is the right tab: the link doesn’t say its name.</p>}</section>
        )}
        {(sheet || heads.length > 0) && !wrongTab && (
          <>
            <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2">
              <legend className="sr-only">What this sheet is for</legend>
              <p><label className="label" htmlFor="ls-channel">Channel</label><select id="ls-channel" value={form.channel} onChange={set('channel')} className="input">{LEAD_CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></p>
              <p><ProgramSelect id="ls-program" value={form.programId} onChange={set('programId')} /></p>
              <p><label className="label" htmlFor="ls-label">Name of this sheet in WorkHub</label><input id="ls-label" value={form.label} onChange={set('label')} maxLength={120} className="input" /></p>
              <p><label className="label" htmlFor="ls-since">Bring in leads from</label><input id="ls-since" type="date" required value={form.since} max={today()} onChange={set('since')} className="input" /></p>
              <p><label className="label" htmlFor="ls-owner">Give new leads to</label><select id="ls-owner" value={form.ownerId} onChange={set('ownerId')} className="input"><option value="">Nobody yet</option>{memberOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></p>
              <p><label className="label" htmlFor="ls-campaign">Campaign in WorkHub</label><select id="ls-campaign" value={form.campaignId} onChange={set('campaignId')} className="input"><option value="">None</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></p>
            </fieldset>
            {heads.length > 0 && (
              <details className="rounded-lg bg-zinc-800/60 p-3" open={!canRead}>
                <summary className="cursor-pointer text-sm font-medium text-zinc-200">Columns: {Object.keys(mapping).length} recognised</summary>
                <fieldset className="mt-3 grid gap-3 sm:grid-cols-2"><legend className="sr-only">Which column holds what</legend>
                  {FIELDS.map(([f, label]) => <p key={f}><label className="label" htmlFor={`ls-m-${f}`}>{label}</label>
                    <select id={`ls-m-${f}`} value={mapping[f] ?? ''} onChange={(e) => setMapping((m) => { const n = { ...m }; if (e.target.value) n[f] = e.target.value; else delete n[f]; return n })} className="input"><option value="">Not in this sheet</option>{[...new Set(heads)].map((x) => <option key={x}>{x}</option>)}</select></p>)}
                </fieldset>
                <p className="mt-3 text-xs text-zinc-500">Every other column is kept with the lead as a form answer.</p>
              </details>
            )}
            {preview && (
              <section role="status" className="space-y-2 text-sm text-zinc-300">
                <p><b className="font-display text-lg text-zinc-100">{fresh.length}</b> of {many(preview.leads.length, 'lead')} came in on or after {fmtDate(form.since)}. Ones already in WorkHub are skipped.</p>
                {(preview.tests > 0 || preview.empty > 0) && <p className="text-xs text-zinc-500">Left out: {[preview.tests && many(preview.tests, 'test lead'), preview.empty && `${many(preview.empty, 'row')} without a name, phone or email`].filter(Boolean).join(', ')}.</p>}
                {fresh.length > 0 && <p className="text-xs text-zinc-500">Newest: {[...fresh].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).map((l) => `${l.parent_name || l.phone || l.email} (${fmtDate(l.date)})`).join(', ')}</p>}
              </section>
            )}
          </>
        )}
        {twin && <p className="text-sm text-amber-400">This tab is already connected as “{twin.label}”. To bring in newer rows, open that one instead.</p>}
        {err && <p role="alert" className="text-sm text-rose-400">{err}</p>}
        <p className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!!busy || !!twin || wrongTab || (!sheet && !heads.length)}>{busy === 'save' && <Loader2 size={15} className="animate-spin" />} {sheet ? 'Save' : `Connect${fresh.length ? ` and add ${many(fresh.length, 'lead')}` : ''}`}</button>
        </p>
      </form>
    </Modal>
  )
}

export default function LeadSheets() {
  const { live, leadSheets, leads, programs, mayEdit, heads, update, remove, refetch, importLeads, previewing, myself } = useStore()
  const [open, setOpen] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [leaving, setLeaving] = useState(null)
  const result = useRef(null) // what came back from Google, kept until it is shown
  const [account, setAccount] = useState(null) // { connected, email }: whose Google account opens the sheets that this person connects
  const edits = mayEdit('leadSheets') && !previewing
  const pName = (id) => programs.find((p) => p.id === id)?.name ?? 'No program'

  // Back from Google.
  useEffect(() => {
    if (!live || !edits) return undefined
    let on = true
    const back = async () => {
      result.current = takeGoogleResult() ?? result.current
      const a = await leadsCall('status').catch(() => null)
      if (!on) return
      setAccount(a)
      const r = result.current; result.current = null
      if (!r) return
      if (r.error || !a?.connected) setNote(r.error || 'Google did not allow WorkHub to read your sheets. Connect again and tick every box.')
      else { setNote(`Your Google account ${a.email} is connected.`); setOpen('new') }
    }
    back()
    window.addEventListener('wh-google', back)
    return () => { on = false; window.removeEventListener('wh-google', back) }
  }, [live, edits])

  // With sample data there is no server that keeps watch, so this page reads the sheets itself.
  const readHere = async (id) => {
    const sheets = []
    for (const s of leadSheets.filter((x) => x.kind === 'link' && x.active && (!id || x.id === id))) {
      const fail = (lastError) => update('leadSheets', s.id, { lastError })
      sheets.push(await syncSheet({ id: s.id, spreadsheet_id: s.spreadsheetId, gid: s.gid, tab: s.tab, mapping: s.mapping }, { fail, save: async (rows) => { const r = await importLeads(s.id, rows); if (s.lastError) await fail(''); return r }, read: (x) => openSheet(`https://docs.google.com/spreadsheets/d/${x.id}/edit#gid=${x.gid}`) }))
    }
    return { sheets }
  }
  const sync = async (id) => {
    setBusy(id || 'all'); setNote('')
    try {
      const { sheets } = live ? await leadsCall('sync', id ? { sheet_id: id } : {}) : await readHere(id)
      const sum = sheets.reduce((n, r) => ({ added: n.added + (r.added || 0), matched: n.matched + (r.matched || 0) }), { added: 0, matched: 0 }), bad = sheets.filter((r) => r.error).length
      setNote(`${said(sum)}.${bad ? ` ${many(bad, 'sheet')} could not be read, see below.` : ''}`)
    } catch (e) { setNote(e.message) }
    if (live) await Promise.all([refetch('leadSheets'), refetch('leads')])
    setBusy('')
  }
  const again = useRef(sync)
  useEffect(() => { again.current = sync })
  const watch = !live && edits && leadSheets.some((s) => s.kind === 'link' && s.active)
  useEffect(() => {
    if (!watch) return undefined
    const t = setInterval(() => again.current(), 5 * 60_000)
    return () => clearInterval(t)
  }, [watch])
  const links = leadSheets.filter((s) => s.kind === 'link' && s.active)
  const list = [...leadSheets].sort((a, b) => LEAD_CHANNELS.indexOf(a.channel) - LEAD_CHANNELS.indexOf(b.channel) || a.label.localeCompare(b.label))
  return (
    <section>
      <h2 className="font-display text-xl font-bold tracking-tight">Lead sheets</h2>
      <p className="mt-0.5 max-w-3xl text-sm text-zinc-500">Connect every sheet your leads land in, and say once which channel and program it is for. Its rows go to the Sales lead log with the ad they came from.</p>
      <p className="mb-4 mt-4 flex flex-wrap items-center gap-3">
        {edits && <button className="btn-primary" onClick={() => setOpen('new')}><Plus size={15} /> Connect a sheet</button>}
        {edits && links.length > 0 && <button className="btn-ghost border border-zinc-700" disabled={!!busy} onClick={() => sync()}>{busy === 'all' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Check for new leads</button>}
      </p>
      {edits && account && !account.off && (
        <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-zinc-300">
          {account.connected ? <><span className="flex items-center gap-1.5"><Check size={15} className="shrink-0 text-emerald-400" aria-hidden="true" /> Your Google account: <b className="break-all">{account.email}</b></span><button type="button" className="rounded-md px-1 font-medium text-brand-400 underline underline-offset-4" onClick={() => connectMine(myself?.email).catch((x) => setNote(x.message))}>Connect again</button></>
            : <><span>Your Google account is not connected yet.</span><button type="button" className="btn h-9 border border-zinc-700 px-3.5 text-sm text-zinc-200 hover:bg-white/5" onClick={() => connectMine(myself?.email).catch((x) => setNote(x.message))}>Connect my Google account</button></>}
        </p>
      )}
      {note && <p role="status" className="mb-4 text-sm text-zinc-300">{note}</p>}
      {list.length === 0 ? <EmptyState text="No sheets connected yet. Connect the sheet your Meta form, Google Ads or website sends leads to." /> : (
        <ul className="panel divide-y divide-zinc-700/70">
          {list.map((s) => {
            const mine = leads.filter((l) => l.sheetId === s.id)
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 p-5">
                <FileSpreadsheet size={22} className="shrink-0 text-brand-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 basis-64">
                  <button type="button" className="min-h-6 text-left font-display text-lg font-bold leading-snug tracking-tight text-zinc-100 hover:underline" onClick={() => setOpen(s)}>{s.label}</button>
                  <span className="block text-sm text-zinc-400">{s.channel}, {pName(s.programId)}</span>
                  <span className="block break-words text-xs text-zinc-500">{[s.spreadsheetName, s.tab].filter(Boolean).join(', ')}</span>
                </span>
                <span className="text-sm text-zinc-500"><span className="figure block text-xl text-zinc-100">{mine.length}</span>{mine.length === 1 ? 'lead' : 'leads'}, {mine.filter((l) => l.status === 'New').length} new</span>
                <span className="flex flex-col items-start gap-1 text-xs text-zinc-500"><Badge value={s.kind === 'file' ? 'File' : !s.active ? 'Paused' : s.lastError ? 'Not read' : 'Live'} />{s.kind === 'file' ? `${ago(s.lastSyncedAt).replace('Checked', 'Uploaded')}` : ago(s.lastSyncedAt)}</span>
                {edits && (
                  <span className="flex flex-wrap items-center gap-1.5">
                    {s.kind === 'file' ? <button className="btn h-8 border border-zinc-700 px-2.5 text-xs text-zinc-300 hover:bg-white/5" onClick={() => setOpen(s)} aria-label={`Upload a newer copy of ${s.label}`}><Upload size={14} /> Newer copy</button>
                      : <><button className="btn h-8 border border-zinc-700 px-2.5 text-xs text-zinc-300 hover:bg-white/5" disabled={!!busy || !s.active} onClick={() => sync(s.id)} aria-label={`Check ${s.label} now`}>{busy === s.id ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check</button>
                        <button className="btn h-8 border border-zinc-700 px-2.5 text-xs text-zinc-300 hover:bg-white/5" onClick={() => update('leadSheets', s.id, { active: !s.active })} aria-label={`${s.active ? 'Pause' : 'Resume'} ${s.label}`}>{s.active ? 'Pause' : 'Resume'}</button></>}
                    {heads('marketing') && <button className="btn h-8 px-2.5 text-xs text-rose-400 hover:bg-rose-500/10" onClick={() => setLeaving(s)} aria-label={`Disconnect ${s.label}`}>Disconnect</button>}
                  </span>
                )}
                {s.lastError && <p className="flex w-full items-center gap-2 text-sm text-rose-400"><AlertTriangle size={15} className="shrink-0" aria-hidden="true" /> {s.lastError}</p>}
              </li>
            )
          })}
        </ul>
      )}
      {open && (open === 'new' || edits) && <SheetDialog key={open.id ?? 'new'} sheet={open === 'new' ? null : open} account={account} onClose={() => setOpen(null)} onDone={setNote} />}
      {leaving && (
        <Modal open title={`Disconnect ${leaving.label}?`} onClose={() => setLeaving(null)}>
          <p className="text-sm text-zinc-300">New rows stop coming in. The leads it already brought stay in Sales, and the sheet itself is not changed.</p>
          <p className="mt-5 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setLeaving(null)}>Cancel</button><button className="btn-primary" onClick={() => { remove('leadSheets', leaving.id); setLeaving(null) }}>Disconnect</button></p>
        </Modal>
      )}
    </section>
  )
}
