// Turns the rows of a lead sheet into leads. Used by the wh-leads function and by the browser (for uploaded files), so both read a sheet the same way.
export const FIELDS = [
  ['name', 'Parent name'], ['first_name', 'First name'], ['last_name', 'Last name'], ['student', 'Student name'], ['grade', 'Grade or age'], ['phone', 'Phone'], ['email', 'Email'],
  ['date', 'Date of the enquiry'], ['campaign', 'Ad campaign'], ['adset', 'Ad set'], ['ad', 'Ad'], ['platform', 'Instagram or Facebook'], ['id', 'Lead ID'],
]
const NAMES = {
  name: ['full_name', 'parent_name', 'parents_name', 'guardian_name', 'name', 'your_name', 'contact_name'],
  first_name: ['first_name'], last_name: ['last_name'],
  student: ['student_name', 'students_name', 'child_name', 'childs_name', 'name_of_the_child', 'name_of_child'],
  grade: ['grade', 'age', 'grade_or_age', 'student_grade', 'child_age', 'childs_age'],
  phone: ['phone_number', 'phone', 'mobile', 'mobile_number', 'whatsapp_number', 'whatsapp', 'contact_number', 'contact'],
  email: ['email', 'email_address', 'e_mail'],
  date: ['created_time', 'timestamp', 'submitted_at', 'submission_date', 'submission_time', 'created_at', 'enquiry_date', 'date'],
  campaign: ['campaign_name', 'campaign', 'utm_campaign'], adset: ['adset_name', 'ad_set_name', 'ad_group', 'ad_group_name'], ad: ['ad_name', 'ad', 'creative', 'utm_content'],
  platform: ['platform'], id: ['id', 'lead_id'],
}
const LIKE = { grade: /(^|_)(age|grade)(_|$)|how_old/, student: /(child|student)s?_(full_)?name/ }
const key = (h) => String(h ?? '').trim().toLowerCase().replace(/['’?*:().]/g, '').replace(/[\s/-]+/g, '_').replace(/^_+|_+$/g, '')
// A date cell of an Excel file holds the time as it is written in the sheet, so it is not moved to another time zone.
const text = (v) => (v instanceof Date ? v.toISOString().slice(0, 19) : String(v ?? '').trim())

/** The row with the column names: the first of the top ten that has a phone, email or date column. */
export function headerAt(rows) {
  return rows.slice(0, 10).findIndex((r) => { const k = (r || []).map(key); return ['phone', 'email', 'date'].filter((f) => NAMES[f].some((n) => k.includes(n))).length > 0 && k.filter(Boolean).length > 1 })
}

export function detectMapping(headers) {
  const keys = headers.map(key), map = {}, used = new Set()
  const take = (f, i) => { if (i >= 0 && !used.has(i)) { map[f] = String(headers[i]).trim(); used.add(i) } }
  for (const [f] of FIELDS) for (const n of NAMES[f]) { if (map[f]) break; take(f, keys.indexOf(n)) }
  for (const [f, re] of Object.entries(LIKE)) if (!map[f]) take(f, keys.findIndex((k, i) => !used.has(i) && re.test(k)))
  if (map.name) { delete map.first_name; delete map.last_name }
  return map
}

const pad = (n) => String(n).padStart(2, '0')
const dubaiDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/
/** Sheets write 3/4/2026 both ways round. One date in the column with a number over 12 settles it; else the reading with no dates in the future. */
function dayFirst(values, today) {
  const all = values.map((v) => v.match(SLASH)).filter(Boolean)
  if (all.some((m) => m[1] > 12)) return true
  if (all.some((m) => m[2] > 12)) return false
  return !all.some((m) => `${m[3]}-${pad(m[2])}-${pad(m[1])}` > today)
}
function toDay(v, dmy) {
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(v)) { const d = new Date(v.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')); return Number.isNaN(d.getTime()) ? '' : dubaiDay(d) }
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (!m && (m = v.match(SLASH))) m = dmy ? [0, m[3], m[2], m[1]] : [0, m[3], m[1], m[2]]
  if (!m) { const d = new Date(v); return Number.isNaN(d.getTime()) || !/\d{4}/.test(v) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
  const [, y, mo, d] = m
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(mo)}-${pad(d)}` : ''
}
const digits = (v) => v.replace(/\D/g, '')
async function hash(v) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40)
}

/**
 * rows: the whole tab, column names included. mapping: { field: header }.
 * Returns { leads, tests, empty }: test leads made in Meta and rows without a name, phone or email are left out.
 */
export async function toLeads(rows, mapping) {
  const h = headerAt(rows)
  if (h < 0) return { leads: [], tests: 0, empty: 0, headers: [] }
  const headers = rows[h].map((x) => text(x)), today = dubaiDay(new Date())
  const at = (f) => (mapping[f] ? headers.indexOf(mapping[f]) : -1)
  const body = rows.slice(h + 1).map((r) => headers.map((_, i) => text(r?.[i]))).filter((r) => r.some(Boolean))
  const dmy = at('date') < 0 || dayFirst(body.map((r) => r[at('date')]), today)
  const used = new Set(Object.values(mapping)), form = headers.map(key).join('|')
  const leads = []; let tests = 0, empty = 0
  for (const r of body) {
    const get = (f) => (at(f) < 0 ? '' : r[at(f)])
    if (r.some((c) => /^<test lead/i.test(c)) || /^test@(fb|meta)\.com$/i.test(get('email'))) { tests++; continue }
    const name = get('name') || [get('first_name'), get('last_name')].filter(Boolean).join(' ')
    const phone = get('phone').replace(/^p:\s*/i, ''), email = get('email')
    if (!name && !phone && !email) { empty++; continue }
    const date = toDay(get('date'), dmy), id = get('id')
    const person = [date, digits(phone).slice(-9), email.toLowerCase(), name.toLowerCase()]
    leads.push({
      // Meta's own lead number is the same in every sheet. Without one: this person, on this day, on this form. Notes added to the row later don't matter.
      external_id: /\d{10,}/.test(id) ? id.slice(0, 200) : `row:${await hash(JSON.stringify([form, ...person, get('student').toLowerCase()]))}`,
      date: date && date <= today ? date : today, parent_name: name.slice(0, 200), student_name: get('student').slice(0, 200), grade: get('grade').replace(/_/g, ' ').slice(0, 60), phone: phone.slice(0, 40), email: email.slice(0, 200),
      ad_campaign: get('campaign').slice(0, 300), adset_name: get('adset').slice(0, 300), ad_name: get('ad').slice(0, 300), platform: get('platform').slice(0, 30),
      details: Object.fromEntries(headers.map((x, i) => [x, r[i]]).filter(([x, v]) => x && v && !used.has(x) && !/^(ad|adset|campaign|form)_id$/.test(key(x))).map(([x, v]) => [x.slice(0, 200), v.slice(0, 1000)])),
    })
  }
  return { leads, tests, empty, headers }
}
