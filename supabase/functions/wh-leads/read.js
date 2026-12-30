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
  // Switched off in the project, or an Excel file, which only Drive can open.
  if (/disabled|not been used/i.test(why) || (r.status === 400 && /not supported/i.test(why))) throw new Off(why)
  if (r.status === 404 || (r.status === 403 && !/scope|insufficient|disabled|not been used|quota|rate/i.test(why))) throw new Say(`${email || 'Your Google account'} can't open this sheet. Share it with that address in Google Sheets, then try again.`)
  if (/scope|insufficient/i.test(why)) throw new Say('Google has not allowed WorkHub to read your sheets yet. Press Connect Google and tick every box.')
  if (r.status === 400 && /parse range/i.test(why)) throw new Say('That tab is no longer in the sheet. Connect the sheet again and choose the tab.')
  if (r.status === 429) throw new Say('Google is busy. Try again in a minute.')
  console.error('sheets', r.status, why)
  throw new Say('Google could not open the sheet. Try again in a few minutes.')
}

// Google Drive needs no extra switch in the Google Cloud project, so sheets are read through it whenever the Sheets API is off there.
const DRIVE = 'https://www.googleapis.com/drive/v3/files', SHEET = 'application/vnd.google-apps.spreadsheet', XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
async function drive(fetch, token, path, email) {
  const r = await fetch(`${DRIVE}${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (r.ok) return r
  const why = (await r.json().catch(() => ({})))?.error?.message ?? ''
  if (/too large|size limit/i.test(why)) throw new Say('This spreadsheet is too large for Google to hand over (10 MB). Move the leads to a smaller one.')
  if (r.status === 429 || /rate|quota/i.test(why)) throw new Say('Google is busy. Try again in a minute.')
  if (r.status === 401 || /scope|insufficient auth/i.test(why)) throw new Say('Google has not allowed WorkHub to read your sheets yet. Press Connect Google and tick every box.')
  if (r.status === 404 || r.status === 403) throw new Say(`${email || 'Your Google account'} can't open this sheet. Share it with that address in Google Sheets, then try again.`)
  console.error('drive', r.status, why)
  throw new Say('Google could not open the sheet. Try again in a few minutes.')
}
/** The spreadsheets a person can open, newest first, for picking one by name. */
export async function findSheets(text, { fetch, token, email }) {
  const name = String(text ?? '').trim().slice(0, 100).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const q = [`(mimeType='${SHEET}' or mimeType='${XLSX}')`, 'trashed=false', name && `name contains '${name}'`].filter(Boolean).join(' and ')
  const r = await drive(fetch, token, `?${new URLSearchParams({ q, pageSize: '30', orderBy: 'modifiedTime desc', fields: 'files(id,name,modifiedTime,owners(displayName,me))', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', corpora: 'allDrives' })}`, email)
  return ((await r.json()).files ?? []).map((f) => ({ id: f.id, name: f.name, modified: f.modifiedTime ?? '', owner: f.owners?.[0]?.me ? '' : f.owners?.[0]?.displayName ?? '' }))
}
async function driveTab({ id, gid, tab, unless }, { fetch, token, email, xlsx }) {
  const info = await (await drive(fetch, token, `/${id}?fields=name,mimeType,modifiedTime&supportsAllDrives=true`, email)).json()
  if (![SHEET, XLSX].includes(info.mimeType)) throw new Say('This is not a Google Sheet or an Excel file (.xlsx).')
  if (unless && info.modifiedTime && Date.parse(info.modifiedTime) < unless) return { same: true }
  const file = await drive(fetch, token, info.mimeType === SHEET ? `/${id}/export?mimeType=${encodeURIComponent(XLSX)}` : `/${id}?alt=media&supportsAllDrives=true`, email)
  const all = await xlsx(await file.arrayBuffer())
  const on = tab ? all.find((t) => t.sheet === tab) ?? all.find((t) => alike(t.sheet, tab)) : all.find((t) => headerAt(t.data) >= 0) ?? all[0]
  if (!on) throw new Say('That tab is no longer in the sheet. Connect the sheet again and choose the tab.')
  // The numbers in a link that stand for a tab are not in the file, so the person is asked to look.
  return { name: info.name ?? '', tabs: all.map((t) => ({ title: t.sheet, gid: '' })), tab: on.sheet, gid: '', rows: on.data, guess: !tab && !!gid && all.length > 1 }
}
// An Excel file shortens tab names to 31 characters and leaves out some signs.
const plain = (v) => String(v).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const alike = (a, b) => { const x = plain(a), y = plain(b), n = Math.min(x.length, y.length); return n > 0 && (x === y || (n >= 15 && x.slice(0, n) === y.slice(0, n))) }
class Off extends Error {} // the Sheets API is not switched on

/** { id, gid, tab } -> { name, tabs, tab, gid, rows }. unless: a time; { same: true } comes back when nothing changed since then. */
export async function readTab({ id, gid = '', tab = '', unless = 0 }, { fetch, token = '', email = '', xlsx }) {
  if (token) {
    try {
      const info = await api(fetch, token, `${id}?fields=properties.title,sheets.properties(title,sheetId)`, email)
      const tabs = (info.sheets ?? []).map((s) => ({ title: s.properties.title, gid: String(s.properties.sheetId) }))
      // The gid stays the same when someone renames the tab.
      const on = tabs.find((t) => gid && t.gid === gid) ?? tabs.find((t) => t.title === tab) ?? (tab ? tabs.find((t) => alike(t.title, tab)) : null) ?? (gid || tab ? null : tabs[0])
      if (!on) throw new Say('That tab is no longer in the sheet. Connect the sheet again and choose the tab.')
      const data = await api(fetch, token, `${id}/values/${encodeURIComponent(`'${on.title.replace(/'/g, "''")}'`)}`, email)
      return { name: info.properties?.title ?? '', tabs, tab: on.title, gid: on.gid, rows: data.values ?? [] }
    } catch (e) {
      if (!(e instanceof Off) || !xlsx) throw e instanceof Off ? new Say('Google could not open the sheet. Try again in a few minutes.') : e
      return driveTab({ id, gid, tab, unless }, { fetch, token, email, xlsx })
    }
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
export async function syncSheet(sheet, { fetch, token, email, xlsx, save, fail, same, read = readTab }) {
  try {
    // With same(), a sheet that nobody touched since the last look is not read again. Two minutes of room for a change during that look.
    const unless = same && !sheet.last_error && sheet.last_synced_at ? Date.parse(sheet.last_synced_at) - 120_000 : 0
    const found = await read({ id: sheet.spreadsheet_id, gid: sheet.gid, tab: sheet.tab, unless }, { fetch, token, email, xlsx }), { rows } = found
    if (found.same) { await same(); return { id: sheet.id, added: 0, matched: 0, known: 0 } }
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
