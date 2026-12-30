// How many leads came in, from where, and what each one cost. The same view for Marketing and for Sales.
import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Coins, FileUp, Inbox, Loader2, Plus, Trash2, Wallet } from 'lucide-react'
import { useStore } from '../data/store'
import { LEAD_CHANNELS } from '../data/constants'
import { addDaysIso, fmtDate, mondayOf, today } from '../data/dates'
import { aed } from '../data/growth'
import { PAID_CHANNELS, byWeek, guessFor, leadCosts, parseSpend, readTabs } from '../data/leadSources'
import { Bar, Stat, useOptions } from './growth'
import SheetGrid from './SheetGrid'
import { ViewToggle, useView } from './ui/card'
import { ProgramSelect } from './LeadSheets'
import { EmptyState, Modal, Pills } from './ui'

const PERIODS = [['1', 'This week', 0, 1], ['2', 'Last week', 1, 1], ['4', 'Last 4 weeks', 3, 4], ['12', 'Last 12 weeks', 11, 12]]
const weekName = (w) => `${fmtDate(w)} – ${fmtDate(addDaysIso(w, 6))}`
const leadsWord = (n) => `${n} ${n === 1 ? 'lead' : 'leads'}`
const cost = (v) => (v == null ? '–' : aed(v))

export default function LeadSources({ title = 'Leads and cost' }) {
  const { leads, adSpend, programs } = useStore()
  const { programOpts } = useOptions()
  const [period, setPeriod] = useState('4')
  const [by, setBy] = useState('channel')
  const [programId, setProgramId] = useState('')
  const now = mondayOf(today()), [, , back, count] = PERIODS.find((p) => p[0] === period), from = addDaysIso(now, -7 * back), to = addDaysIso(from, 7 * count)
  const view = useMemo(() => leadCosts({ leads, adSpend, from, to, programId, by }), [leads, adSpend, from, to, programId, by])
  const weeks = useMemo(() => byWeek({ leads, adSpend, programId, weeks: Array.from({ length: 8 }, (_, i) => addDaysIso(now, -7 * i)) }), [leads, adSpend, programId, now])
  const pName = (id) => programs.find((p) => p.id === id)?.name ?? 'No program chosen'
  const most = Math.max(1, ...view.groups.map((g) => g.leads)), mostWeek = Math.max(1, ...weeks.map((w) => w.leads)), a = view.all
  const name = (g) => {
    if (by === 'channel') return [g.sample.channel]
    if (by === 'program') return [pName(g.key)]
    if (!g.key) return ['No ad named', 'Typed in by hand, or the sheet has no ad column']
    return by === 'campaign' ? [g.sample.adCampaign, g.sample.channel] : [g.sample.adName || 'Whole campaign', g.sample.adCampaign]
  }
  return (
    <section className="space-y-6">
      <header>
        <h2 className="font-display text-xl font-bold tracking-tight">{title}</h2>
        <p className="mt-0.5 max-w-3xl text-sm text-zinc-500">Leads count in the week they came in. Cost per lead is the ad spend uploaded for a channel divided by that channel’s leads in the same weeks.</p>
        <fieldset className="mt-4 flex min-w-0 flex-wrap items-center gap-3"><legend className="sr-only">Show</legend>
          <Pills label="Period" value={period} onChange={setPeriod} options={PERIODS.map(([k, l]) => [k, l])} />
          <select aria-label="Program" value={programId} onChange={(e) => setProgramId(e.target.value)} className="input h-9 w-56"><option value="">All programs</option>{programOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </fieldset>
      </header>
      <section aria-label="Totals" className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Leads" value={a.leads} hint={`${a.open} not contacted yet`} icon={Inbox} tone="text-brand-400" />
        <Stat label="Ad spend" value={aed(a.spend)} hint="Uploaded weekly" icon={Wallet} tone="text-amber-400" />
        <Stat label="Cost per lead" value={cost(a.perLead)} hint={a.perLead == null ? 'Needs spend and leads' : `${leadsWord(a.counted)} from paid channels`} icon={Coins} tone="text-amber-400" />
        <Stat label="Became paid" value={a.paid} hint={a.leads ? `${Math.round((a.paid / a.leads) * 100)}% of these leads` : 'No leads yet'} icon={CheckCircle2} tone="text-emerald-400" />
        <Stat label="Cost per paid student" value={cost(a.perPaid)} hint="From paid channels" icon={CheckCircle2} tone="text-violet-400" />
      </section>
      {view.missing.length > 0 && (
        <p className="flex items-start gap-2 text-sm text-amber-400"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>No spend uploaded yet for {view.missing.slice(0, 3).map((m) => `${m.channel}, week of ${fmtDate(m.week)} (${leadsWord(m.leads)})`).join('; ')}{view.missing.length > 3 && ` and ${view.missing.length - 3} more`}. These leads are in the count but left out of the cost per lead.</span></p>
      )}
      <section className="anim-item panel overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 p-5 pb-3"><h3 className="font-display text-base font-bold tracking-tight text-zinc-100">Where they came from</h3>
          <Pills label="Group by" value={by} onChange={setBy} options={[['channel', 'Channel'], ['program', 'Program'], ['campaign', 'Ad campaign'], ['ad', 'Ad']]} /></header>
        {view.groups.length === 0 ? <p className="px-5 pb-5 text-sm text-zinc-500">No leads in this period.</p> : (
          <section className="overflow-x-auto" tabIndex={0} aria-label="Leads and cost, table">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead><tr className="text-xs text-zinc-500">{['', 'Leads', 'Became paid', 'Spend', 'Cost per lead', 'Cost per paid student', 'Ad platform says'].map((h, i) => <th key={h} scope="col" className={`pb-2 font-medium ${i === 0 ? 'pl-5' : i === 1 ? 'w-52 px-3' : 'px-3 text-right last:pr-5'}`}>{h || <span className="sr-only">Name</span>}</th>)}</tr></thead>
              <tbody>{view.groups.map((g) => { const [main, sub] = name(g); return (
                <tr key={g.key} className="border-t border-zinc-800">
                  <th scope="row" className="max-w-xs py-2.5 pl-5 pr-3 font-medium text-zinc-200"><span className="block break-words">{main}</span>{sub && <span className="block break-words text-xs font-normal text-zinc-500">{sub}</span>}</th>
                  <td className="px-3"><span className="flex items-center gap-3"><span className="w-8 text-right font-semibold tabular-nums text-zinc-100">{g.leads}</span><Bar pct={(g.leads / most) * 100} /></span></td>
                  <td className="px-3 text-right tabular-nums">{g.paid}</td>
                  <td className="px-3 text-right tabular-nums">{g.spend ? aed(g.spend) : '–'}</td>
                  <td className="px-3 text-right font-semibold tabular-nums text-zinc-100">{cost(g.perLead)}</td>
                  <td className="px-3 text-right tabular-nums">{cost(g.perPaid)}</td>
                  <td className="py-2.5 pl-3 pr-5 text-right tabular-nums text-zinc-400">{g.reported ? <>{leadsWord(g.reported)}<span className="block text-xs text-zinc-500">{aed(g.spend / g.reported)} each</span></> : '–'}</td>
                </tr>) })}</tbody>
            </table>
          </section>
        )}
      </section>
      <section className="anim-item panel overflow-hidden">
        <h3 className="p-5 pb-3 font-display text-base font-bold tracking-tight text-zinc-100">Week by week</h3>
        <section className="overflow-x-auto" tabIndex={0} aria-label="Week by week, table">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead><tr className="text-xs text-zinc-500"><th scope="col" className="pb-2 pl-5 font-medium">Week</th><th scope="col" className="w-64 px-3 pb-2 font-medium">Leads</th><th scope="col" className="px-3 pb-2 text-right font-medium">Became paid</th><th scope="col" className="px-3 pb-2 text-right font-medium">Spend</th><th scope="col" className="pb-2 pl-3 pr-5 text-right font-medium">Cost per lead</th></tr></thead>
            <tbody>{weeks.map((w) => (
              <tr key={w.week} className="border-t border-zinc-800"><th scope="row" className="py-2.5 pl-5 pr-3 font-medium text-zinc-200">{w.week === now ? 'This week' : weekName(w.week)}</th>
                <td className="px-3"><span className="flex items-center gap-3"><span className="w-8 text-right font-semibold tabular-nums text-zinc-100">{w.leads}</span><Bar pct={(w.leads / mostWeek) * 100} /></span></td>
                <td className="px-3 text-right tabular-nums">{w.paid}</td><td className="px-3 text-right tabular-nums">{w.spend ? aed(w.spend) : '–'}</td><td className="py-2.5 pl-3 pr-5 text-right font-semibold tabular-nums text-zinc-100">{cost(w.perLead)}</td></tr>))}</tbody>
          </table>
        </section>
      </section>
    </section>
  )
}

/** Upload a week's spend, or type one amount. */
function SpendDialog({ mode, week: first, onClose, onDone }) {
  const { leads, adSpend, campaigns, saveSpend } = useStore()
  const now = mondayOf(today())
  const [week, setWeek] = useState(first)
  const [table, setTable] = useState(null) // { name, rows }
  const [picked, setPicked] = useState({}) // ad campaign -> { channel, programId, campaignId }
  const [one, setOne] = useState({ channel: PAID_CHANNELS[0], programId: '', campaignId: '', amount: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const found = useMemo(() => (table ? parseSpend(table.rows, week) : null), [table, week])
  const names = useMemo(() => [...new Set((found?.rows ?? []).map((r) => r.adCampaign))], [found])
  const google = !!table && table.rows.slice(0, 15).some((r) => r.some((c) => /^cost$/i.test(String(c ?? '').trim())))
  // What was chosen for a campaign before is filled in again.
  const choice = (n) => {
    if (picked[n]) return picked[n]
    const g = guessFor(n, { leads, adSpend })
    return { channel: g.channel || (google ? 'Google Ads' : found.rows.some((r) => r.adCampaign === n && r.whatsapp) ? 'Meta WhatsApp' : 'Meta Insta/FB'), programId: g.programId, campaignId: g.campaignId }
  }
  const set = (n, patch) => setPicked((p) => ({ ...p, [n]: { ...choice(n), ...patch } }))
  const choose = async (file) => {
    if (!file) return
    setErr(''); setPicked({})
    try { const tabs = await readTabs(file); setTable({ name: file.name, rows: (tabs.find((t) => !parseSpend(t.rows, week).error) ?? tabs[0]).rows }) } catch { setErr('This file could not be read. Export it as .csv or .xlsx and try again.') }
  }
  const missing = names.filter((n) => !choice(n).programId)
  const already = mode === 'type' && adSpend.filter((s) => s.weekStart === week && s.channel === one.channel && s.adCampaign).reduce((n, s) => n + s.amount, 0)
  const save = async (e) => {
    e.preventDefault()
    const rows = mode === 'type' ? [{ weekStart: week, ...one, amount: Number(one.amount), adCampaign: '', adName: '', results: 0, fileName: '' }]
      : found.rows.map(({ whatsapp, ...r }) => ({ ...r, ...choice(r.adCampaign), fileName: table.name })) // eslint-disable-line no-unused-vars
    if (mode === 'type' && (!one.programId || !(rows[0].amount > 0))) { setErr('Choose a program and type an amount.'); return }
    setBusy(true); setErr('')
    try { await saveSpend(rows); onDone(`${aed(rows.reduce((n, r) => n + r.amount, 0))} of ad spend saved.`); onClose() } catch (x) { setErr(x.message); setBusy(false) }
  }
  const weeks = [...new Set((found?.rows ?? []).map((r) => r.weekStart))].sort()
  const weekSelect = <p><label className="label" htmlFor="sp-week">Week</label><select id="sp-week" value={week} onChange={(e) => setWeek(e.target.value)} className="input">{Array.from({ length: 26 }, (_, i) => addDaysIso(now, -7 * i)).map((w) => <option key={w} value={w}>{weekName(w)}</option>)}</select></p>
  const campaignSelect = (id, value, onChange, cls) => <select id={id} value={value || ''} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">None</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
  return (
    <Modal open title={mode === 'type' ? 'Type an amount' : 'Upload weekly spend'} onClose={busy ? () => {} : onClose} width={mode === 'type' ? 520 : 760}>
      <form onSubmit={save} className="space-y-5">
        {mode === 'type' ? (
          <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2"><legend className="sr-only">Spend</legend>
            {weekSelect}
            <p><label className="label" htmlFor="sp-channel">Channel</label><select id="sp-channel" value={one.channel} onChange={(e) => setOne({ ...one, channel: e.target.value })} className="input">{LEAD_CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></p>
            <p><ProgramSelect id="sp-program" value={one.programId} onChange={(v) => setOne((o) => ({ ...o, programId: v }))} /></p>
            <p><label className="label" htmlFor="sp-amount">Spent (AED)</label><input id="sp-amount" type="number" min="0" step="0.01" value={one.amount} onChange={(e) => setOne({ ...one, amount: e.target.value })} className="input" /></p>
            <p className="sm:col-span-2"><label className="label" htmlFor="sp-campaign">Campaign in WorkHub</label>{campaignSelect('sp-campaign', one.campaignId, (v) => setOne({ ...one, campaignId: v }), 'input')}</p>
            {already > 0 && <p className="text-sm text-amber-400 sm:col-span-2">{aed(already)} was already uploaded for {one.channel} that week. This amount is added on top.</p>}
          </fieldset>
        ) : (
          <>
            <section><label className="label" htmlFor="sp-file">Export from Meta Ads Manager or Google Ads (.csv or .xlsx)</label>
              <input id="sp-file" type="file" accept=".csv,.xlsx" disabled={busy} onChange={(e) => choose(e.target.files[0])} className="input h-auto py-1.5" />
              <p className="mt-2 text-xs text-zinc-500">Meta: open the Ads tab, choose Monday to Sunday, then Reports, Export table data. Google Ads: Campaigns, Download, .csv. Uploading a week again replaces it.</p></section>
            {found?.rows && !found.dated && weekSelect}
            {found?.rows && (
              <section>
                <p role="status" className="mb-3 text-sm text-zinc-300"><b className="font-display text-lg text-zinc-100">{aed(found.rows.reduce((n, r) => n + r.amount, 0))}</b> across {names.length} {names.length === 1 ? 'campaign' : 'campaigns'}, {weeks.length === 1 ? `week of ${weekName(weeks[0])}` : `${weeks.length} weeks from ${fmtDate(weeks[0])}`}.</p>
                <ul className="divide-y divide-zinc-700/70 rounded-lg bg-zinc-800/60 px-3">{names.map((n, i) => { const c = choice(n), mine = found.rows.filter((r) => r.adCampaign === n); return (
                  <li key={n} className="grid gap-2 py-3 sm:grid-cols-3">
                    <p className="flex flex-wrap justify-between gap-2 text-sm sm:col-span-3"><span className="min-w-0 break-words font-medium text-zinc-200">{n}</span><span className="tabular-nums text-zinc-400">{aed(mine.reduce((x, r) => x + r.amount, 0))}</span></p>
                    <p><label className="label" htmlFor={`sp-c${i}`}>Channel</label><select id={`sp-c${i}`} value={c.channel} onChange={(e) => set(n, { channel: e.target.value })} className="input">{LEAD_CHANNELS.map((x) => <option key={x}>{x}</option>)}</select></p>
                    <p><ProgramSelect id={`sp-p${i}`} value={c.programId} onChange={(v) => set(n, { programId: v })} /></p>
                    <p><label className="label" htmlFor={`sp-w${i}`}>Campaign in WorkHub</label>{campaignSelect(`sp-w${i}`, c.campaignId, (v) => set(n, { campaignId: v }), 'input')}</p>
                  </li>) })}</ul>
                <p className="mt-2 text-xs text-zinc-500">Your choices are remembered, so next week they are filled in.</p>
                {missing.length > 0 && <p className="mt-1 text-sm text-amber-400">{missing.length} {missing.length === 1 ? 'campaign has' : 'campaigns have'} no program. The spend still counts, but not under a program.</p>}
              </section>
            )}
          </>
        )}
        {(err || found?.error) && <p role="alert" className="text-sm text-rose-400">{err || found.error}</p>}
        <p className="flex justify-end gap-2"><button type="button" className="btn-ghost" disabled={busy} onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || (mode === 'upload' && !found?.rows)}>{busy && <Loader2 size={15} className="animate-spin" />} Save</button></p>
      </form>
    </Modal>
  )
}

/** Every spend row in a spreadsheet: paste a week straight from Excel. */
function SpendGrid({ edits }) {
  const { adSpend, campaigns, bulk, updateMany } = useStore()
  const { programOpts } = useOptions()
  const [order, setOrder] = useState(() => [...adSpend].sort((a, b) => b.weekStart.localeCompare(a.weekStart) || b.amount - a.amount).map((s) => s.id))
  const known = new Set(order), fresh = adSpend.filter((s) => !known.has(s.id)).map((s) => s.id)
  if (fresh.length) setOrder([...fresh, ...order])
  const by = new Map(adSpend.map((s) => [s.id, s])), rows = order.map((id) => by.get(id)).filter(Boolean)
  const columns = [
    { key: 'weekStart', label: 'Week', type: 'date', required: true, width: 130, show: (v) => weekName(v) }, { key: 'channel', label: 'Channel', type: 'select', options: LEAD_CHANNELS, required: true, width: 150 },
    { key: 'programId', label: 'Program', type: 'select', options: programOpts, allowEmpty: true, width: 210 }, { key: 'adCampaign', label: 'Ad campaign', width: 230 }, { key: 'adName', label: 'Ad', width: 210 },
    { key: 'amount', label: 'Spent (AED)', type: 'number', required: true, width: 120 }, { key: 'results', label: 'Leads, ad platform', type: 'number', width: 130 },
    { key: 'campaignId', label: 'Campaign in WorkHub', type: 'select', options: campaigns.map((c) => ({ value: c.id, label: c.name })), allowEmpty: true, width: 190 }, { key: 'fileName', label: 'From file', readOnly: true, width: 150 },
  ]
  const tidy = (p) => ({ ...p, ...(p.weekStart && { weekStart: mondayOf(p.weekStart) }), ...('results' in p && { results: Math.round(Number(p.results) || 0) }) })
  const key = (s) => [s.weekStart, s.channel, s.adCampaign || s.programId, s.adName].join('|').toLowerCase()
  const onAdd = async (patches) => {
    const have = new Set(adSpend.map(key)), full = patches.map((p) => ({ programId: '', campaignId: '', adCampaign: '', adName: '', results: 0, fileName: '', ...tidy(p) })), ok = full.filter((s) => s.weekStart && s.channel && s.amount !== undefined && s.amount !== '')
    const items = ok.filter((s) => !have.has(key(s)) && have.add(key(s)))
    if (items.length && !await bulk('adSpend', [], items)) return 'The new rows could not be saved. Paste them again.'
    return [items.length && `${items.length} ${items.length === 1 ? 'row' : 'rows'} added at the top.`, full.length > ok.length && `${full.length - ok.length} without a week, channel or amount left out.`, ok.length > items.length && `${ok.length - items.length} already here for that week: change the amount in the row itself.`].filter(Boolean).join(' ')
  }
  const onEdit = async (changes) => { const n = await updateMany('adSpend', changes.map(({ row, patch }) => ({ id: row.id, patch: tidy(patch) }))); return n ? `${n} ${n === 1 ? 'row was' : 'rows were'} not saved. Try those again.` : '' }
  return <SheetGrid name="spend" label="Weekly spend" columns={columns} rows={rows} blank={edits ? 20 : 0} onEdit={edits ? onEdit : undefined} onAdd={edits ? onAdd : undefined} onDelete={edits ? (list) => bulk('adSpend', list.map((s) => s.id), []) : undefined} />
}

const SPEND_VIEWS = [['weeks', 'By week'], ['sheet', 'Excel view']]
export function AdSpend() {
  const { adSpend, programs, mayEdit, previewing, bulk } = useStore()
  const [view, setView] = useView('spend', SPEND_VIEWS)
  const [mode, setMode] = useState('')
  const [note, setNote] = useState('')
  const [gone, setGone] = useState(null)
  const edits = mayEdit('adSpend') && !previewing, now = mondayOf(today()), last = addDaysIso(now, -7)
  const pName = (id) => programs.find((p) => p.id === id)?.name ?? 'No program'
  const weeks = [...new Set(adSpend.map((s) => s.weekStart))].sort().reverse()
  const groups = (w) => Object.values(adSpend.filter((s) => s.weekStart === w).reduce((acc, s) => { const k = `${s.channel}|${s.adCampaign}|${s.programId}`; acc[k] ??= { k, ...s, amount: 0, ids: [] }; acc[k].amount += s.amount; acc[k].ids.push(s.id); return acc }, {})).sort((a, b) => b.amount - a.amount)
  return (
    <section>
      <h2 className="font-display text-xl font-bold tracking-tight">Weekly spend</h2>
      <p className="mt-0.5 max-w-3xl text-sm text-zinc-500">Every Monday, upload last week’s export from Meta and Google Ads. Cost per lead follows from it.</p>
      <fieldset className="mb-4 mt-4 flex min-w-0 flex-wrap items-center gap-3"><legend className="sr-only">Weekly spend</legend>{edits && <><button className="btn-primary" onClick={() => setMode('upload')}><FileUp size={15} /> Upload spend</button><button className="btn-ghost border border-zinc-700" onClick={() => setMode('type')}><Plus size={15} /> Type an amount</button></>}<ViewToggle view={view} setView={setView} options={SPEND_VIEWS} /></fieldset>
      {note && <p role="status" className="mb-4 text-sm text-zinc-300">{note}</p>}
      {!weeks.includes(last) && <p className="mb-4 flex items-center gap-2 text-sm text-amber-400"><AlertTriangle size={16} className="shrink-0" aria-hidden="true" /> Last week’s spend ({weekName(last)}) is not uploaded yet.</p>}
      {view === 'sheet' ? <SpendGrid edits={edits} /> : weeks.length === 0 ? <EmptyState text="No spend yet. Upload last week’s export to see what each lead costs." /> : weeks.slice(0, 12).map((w) => { const list = groups(w); return (
        <section key={w} className="anim-item panel mb-5 p-5">
          <h3 className="mb-2 flex justify-between gap-3 font-display text-base font-bold tracking-tight text-zinc-100"><span>{weekName(w)}</span><span className="tabular-nums">{aed(list.reduce((n, g) => n + g.amount, 0))}</span></h3>
          <ul className="divide-y divide-zinc-800">{list.map((g) => (
            <li key={g.k} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
              <span className="min-w-0 flex-1 basis-56"><span className="block break-words text-zinc-200">{g.adCampaign || 'Typed in'}</span><span className="block text-xs text-zinc-500">{g.channel}, {pName(g.programId)}{g.ids.length > 1 && `, ${g.ids.length} ads`}</span></span>
              <span className="tabular-nums text-zinc-300">{aed(g.amount)}</span>
              {edits && <button className="btn h-8 w-8 justify-center p-0 text-zinc-400 hover:bg-white/5" onClick={() => setGone(g)} aria-label={`Remove ${g.adCampaign || 'typed amount'}, ${weekName(w)}`}><Trash2 size={15} /></button>}
            </li>))}</ul>
        </section>) })}
      {mode && <SpendDialog key={mode} mode={mode} week={last} onClose={() => setMode('')} onDone={setNote} />}
      {gone && <Modal open title="Remove this spend?" onClose={() => setGone(null)}><p className="text-sm text-zinc-300">{aed(gone.amount)} for {gone.adCampaign || gone.channel}, {weekName(gone.weekStart)}. To correct it, you can also upload that week again.</p>
        <p className="mt-5 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setGone(null)}>Cancel</button><button className="btn-primary" onClick={() => { bulk('adSpend', gone.ids, []); setGone(null) }}>Remove</button></p></Modal>}
    </section>
  )
}

/** Where one lead came from, shown on top of its record. */
export function LeadOrigin({ lead }) {
  const { leadSheets } = useStore()
  if (!lead.sheetId && !lead.adName && !lead.adCampaign) return null
  const facts = [['Channel', lead.channel], ['Ad campaign', lead.adCampaign], ['Ad set', lead.adsetName], ['Ad', lead.adName], ['Sheet', leadSheets.find((s) => s.id === lead.sheetId)?.label]].filter(([, v]) => v)
  const answers = Object.entries(lead.details || {})
  return (
    <section aria-label="Where this lead came from" className="mb-4 rounded-lg bg-zinc-800/60 p-3 text-sm">
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">{facts.map(([k, v]) => <div key={k}><dt className="text-xs text-zinc-500">{k}</dt><dd className="break-words text-zinc-200">{v}</dd></div>)}</dl>
      {answers.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-xs font-medium text-zinc-300">Form answers ({answers.length})</summary>
        <dl className="mt-2 space-y-2">{answers.map(([k, v]) => <div key={k}><dt className="break-words text-xs text-zinc-500">{k.replace(/_/g, ' ')}</dt><dd className="break-words text-zinc-200">{String(v).replace(/_/g, ' ')}</dd></div>)}</dl></details>}
    </section>
  )
}
