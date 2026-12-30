// Reads one tab of a Google Sheet, with a person's Google token, or without one when the sheet is open to anyone with the link.
import { headerAt, toLeads } from './rows.js'
export class Say extends Error {} // a message meant for the person

export function linkOf(url) {
  const m = String(url ?? '').match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/)
  if (!m) throw new Say('Paste a Google Sheets link (https://docs.google.com/spreadsheets/d/…).')
  return { id: m[1], gid: String(url).match(/[#&?]gid=(\d+)/)?.[1] ?? '' }
}

function csv(text) {
  const rows = []; let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

async function api(fetch, token, path, email) {
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (r.ok) return r.json()
  const why = (await r.json().catch(() => ({})))?.error?.message ?? ''
  if (r.status === 404 || (r.status === 403 && !/scope|insufficient|disabled|not been used|quota|rate/i.test(why))) throw new Say(`${email || 'Your Google account'} can't open this sheet. Share it with that address in Google Sheets, then try again.`)
  if (/scope|insufficient/i.test(why)) throw new Say('Google has not allowed WorkHub to read your sheets yet. Press Connect Google and tick every box.')
  if (r.status === 400 && /parse range/i.test(why)) throw new Say('That tab is no longer in the sheet. Connect the sheet again and choose the tab.')
  if (r.status === 429) throw new Say('Google is busy. Try again in a minute.')
  console.error('sheets', r.status, why)
  throw new Say('Google could not open the sheet. Try again in a few minutes.')
}

/** { id, gid, tab } -> { name, tabs, tab, gid, rows } */
export async function readTab({ id, gid = '', tab = '' }, { fetch, token = '', email = '' }) {
  if (token) {
    const info = await api(fetch, token, `${id}?fields=properties.title,sheets.properties(title,sheetId)`, email)
    const tabs = (info.sheets ?? []).map((s) => ({ title: s.properties.title, gid: String(s.properties.sheetId) }))
    // The gid stays the same when someone renames the tab.
    const on = tabs.find((t) => gid && t.gid === gid) ?? tabs.find((t) => t.title === tab) ?? (gid || tab ? null : tabs[0])
    if (!on) throw new Say('That tab is no longer in the sheet. Connect the sheet again and choose the tab.')
    const data = await api(fetch, token, `${id}/values/${encodeURIComponent(`'${on.title.replace(/'/g, "''")}'`)}`, email)
    return { name: info.properties?.title ?? '', tabs, tab: on.title, gid: on.gid, rows: data.values ?? [] }
  }
  const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ''}`, { redirect: 'follow' })
  if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) throw new Say('This sheet is private, so it can’t be read by its link. Connect Google, or download the sheet (File, Download, Microsoft Excel) and upload the file.')
  const body = await r.text()
  if (body.length > 5_000_000) throw new Say('That tab is too large (over 5 MB).')
  const name = decodeURIComponent((r.headers.get('content-disposition') ?? '').match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? '').replace(/\.csv$/, '')
  const cut = name.lastIndexOf(' - ')
  return { name: cut > 0 ? name.slice(0, cut) : name, tabs: [], tab: cut > 0 ? name.slice(cut + 3) : '', gid, rows: csv(body) }
}

/** Reads one connected sheet and hands its rows to save(). Says what went wrong instead of throwing, so one broken sheet doesn't stop the others. */
export async function syncSheet(sheet, { fetch, token, email, save, fail, read = readTab }) {
  try {
    const { rows } = await read({ id: sheet.spreadsheet_id, gid: sheet.gid, tab: sheet.tab }, { fetch, token, email })
    const h = headerAt(rows)
    if (h < 0) throw new Say('The column names are gone from the top of this tab.')
    const heads = rows[h].map((x) => String(x).trim()), lost = ['phone', 'email', 'name'].filter((f) => sheet.mapping[f] && !heads.includes(sheet.mapping[f])).map((f) => sheet.mapping[f])
    if (lost.length) throw new Say(`The column “${lost[0]}” was renamed or removed. Open this sheet here and choose the columns again.`)
    const { leads } = await toLeads(rows, sheet.mapping)
    return { id: sheet.id, ...await save(leads) }
  } catch (e) {
    if (!(e instanceof Say)) console.error('sheet sync', sheet.id, e)
    const error = e instanceof Say ? e.message : 'The sheet could not be read. WorkHub will try again.'
    await fail(error)
    return { id: sheet.id, error }
  }
}
