// Cells to and from Excel and Google Sheets: tabs between columns, line breaks between rows, quotes around cells that hold either.
export function parseCells(text) {
  const rows = [[]]; let cell = '', q = false, start = true
  const s = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c }
    else if (c === '"' && start) { q = true; start = false }
    else if (c === '\t' || c === '\n') { rows.at(-1).push(cell); cell = ''; start = true; if (c === '\n') rows.push([]) }
    else { cell += c; start = false }
  }
  rows.at(-1).push(cell)
  return rows.map((r) => r.map((v) => v.replace(/^'(?=[=@])/, '')))
}
// Leads are typed by strangers in ad forms: text that starts like a formula must not run in someone's Excel.
const safe = (v) => (/^[=@]/.test(v) ? `'${v}` : v)
const quote = (v) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
export const toCells = (rows) => rows.map((r) => r.map((v) => quote(safe(String(v ?? '')))).join('\t')).join('\n')
const esc = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** The same cells as a table, marked as text so Excel keeps the + of a phone number. */
export const toTable = (rows) => `<table>${rows.map((r) => `<tr>${r.map((v) => `<td style="mso-number-format:'\\@'">${esc(safe(String(v ?? ''))).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('')}</table>`
