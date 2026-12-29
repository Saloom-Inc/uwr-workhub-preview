// Where leads come from and what they cost. A lead has a channel and, from a sheet, the ad it came from; spend is uploaded per week.
// Cost per lead only looks at weeks whose spend has been uploaded for that channel, so a week that is still missing doesn't make leads look cheaper.
import { LEAD_CHANNELS } from './constants'
import { addDaysIso, mondayOf } from './dates'
import { parseCsv, parseDate } from './csv'
import { isEnrolled } from './growth'

export const PAID_CHANNELS = LEAD_CHANNELS.slice(0, 3)
const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const weekKey = (channel, day) => `${channel}|${mondayOf(day)}`

const KEYS = {
  channel: (r) => r.channel,
  program: (r) => r.programId || '',
  campaign: (r) => (r.adCampaign ? norm(r.adCampaign) : ''),
  ad: (r) => (r.adCampaign || r.adName ? `${norm(r.adCampaign)}|${norm(r.adName)}` : ''),
}
const total = (leads, spend, covered) => {
  const amount = spend.reduce((n, s) => n + s.amount, 0), counted = leads.filter((l) => covered.has(weekKey(l.channel, l.enquiryDate)))
  const paid = counted.filter(isEnrolled).length
  return {
    leads: leads.length, paid: leads.filter(isEnrolled).length, open: leads.filter((l) => l.status === 'New').length, spend: amount, reported: spend.reduce((n, s) => n + s.results, 0),
    counted: counted.length, perLead: amount && counted.length ? amount / counted.length : null, perPaid: amount && paid ? amount / paid : null,
  }
}

/** Leads, spend and cost from Monday `from` up to (not including) Monday `to`; no `from` means everything. by: channel, program, campaign or ad. */
export function leadCosts({ leads, adSpend, from = '', to = '9999', programId = '', by = 'channel' }) {
  const spendAll = adSpend.filter((s) => s.weekStart >= from && s.weekStart < to)
  const covered = new Set(spendAll.map((s) => `${s.channel}|${s.weekStart}`))
  const mine = (r) => !programId || r.programId === programId
  const spend = spendAll.filter(mine), rows = leads.filter((l) => l.enquiryDate && l.enquiryDate >= from && l.enquiryDate < to && mine(l))
  const groups = new Map()
  const put = (r, kind) => {
    const k = KEYS[by](r)
    if (!groups.has(k)) groups.set(k, { key: k, sample: r, leads: [], spend: [], none: [] })
    groups.get(k)[kind].push(r)
  }
  if (by === 'channel') LEAD_CHANNELS.forEach((c) => put({ channel: c }, 'none'))
  rows.forEach((l) => put(l, 'leads')); spend.forEach((s) => put(s, 'spend'))
  const missing = {}
  rows.filter((l) => PAID_CHANNELS.includes(l.channel) && !covered.has(weekKey(l.channel, l.enquiryDate))).forEach((l) => { const k = weekKey(l.channel, l.enquiryDate); missing[k] = (missing[k] || 0) + 1 })
  const paidLeads = rows.filter((l) => PAID_CHANNELS.includes(l.channel) || spend.some((s) => s.channel === l.channel))
  return {
    // The overall cost is for leads from channels that cost money; free ones are in the count but would hide what ads cost.
    all: { ...total(paidLeads, spend, covered), leads: rows.length, paid: rows.filter(isEnrolled).length },
    groups: [...groups.values()].map((g) => ({ key: g.key, sample: g.sample, ...total(g.leads, g.spend, covered) })).filter((g) => by === 'channel' || g.leads || g.spend).sort((a, b) => (by === 'channel' ? 0 : !a.key - !b.key || b.leads - a.leads || b.spend - a.spend)),
    missing: Object.entries(missing).map(([k, n]) => ({ channel: k.split('|')[0], week: k.split('|')[1], leads: n })).sort((a, b) => b.week.localeCompare(a.week)),
  }
}

/** One line per week, newest first. */
export function byWeek({ leads, adSpend, weeks, programId = '' }) {
  return weeks.map((w) => ({ week: w, ...leadCosts({ leads, adSpend, from: w, to: addDaysIso(w, 7), programId }).all }))
}

/** What a campaign has cost: its uploaded spend, or the amount typed on it until there is any. */
export const campaignSpent = (c, adSpend = []) => { const mine = adSpend.filter((s) => s.campaignId === c.id); return mine.length ? mine.reduce((n, s) => n + s.amount, 0) : c.spent }

// ---------- files ----------
/** Every tab of an .xlsx or .csv file: [{ name, rows }]. Google Ads saves its csv as UTF-16 with tabs between the columns. */
export async function readTabs(file) {
  if (/\.xlsx$/i.test(file.name)) {
    const { default: read } = await import('read-excel-file/browser')
    return (await read(file)).map((s) => ({ name: s.sheet, rows: s.data }))
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(bytes)
  const line = text.split('\n').slice(0, 5).join('')
  return [{ name: '', rows: (line.match(/\t/g) || []).length > (line.match(/,/g) || []).length ? text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t').map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"'))) : parseCsv(text) }]
}

const head = (v) => norm(v).replace(/[*:]/g, '')
const COL = {
  amount: /^(amount spent|cost|spend|spent|total spent|amount)( \(([a-z]{3})\))?$/, campaign: /^campaign( name)?$/, ad: /^ad( name)?$/, results: /^(results|leads|on-facebook leads|leads \(form\)|conversions)$/,
  week: /^(week|week starting)$/, day: /^(day|date)$/, start: /^reporting starts$/, end: /^reporting ends$/, currency: /^currency( code)?$/, kind: /^result (indicator|type)$/,
}
const number = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0)
const cellDay = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : parseDate(v))

/**
 * An export from Meta Ads Manager or Google Ads. week: the Monday to use when the file has no dates.
 * Returns { rows: [{ weekStart, adCampaign, adName, amount, results, whatsapp }], dated, error }.
 */
export function parseSpend(table, week) {
  const h = table.slice(0, 15).findIndex((r) => r.some((c) => COL.amount.test(head(c))) && r.some((c) => COL.campaign.test(head(c))))
  if (h < 0) return { error: 'I could not find the columns “Campaign name” and “Amount spent” (Meta) or “Campaign” and “Cost” (Google Ads) in this file.' }
  const heads = table[h].map(head), at = Object.fromEntries(Object.entries(COL).map(([k, re]) => [k, heads.findIndex((x) => re.test(x))]))
  const get = (r, k) => (at[k] < 0 ? '' : r[at[k]])
  const inHeader = heads[at.amount].match(COL.amount)[3], body = table.slice(h + 1)
  const currency = [inHeader, ...body.map((r) => norm(get(r, 'currency')))].find((c) => c && /^[a-z]{3}$/.test(c))
  if (currency && currency !== 'aed') return { error: `This file is in ${currency.toUpperCase()}. WorkHub counts in AED, so change the amounts to AED first.` }
  const out = new Map(); let long = false, dated = false
  for (const r of body) {
    const adCampaign = String(get(r, 'campaign') ?? '').trim(), amount = number(get(r, 'amount'))
    // Both platforms add lines with totals.
    if (!adCampaign || adCampaign === '--' || r.some((c) => /^total\b/i.test(String(c ?? '').trim()))) continue
    const start = cellDay(get(r, 'day')) || cellDay(get(r, 'week')) || cellDay(get(r, 'start')), end = !cellDay(get(r, 'day')) && !cellDay(get(r, 'week')) && cellDay(get(r, 'end'))
    if (start) dated = true
    if (start && end && end > addDaysIso(start, 6)) long = true
    const results = Math.round(number(get(r, 'results')))
    if (!amount && !results) continue
    const weekStart = mondayOf(start || week), adName = String(get(r, 'ad') ?? '').trim(), k = [weekStart, norm(adCampaign), norm(adName)].join('|')
    const x = out.get(k) ?? { weekStart, adCampaign, adName, amount: 0, results: 0, whatsapp: /whatsapp|\bwa\b/i.test(adCampaign) || /messaging|whatsapp/i.test(String(get(r, 'kind') ?? '')) }
    x.amount += amount; x.results += results; out.set(k, x)
  }
  if (long) return { error: 'This file covers more than one week in a single line. Export one week at a time, or add the breakdown By time, Week and export again.' }
  if (!out.size) return { error: 'There is no spend in this file.' }
  return { rows: [...out.values()].map((x) => ({ ...x, amount: Math.round(x.amount * 100) / 100 })), dated }
}

/** The program, WorkHub campaign and channel that go with an ad campaign: as it was saved last time, else what its leads say. */
export function guessFor(adCampaign, { leads, adSpend }) {
  const same = (r) => norm(r.adCampaign) === norm(adCampaign)
  const before = adSpend.filter(same).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0]
  if (before) return { channel: before.channel, programId: before.programId, campaignId: before.campaignId, known: true }
  const mine = leads.filter(same), most = (k) => { const n = {}; mine.forEach((l) => { if (l[k]) n[l[k]] = (n[l[k]] || 0) + 1 }); return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '' }
  return { channel: most('channel'), programId: most('programId'), campaignId: most('campaignId'), known: mine.length > 0 }
}

// ---------- demo ----------
const SOURCE = { 'Meta WhatsApp': 'WhatsApp', 'Google Ads': 'Google Ads', Websites: 'Website', Others: 'Other' }
export const sourceOf = (channel, platform) => SOURCE[channel] ?? (/^f/i.test(platform || '') ? 'Facebook' : 'Instagram')
// The live database does these in wh_import_leads and wh_save_ad_spend.
export function demoImport(db, sheetId, rows, uid) {
  const s = db.leadSheets.find((x) => x.id === sheetId), seen = new Set(db.leads.map((l) => l.externalId).filter(Boolean)), at = new Date().toISOString()
  const fresh = rows.filter((r) => r.date >= s.since && !seen.has(r.external_id) && seen.add(r.external_id)).map((r) => ({
    id: uid(), externalId: r.external_id, enquiryDate: r.date, parentName: r.parent_name || r.email || r.phone, studentName: r.student_name, grade: r.grade, phone: r.phone, email: r.email, programId: s.programId, campaignId: s.campaignId, ownerId: s.ownerId,
    source: sourceOf(s.channel, r.platform), channel: s.channel, sheetId, adCampaign: r.ad_campaign, adsetName: r.adset_name, adName: r.ad_name, platform: r.platform, details: r.details, status: 'New', nextFollowUp: at.slice(0, 10), trialDate: '', closedDate: '', fee: '', reasonLost: '', notes: '', firstContactAt: '', unpaidSince: '', createdAt: at }))
  return [{ ...db, leads: [...db.leads, ...fresh], leadSheets: db.leadSheets.map((x) => (x.id === sheetId ? { ...x, lastSyncedAt: at, rowsRead: rows.length } : x)) }, { added: fresh.length, matched: 0, known: rows.filter((r) => r.date >= s.since).length - fresh.length }]
}
export function demoSpend(db, rows, uid) {
  const family = (c) => c.split(' ')[0]
  const gone = (o) => rows.some((x) => o.weekStart === x.weekStart && o.adCampaign === x.adCampaign && (o.adCampaign ? family(o.channel) === family(x.channel) : o.channel === x.channel && o.programId === x.programId))
  return { ...db, adSpend: [...db.adSpend.filter((o) => !gone(o)), ...rows.map((r) => ({ ...r, id: uid(), createdAt: new Date().toISOString() }))] }
}
