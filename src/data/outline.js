// A to-do list is a page of lines. Each line has a level; the lines right below it with a deeper level belong to it.
// Every function takes the lines and gives back new ones, so changes can be undone.
import { nextDue } from './todos'

export const MAX_LEVEL = 6
export const newLine = (text = '', level = 0, extra = {}) => ({ id: crypto.randomUUID?.() ?? Math.random().toString(36).slice(2), text, level, doneAt: '', due: '', repeat: '', mark: false, ...extra })

/** No line may sit more than one level below the line above it. */
export const tidy = (lines) => {
  let above = -1
  return lines.map((l) => {
    const level = Math.max(0, Math.min(l.level, above + 1, MAX_LEVEL)); above = level
    return level === l.level ? l : { ...l, level }
  })
}
/** Lines as the database may give them back, in one fixed shape. */
export const cleanLines = (rows) => (Array.isArray(rows) ? tidy(rows.map((r) => ({
  id: String(r.id), text: String(r.text ?? ''), level: Number(r.level) || 0, doneAt: r.doneAt || '', due: r.due || '', repeat: r.repeat || '', mark: !!r.mark }))) : [])

/** Index just past line i and everything under it. */
export const endOf = (lines, i) => { let e = i + 1; while (e < lines.length && lines[e].level > lines[i].level) e++; return e }
export const isLeaf = (lines, i) => endOf(lines, i) === i + 1
const parentOf = (lines, i) => { for (let p = i - 1; p >= 0; p--) if (lines[p].level < lines[i].level) return p; return -1 }
/** The headings a line sits under, outermost first. */
export const pathOf = (lines, i) => { const out = []; for (let p = parentOf(lines, i); p >= 0; p = parentOf(lines, p)) out.unshift(lines[p].text); return out.filter(Boolean) }

export const patch = (lines, i, p) => lines.map((l, k) => (k === i ? { ...l, ...p } : l))
export const canIndent = (lines, i) => i > 0 && lines[i].level <= lines[i - 1].level && lines[i].level < MAX_LEVEL
export const shift = (lines, i, by) => {
  if (by > 0 ? !canIndent(lines, i) : !lines[i].level) return lines
  const e = endOf(lines, i)
  return tidy(lines.map((l, k) => (k >= i && k < e ? { ...l, level: l.level + by } : l)))
}
/** Swap a line, with what is under it, with its neighbour on the same level. */
export const move = (lines, i, by) => {
  const e = endOf(lines, i), part = lines.slice(i, e)
  if (by < 0) {
    let p = i - 1; while (p >= 0 && lines[p].level > lines[i].level) p--
    if (p < 0 || lines[p].level < lines[i].level) return lines
    return [...lines.slice(0, p), ...part, ...lines.slice(p, i), ...lines.slice(e)]
  }
  if (e >= lines.length || lines[e].level < lines[i].level) return lines
  const n = endOf(lines, e)
  return [...lines.slice(0, i), ...lines.slice(e, n), ...part, ...lines.slice(n)]
}
export const remove = (lines, i, whole) => tidy([...lines.slice(0, i), ...lines.slice(whole ? endOf(lines, i) : i + 1)])

/** Tick or untick. Ticking a heading ticks what is under it; a repeating line leaves its next turn below. */
export const tick = (lines, i, today) => {
  const e = endOf(lines, i), line = lines[i]
  if (line.doneAt) {
    const open = new Set([i]); for (let p = parentOf(lines, i); p >= 0; p = parentOf(lines, p)) open.add(p)
    return lines.map((l, k) => (open.has(k) ? { ...l, doneAt: '' } : l))
  }
  const now = new Date().toISOString()
  const next = lines.map((l, k) => (k >= i && k < e && !l.doneAt ? { ...l, doneAt: now, ...(k === i && { repeat: '' }) } : l))
  if (!line.repeat) return next
  const again = lines.slice(i, e).map((l, k) => ({ ...newLine(l.text, l.level), mark: l.mark, ...(k === 0 && { due: nextDue(l.due, l.repeat, today), repeat: l.repeat }) }))
  return [...next.slice(0, e), ...again, ...next.slice(e)]
}

const real = (lines) => lines.map((l, i) => i).filter((i) => lines[i].text.trim() && isLeaf(lines, i))
/** How many of the lowest-level lines are done. Headings don't count. */
export const progress = (lines) => { const all = real(lines); return { total: all.length, done: all.filter((i) => lines[i].doneAt).length } }

/** What isn't finished (with its headings), and what stays behind. */
export const splitOpen = (lines) => {
  const go = new Set()
  real(lines).forEach((i) => { if (!lines[i].doneAt) for (let p = i; p >= 0; p = parentOf(lines, p)) go.add(p) })
  const stays = lines.map((l, i) => i).filter((i) => {
    if (!go.has(i)) return lines[i].text.trim()
    return lines.slice(i + 1, endOf(lines, i)).some((l, k) => l.text.trim() && !go.has(i + 1 + k)) // a heading with finished work under it
  })
  return { open: tidy([...go].sort((a, b) => a - b).map((i) => ({ ...lines[i], id: newLine().id, doneAt: '' }))), rest: tidy(stays.map((i) => lines[i])) }
}

const BULLET = /^(?:[-*•◦▪–]\s+)?(?:\[( |x|X)?\]\s*|([☐☑☒✓✔])\s*)?(?:\d+[.)]\s+)?/
/** Pasted text or a copied list (from another notes app, a document, a chat) as lines with the same steps. */
export const readPaste = (html, text) => {
  let rows = []
  if (/<li[\s>]/i.test(html || '')) {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    doc.querySelectorAll('li, h1, h2, h3, p, div').forEach((el) => {
      const inList = el.closest('li')
      if (el.tagName !== 'LI' && (inList || el.querySelector('li, p, div, h1, h2, h3'))) return
      const own = el.cloneNode(true); own.querySelectorAll('ul, ol, li').forEach((x) => x.remove())
      const words = own.textContent.replace(/\s+/g, ' ').trim()
      let depth = 0; for (let p = el.parentElement; p; p = p.parentElement) if (/^(UL|OL)$/.test(p.tagName)) depth++
      const box = el.tagName === 'LI' && (el.getAttribute('aria-checked') ?? el.getAttribute('data-checked') ?? (own.querySelector('input[type=checkbox][checked]') ? 'true' : ''))
      if (words) rows.push({ words, depth: Math.max(0, depth - 1), done: box === 'true' })
    })
  }
  if (!rows.length) {
    const steps = [] // the indents seen so far on the way down
    text.split(/\r?\n/).forEach((raw) => {
      const words = raw.trim(); if (!words) return
      const pad = raw.replace(/\t/g, '    ').match(/^\s*/)[0].length
      while (steps.length && steps.at(-1) >= pad) steps.pop()
      steps.push(pad)
      const m = words.match(BULLET)
      rows.push({ words: words.slice(m[0].length).trim(), depth: steps.length - 1, done: /x/i.test(m[1] || '') || /[☑☒✓✔]/.test(m[2] || '') })
    })
    rows = rows.filter((r) => r.words)
  }
  return rows.slice(0, 500).map((r) => ({ text: r.words.slice(0, 500), level: r.depth, done: r.done }))
}
