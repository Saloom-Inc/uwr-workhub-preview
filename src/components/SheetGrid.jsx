// A table that works like Excel: select a block, copy and paste it (also to and from Excel or Google Sheets), drag the corner to copy, undo.
// Only the rows on screen are drawn, so thousands stay quick.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Columns3, ExternalLink, Eye, EyeOff, Plus, Redo2, Trash2, Undo2 } from 'lucide-react'
import { parseDate } from '../data/csv'
import { parseCells, toCells, toTable } from '../data/clipboard'
import { fmtDay, today } from '../data/dates'

const ROW = 34, NUM = 52, HEAD = 52, MAX = 2000
const NEW = 'new:'
const letter = (i) => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))
const between = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const optionsOf = (c) => c.options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
const keep = (key) => { try { return JSON.parse(localStorage.getItem(key)) || [] } catch { return [] } }
const blankish = (v) => v === undefined || v === null || v === ''

/** What a cell says as text, for copying and for finding it again when pasted. */
const asText = (c, v) => (blankish(v) ? '' : c.type === 'select' ? optionsOf(c).find((o) => o.value === v)?.label ?? '' : String(v))
/** Text into a cell's value, or why it doesn't fit. */
function read(c, text) {
  const t = String(text ?? '').trim()
  if (!t) return c.required || (c.type === 'select' && !c.allowEmpty) ? { why: `${c.label} can’t be empty` } : { value: '' }
  if (c.type === 'select') {
    const o = optionsOf(c).find((x) => x.label.toLowerCase() === t.toLowerCase() || x.value === t)
    return o ? { value: o.value } : { why: `“${t.slice(0, 40)}” is not in the ${c.label} list` }
  }
  if (c.type === 'date') {
    const year = today().slice(0, 4), d = parseDate(/^\d{1,2}[/.-]\d{1,2}$/.test(t) ? `${t}/${year}` : /^[a-z]+ \d{1,2}$|^\d{1,2} [a-z]+$/i.test(t) ? `${t} ${year}` : t)
    return d ? { value: d } : { why: `“${t.slice(0, 40)}” is not a date` }
  }
  if (c.type === 'number') { const n = Number(t.replace(/aed|,|\s/gi, '')); return Number.isFinite(n) && n >= 0 ? { value: n } : { why: `“${t.slice(0, 40)}” is not a number` } }
  return { value: c.lines ? String(text).trim() : t.replace(/\n/g, ' ') }
}

/**
 * columns: [{ key, label, width, type: text|select|date|number, options, allowEmpty, required, readOnly, get?(row), show?(value,row) }]. The first one stays in view.
 * onEdit([{ row, patch }]) and onAdd([patch]) may return a sentence to show. blank: how many empty rows wait at the bottom.
 */
export default function SheetGrid({ name, label, columns: allColumns, rows: allRows, blank = 0, canEdit = () => true, onEdit, onAdd, onOpen, onDelete, rowName = 'row' }) {
  const box = useRef(null), catcher = useRef(null), drag = useRef(null), leaving = useRef(false), done = useRef(false)
  const [sel, setSel] = useState(null) // { a: { id, c }, f: { id, c } }: the active cell and the opposite corner
  const [edit, setEdit] = useState(null) // { id, c, text, pick }
  const [fill, setFill] = useState(null) // row and column numbers the corner is dragged to
  const [drafts, showDrafts] = useState({}), typed = useRef({}) // typed: the same new rows, up to date within one key press
  const setDrafts = (f) => { typed.current = f(typed.current); showDrafts(typed.current) }
  const [note, setNote] = useState('')
  const [past, setPast] = useState([]), [future, setFuture] = useState([])
  const [view, setView] = useState({ top: 0, high: 24 })
  const [widths, setWidths] = useState(() => { try { return JSON.parse(localStorage.getItem(`wh-widths-${name}`)) || {} } catch { return {} } })
  const [removing, setRemoving] = useState(false)
  // Hidden columns and rows, remembered in this browser. What is hidden is never copied, filled or cleared by accident.
  const [noCols, setNoCols] = useState(() => keep(`wh-hide-cols-${name}`)), [noRows, setNoRows] = useState(() => keep(`wh-hide-rows-${name}`))
  const [menu, setMenu] = useState(null) // where the right-click menu is
  const columns = allColumns.filter((c, i) => i === 0 || !noCols.includes(c.key)), offRow = useMemo(() => new Set(noRows), [noRows])
  const rows = useMemo(() => (offRow.size ? allRows.filter((x) => !offRow.has(x.id)) : allRows), [allRows, offRow])
  // Letters and numbers stay those of the full table, so a gap shows that something is hidden.
  const letterOf = (c) => letter(allColumns.indexOf(columns[c])), place = useMemo(() => new Map(allRows.map((x, i) => [x.id, i + 1])), [allRows])
  const numberOf = (id) => place.get(id) ?? allRows.length + Number(id.replace(/\D/g, '')) + 1
  const gone = allRows.length - rows.length

  const ids = useMemo(() => [...rows.map((r) => r.id), ...Array.from({ length: onAdd ? blank : 0 }, (_, i) => NEW + i)], [rows, blank, onAdd])
  const at = useMemo(() => new Map(ids.map((id, i) => [id, i])), [ids])
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])
  const wide = columns.map((c) => widths[c.key] || c.width || 140)
  const left = wide.reduce((a, w) => [...a, a.at(-1) + w], [NUM])
  const isNew = (id) => id.startsWith(NEW)
  const colOf = (c) => (typeof c === 'number' ? columns[c] : c) // a column, or its place in the table
  const raw = (id, c) => { const col = colOf(c), row = byId.get(id); return isNew(id) ? drafts[id]?.[col.key] : row && (col.get ? col.get(row) : row[col.key]) }
  const textAt = (id, c) => asText(colOf(c), raw(id, c))
  const locked = (id, c) => colOf(c).readOnly || (isNew(id) ? !onAdd : !onEdit || !canEdit(byId.get(id)))

  const here = sel && at.has(sel.a.id) ? { r: at.get(sel.a.id), c: Math.min(sel.a.c, columns.length - 1) } : null
  const far = here && at.has(sel.f.id) ? { r: at.get(sel.f.id), c: Math.min(sel.f.c, columns.length - 1) } : here
  const range = here && { r1: Math.min(here.r, far.r), r2: Math.max(here.r, far.r), c1: Math.min(here.c, far.c), c2: Math.max(here.c, far.c) }
  const cellsIn = (g) => { const out = []; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) out.push([r, c]); return out }

  const grab = () => { const t = catcher.current; if (t) { t.value = ' '; t.focus({ preventScroll: true }); t.select() } }
  const reveal = (r, c) => {
    const b = box.current; if (!b) return
    const y = r * ROW, seen = b.clientHeight - HEAD
    if (y < b.scrollTop) b.scrollTop = y; else if (y + ROW > b.scrollTop + seen) b.scrollTop = y + ROW - seen
    if (c > 0) { const x = left[c] - left[1]; if (x < b.scrollLeft) b.scrollLeft = x; else if (left[c + 1] > b.scrollLeft + b.clientWidth) b.scrollLeft = left[c + 1] - b.clientWidth }
  }

  // ---------- saving ----------
  const say = (parts) => setNote(parts.filter(Boolean).join(' '))
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
  const send = async (changes) => (changes.length ? await onEdit(changes) : '')
  const addRows = async (patches) => (patches.length ? await onAdd(patches) : '')
  /** cells: [{ id, c, text }]. now: new rows are saved at once instead of when you leave them. */
  const write = async (cells, now) => {
    const byRow = new Map(), why = []; let shut = 0
    for (const { id, c, text } of cells) {
      if (!isNew(id) && !byId.has(id)) continue
      if (locked(id, c)) { if (String(text ?? '') !== textAt(id, c)) shut++; continue }
      const v = read(colOf(c), text)
      if (v.why) { if (!(isNew(id) && blankish(text))) why.push(v.why); continue }
      if (String(v.value) === String(raw(id, c) ?? '')) continue
      if (!byRow.has(id)) byRow.set(id, {})
      byRow.get(id)[colOf(c).key] = v.value
    }
    const changes = [], fresh = []
    byRow.forEach((patch, id) => { if (isNew(id)) fresh.push([id, patch]); else changes.push({ row: byId.get(id), patch }) })
    const bits = [why.length && `${plural(why.length, 'cell')} not changed: ${[...new Set(why)].slice(0, 2).join('; ')}.`, shut && `${plural(shut, 'cell')} can’t be changed here.`]
    say(bits)
    if (changes.length) { setPast((p) => [...p.slice(-49), changes.map(({ row, patch }) => ({ id: row.id, before: Object.fromEntries(Object.keys(patch).map((k) => [k, row[k] ?? ''])), after: patch }))]); setFuture([]) }
    if (fresh.length && !now) setDrafts((d) => ({ ...d, ...Object.fromEntries(fresh.map(([id, p]) => [id, { ...d[id], ...p }])) }))
    const told = await send(changes)
    const added = now ? await addRows(fresh.map(([id, p]) => ({ ...typed.current[id], ...p }))) : ''
    if (now && fresh.length) setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => !fresh.some(([x]) => x === id))))
    say([...bits, told, added])
  }
  const saveDraft = async (id) => {
    const d = typed.current[id]
    if (!d || !Object.values(d).some((v) => !blankish(v))) return
    const lack = allColumns.filter((c) => c.required && blankish(d[c.key]) && !c.preset)
    if (lack.length) { setNote(`The new ${rowName} is not saved yet: it needs ${lack.map((c) => c.label.toLowerCase()).join(' and ')}.`); return }
    setDrafts((x) => { const n = { ...x }; delete n[id]; return n })
    setNote(await addRows([d]) || '')
  }
  const undo = async (back) => {
    const from = back ? past : future, last = from.at(-1)
    if (!last || !onEdit) return
    ;(back ? setPast : setFuture)(from.slice(0, -1)); (back ? setFuture : setPast)((x) => [...x, last])
    const list = last.filter((x) => byId.has(x.id)).map((x) => ({ row: byId.get(x.id), patch: back ? x.before : x.after }))
    setNote(await send(list) || `${back ? 'Undid' : 'Did again'} ${plural(list.length, 'row')}.`)
  }

  // ---------- moving about ----------
  const go = (r, c, extend) => {
    const R = between(r, 0, ids.length - 1), C = between(c, 0, columns.length - 1), cell = { id: ids[R], c: C }
    if (!cell.id) return
    if (!extend && here && sel.a.id !== cell.id && typed.current[sel.a.id]) saveDraft(sel.a.id)
    setSel((s) => (extend && s ? { ...s, f: cell } : { a: cell, f: cell }))
    reveal(R, C)
  }
  const begin = (text, pick) => {
    if (!here) return
    if (locked(sel.a.id, here.c)) { setNote(columns[here.c].readOnly ? `${columns[here.c].label} comes from the lead sheet and can’t be changed here.` : 'You can’t change this row.'); return }
    done.current = false
    setEdit({ id: sel.a.id, c: here.c, text: text ?? textAt(sel.a.id, here.c), typed: text !== undefined, pick })
  }
  const finish = (text, move) => {
    if (done.current || !edit) return
    done.current = true
    const { id, c } = edit
    setEdit(null)
    if (text !== null && text !== textAt(id, c)) write([{ id, c, text }])
    if (move) go(at.get(id) + move[0], c + move[1])
    requestAnimationFrame(grab)
  }
  const copyFill = (to) => { // repeat the selected block over the rows and columns it was dragged across
    const g = range, h = g.r2 - g.r1 + 1, w = g.c2 - g.c1 + 1, mod = (n, m) => ((n % m) + m) % m
    const cells = cellsIn(to).filter(([r, c]) => r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2).map(([r, c]) => ({ id: ids[r], c, text: textAt(ids[g.r1 + mod(r - g.r1, h)], g.c1 + mod(c - g.c1, w)) }))
    if (cells.length) write(cells, true)
    setSel({ a: { id: ids[to.r1], c: to.c1 }, f: { id: ids[to.r2], c: to.c2 } })
  }
  // ---------- hiding ----------
  const store = (what, list) => { localStorage.setItem(`wh-hide-${what}-${name}`, JSON.stringify(list)); (what === 'cols' ? setNoCols : setNoRows)(list); setSel(null); setEdit(null); setMenu(null) }
  const hideCols = () => {
    const keys = columns.slice(range.c1, range.c2 + 1).map((c) => c.key), can = keys.filter((k) => k !== allColumns[0].key)
    if (!can.length) { setMenu(null); setNote(`${allColumns[0].label} always stays in view.`); return }
    store('cols', [...noCols, ...can]); setNote(`${plural(can.length, 'column')} hidden. Bring ${can.length === 1 ? 'it' : 'them'} back under Columns.`)
  }
  const hideRows = () => { const list = ids.slice(range.r1, range.r2 + 1).filter((id) => !isNew(id)); if (list.length) { store('rows', [...noRows.filter((id) => place.has(id)), ...list]); setNote(`${plural(list.length, 'row')} hidden. Nothing is deleted.`) } }
  const showRows = () => { store('rows', noRows.filter((id) => !place.has(id))); setNote('') }
  const rightClick = (e) => {
    if (e.target.closest('[data-editor]') || !ids.length) return
    e.preventDefault()
    const p = spot(e), R = p.r, C = Math.max(0, p.c), whole = p.head ? 'col' : p.c < 0 ? 'row' : ''
    if (p.bar) return
    const inIt = range && (p.head || (R >= range.r1 && R <= range.r2)) && (p.c < 0 || (C >= range.c1 && C <= range.c2))
    if (!inIt) setSel(whole === 'col' ? { a: { id: ids[0], c: C }, f: { id: ids[Math.max(0, rows.length - 1)], c: C } } : whole === 'row' ? { a: { id: ids[R], c: 0 }, f: { id: ids[R], c: columns.length - 1 } } : { a: { id: ids[R], c: C }, f: { id: ids[R], c: C } })
    const q = box.current.parentElement.getBoundingClientRect()
    setMenu({ x: between(e.clientX - q.left, 0, q.width - 210), y: e.clientY - q.top, whole })
  }

  const fillFrom = (down) => {
    if (!range) return
    const { r1, r2, c1, c2 } = range
    write(cellsIn(range).filter(([r, c]) => (down ? r > r1 : c > c1)).map(([r, c]) => ({ id: ids[r], c, text: textAt(ids[down ? r1 : r], down ? c : c1) })), r2 > r1 && c2 >= c1)
  }
  const clear = () => range && write(cellsIn(range).map(([r, c]) => ({ id: ids[r], c, text: '' })))

  const edge = (r, c, dr, dc) => { // Ctrl and an arrow: to the end of the filled cells
    const inside = (y, x) => y >= 0 && y < ids.length && x >= 0 && x < columns.length, full = (y, x) => inside(y, x) && textAt(ids[y], x) !== ''
    let y = r + dr, x = c + dc
    if (!inside(y, x)) return [r, c]
    const run = full(r, c) && full(y, x)
    while (inside(y + dr, x + dc) && (run ? full(y + dr, x + dc) : !full(y, x))) { y += dr; x += dc }
    return [y, x]
  }
  const keys = (e) => {
    if (!here) return
    const cmd = e.metaKey || e.ctrlKey, k = e.key, from = e.shiftKey ? far : here, step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k]
    const stop = () => { e.preventDefault(); e.stopPropagation() }
    if (k === 'Escape') { leaving.current = true; setNote('Press Tab to leave the table.'); return }
    if (k === 'Tab') { if (leaving.current) { leaving.current = false; return } stop(); go(here.r, here.c + (e.shiftKey ? -1 : 1)); return }
    leaving.current = false
    if (step && e.altKey && k === 'ArrowDown') { stop(); begin(undefined, true) }
    else if (step) { stop(); const [r, c] = cmd ? edge(from.r, from.c, ...step) : [from.r + step[0], from.c + step[1]]; go(r, c, e.shiftKey) }
    else if (cmd && !e.altKey) {
      const does = { a: () => setSel({ a: { id: ids[0], c: 0 }, f: { id: ids[Math.max(0, rows.length - 1)], c: columns.length - 1 } }), z: () => undo(!e.shiftKey), y: () => undo(false), d: () => fillFrom(true), r: () => fillFrom(false), Home: () => go(0, 0, e.shiftKey), End: () => go(Math.max(0, rows.length - 1), columns.length - 1, e.shiftKey) }[k.length === 1 ? k.toLowerCase() : k]
      if (does) { stop(); does() } else if (!/^[cvx]$/i.test(k)) return
      e.stopPropagation()
    }
    else if (k === 'Enter') { stop(); go(here.r + (e.shiftKey ? -1 : 1), here.c) }
    else if (k === 'F2') { stop(); begin() }
    else if (k === 'Delete' || k === 'Backspace') { stop(); clear() }
    else if (k === 'Home') { stop(); go(from.r, 0, e.shiftKey) }
    else if (k === 'End') { stop(); go(from.r, columns.length - 1, e.shiftKey) }
    else if (k === 'PageDown' || k === 'PageUp') { stop(); go(from.r + (k === 'PageDown' ? 1 : -1) * (view.high - 4), from.c, e.shiftKey) }
    else if (k.length === 1) e.stopPropagation() // a letter starts typing (see onInput) and is no page shortcut
  }

  // ---------- copy and paste ----------
  const copy = (e, cut) => {
    if (!range) return
    e.preventDefault()
    const block = Array.from({ length: range.r2 - range.r1 + 1 }, (_, i) => Array.from({ length: range.c2 - range.c1 + 1 }, (_, j) => textAt(ids[range.r1 + i], range.c1 + j)))
    e.clipboardData.setData('text/plain', toCells(block)); e.clipboardData.setData('text/html', toTable(block))
    setNote(`Copied ${plural(block.length * block[0].length, 'cell')}.`)
    if (cut) clear()
  }
  const paste = (e) => {
    if (!range) return
    e.preventDefault()
    let block = parseCells(e.clipboardData.getData('text/plain')); if (!block.length) return
    // With its headings on top, each column goes where it belongs, whatever the order.
    const heads = block[0].map((t) => allColumns.find((c) => c.label.toLowerCase() === t.trim().toLowerCase())), named = heads.filter(Boolean).length > 1
    if (named) block = block.slice(1)
    let extra = ''
    if (block.length > MAX) { block = block.slice(0, MAX); extra = `Only the first ${MAX} rows were pasted.` }
    if (!block.length) return
    const cells = [], w = block[0].length, one = !named && block.length === 1 && w === 1
    let r2, c2
    // A copied block repeats when the selection is a whole number of times as big, as in Excel.
    const H = range.r2 - range.r1 + 1, W = range.c2 - range.c1 + 1, tall = !named && H % block.length === 0 ? H : block.length, broad = !named && W % w === 0 ? W : w
    if (one) { r2 = range.r2; c2 = range.c2 } else { r2 = range.r1 + tall - 1; c2 = named ? range.c1 : Math.min(columns.length - 1, range.c1 + broad - 1) }
    for (let r = range.r1; r <= r2; r++) {
      const line = block[(r - range.r1) % block.length], id = ids[r] ?? `${NEW}more${r}`
      if (named) line.forEach((text, i) => heads[i] && cells.push({ id, c: heads[i], text }))
      else for (let c = range.c1; c <= c2; c++) if (line[(c - range.c1) % w] !== undefined) cells.push({ id, c, text: line[(c - range.c1) % w] })
    }
    // One value into the empty row you are on is typing, not a list to save.
    write(cells, r2 > range.r1 || named || cells.length > 1).then(() => extra && setNote((n) => `${n} ${extra}`.trim()))
    if (!named) setSel({ a: { id: ids[range.r1], c: range.c1 }, f: { id: ids[Math.min(r2, ids.length - 1)], c: c2 } })
  }

  // ---------- mouse ----------
  const spot = (e) => {
    const b = box.current, q = b.getBoundingClientRect(), x = e.clientX - q.left, y = e.clientY - q.top, X = x < left[1] ? x : x + b.scrollLeft
    let c = left.findIndex((l, i) => X < (left[i + 1] ?? Infinity) && X >= l)
    if (X < NUM) c = -1; else c = between(c, 0, columns.length - 1)
    return { r: between(Math.floor((y - HEAD + b.scrollTop) / ROW), 0, ids.length - 1), c, head: y < HEAD, x, y, bar: x > b.clientWidth || y > b.clientHeight }
  }
  const down = (e) => {
    setMenu(null)
    if (e.button !== 0 || (e.ctrlKey && /mac/i.test(navigator.platform)) || e.target.closest('[data-editor]')) return
    const p = spot(e)
    if (p.bar || (e.pointerType === 'touch' && !e.target.closest('[data-fill]'))) return
    e.preventDefault()
    if (edit) finish(box.current.querySelector('[data-editor]')?.value ?? null)
    const resize = e.target.closest('[data-resize]'), last = ids.length - 1
    if (resize) drag.current = { kind: 'resize', c: Number(resize.dataset.resize), x: e.clientX, w: wide[Number(resize.dataset.resize)] }
    else if (e.target.closest('[data-fill]')) drag.current = { kind: 'fill' }
    else if (p.head || p.c < 0) {
      const all = p.head && p.c < 0, end = Math.max(0, rows.length - 1)
      if (all) setSel({ a: { id: ids[0], c: 0 }, f: { id: ids[end], c: columns.length - 1 } })
      else if (p.head) setSel((s) => ({ a: { id: ids[0], c: e.shiftKey && s ? s.a.c : p.c }, f: { id: ids[end], c: p.c } }))
      else setSel((s) => ({ a: { id: e.shiftKey && s ? s.a.id : ids[p.r], c: 0 }, f: { id: ids[p.r], c: columns.length - 1 } }))
      drag.current = all ? null : { kind: p.head ? 'cols' : 'rows' }
    } else { go(p.r, p.c, e.shiftKey); drag.current = { kind: 'cells' } }
    if (last < 0) return
    if (drag.current) box.current.setPointerCapture(e.pointerId)
    grab()
  }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    if (d.kind === 'resize') { setWidths((w) => ({ ...w, [columns[d.c].key]: between(d.w + e.clientX - d.x, 60, 600) })); return }
    const b = box.current, p = spot(e)
    // Near an edge the table scrolls along.
    if (p.y > b.clientHeight - 24) b.scrollTop += ROW; else if (p.y < HEAD + 8) b.scrollTop -= ROW
    if (p.x > b.clientWidth - 24) b.scrollLeft += 40; else if (p.x < left[1] + 8 && b.scrollLeft && d.kind !== 'rows') b.scrollLeft -= 40
    if (d.kind === 'fill') {
      const g = range, dy = p.r > g.r2 ? p.r - g.r2 : p.r < g.r1 ? p.r - g.r1 : 0, dx = p.c > g.c2 ? p.c - g.c2 : p.c >= 0 && p.c < g.c1 ? p.c - g.c1 : 0
      setFill(dy || dx ? (dy ? { ...g, r1: Math.min(g.r1, p.r), r2: Math.max(g.r2, p.r) } : { ...g, c1: Math.min(g.c1, p.c), c2: Math.max(g.c2, p.c) }) : null)
    } else setSel((s) => s && ({ ...s, f: { id: d.kind === 'cols' ? s.f.id : ids[p.r], c: d.kind === 'rows' ? s.f.c : Math.max(0, p.c) } }))
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (d?.kind === 'fill' && fill) copyFill(fill)
    if (d?.kind === 'resize') localStorage.setItem(`wh-widths-${name}`, JSON.stringify(widths))
    setFill(null)
  }

  const scrolled = () => { const b = box.current, top = Math.floor(b.scrollTop / ROW), high = Math.ceil(b.clientHeight / ROW); if (Math.abs(top - view.top) > 3 || high !== view.high) setView({ top, high }) }
  useEffect(() => { scrolled(); window.addEventListener('resize', scrolled); return () => window.removeEventListener('resize', scrolled) }) // eslint-disable-line react-hooks/exhaustive-deps

  const first = between(view.top - 8, 0, Math.max(0, ids.length - 1)), end = Math.min(ids.length, first + view.high + 20)
  const inside = (g, r, c) => g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2
  const active = here && byId.get(sel.a.id)
  const picked = range ? ids.slice(range.r1, range.r2 + 1).filter((id) => !isNew(id)) : []
  const nums = range ? cellsIn(range).filter(([, c]) => columns[c].type === 'number').map(([r, c]) => Number(raw(ids[r], c))).filter((n) => n) : []
  const many = range && (range.r1 !== range.r2 || range.c1 !== range.c2)
  const nCols = range ? range.c2 - range.c1 + 1 : 1, nRows = picked.length || 1, hiddenCols = allColumns.length - columns.length
  const item = 'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-zinc-300 hover:bg-white/[0.06] disabled:opacity-40'
  const tool = 'btn h-8 border border-zinc-700 px-2.5 text-xs text-zinc-300 hover:bg-white/5 disabled:opacity-40'
  return (
    <section aria-label={label} className="relative">
      <section aria-label="Tools" className="mb-2 flex flex-wrap items-center gap-1.5">
        {onAdd && <button type="button" className={tool} onClick={() => { go(rows.length, 0); requestAnimationFrame(grab) }}><Plus size={14} /> New rows</button>}
        {onEdit && <button type="button" className={tool} disabled={!past.length} onClick={() => undo(true)}><Undo2 size={14} /> Undo</button>}
        {onEdit && <button type="button" className={tool} disabled={!future.length} onClick={() => undo(false)}><Redo2 size={14} /> Redo</button>}
        {onOpen && <button type="button" className={tool} disabled={!active} onClick={() => onOpen(active)}><ExternalLink size={14} /> Open {rowName}</button>}
        {onDelete && <button type="button" className={`${tool} text-rose-400`} disabled={!picked.length} onClick={() => setRemoving(true)}><Trash2 size={14} /> Delete{picked.length > 1 ? ` ${picked.length} rows` : ' row'}</button>}
        <button type="button" className={tool} disabled={!picked.length} onClick={hideRows}><EyeOff size={14} /> Hide {nRows > 1 ? `${nRows} rows` : 'row'}</button>
        <button type="button" className={tool} disabled={!range} onClick={hideCols}><EyeOff size={14} /> Hide {nCols > 1 ? `${nCols} columns` : 'column'}</button>
        <details className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.open = false; e.currentTarget.firstChild.focus() } }}>
          <summary className={`${tool} cursor-pointer list-none ${hiddenCols ? 'font-semibold text-zinc-100' : ''}`}><Columns3 size={14} /> Columns{hiddenCols > 0 && ` (${hiddenCols} hidden)`}</summary>
          <fieldset tabIndex={-1} className="anim-pop panel absolute left-0 top-10 z-50 max-h-80 w-60 overflow-y-auto p-2 shadow-xl">
            <legend className="sr-only">Columns to show</legend>
            {allColumns.map((c, i) => <label key={c.key} className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-zinc-200 hover:bg-white/[0.06]"><input type="checkbox" className="h-4 w-4 accent-brand-500" disabled={i === 0} checked={i === 0 || !noCols.includes(c.key)} onChange={(e) => store('cols', e.target.checked ? noCols.filter((k) => k !== c.key) : [...noCols, c.key])} />{c.label}</label>)}
            {hiddenCols > 0 && <button type="button" className={`${item} mt-1 border-t border-zinc-700`} onClick={() => store('cols', [])}><Eye size={14} /> Show all columns</button>}
          </fieldset>
        </details>
        {gone > 0 && <button type="button" className={`${tool} font-semibold text-zinc-100`} onClick={showRows}><Eye size={14} /> Show {plural(gone, 'hidden row')}</button>}
      </section>
      {removing && <p role="alertdialog" aria-label="Delete rows" className="mb-2 flex flex-wrap items-center gap-2 text-sm text-zinc-200">Delete {plural(picked.length, rowName)}? This can’t be undone.
        <button type="button" autoFocus className="btn-ghost h-8 text-xs" onClick={() => setRemoving(false)}>Keep</button><button type="button" className="btn-primary h-8 text-xs" onClick={() => { setRemoving(false); onDelete(picked.map((id) => byId.get(id))) }}>Delete</button></p>}
      <section ref={box} onScroll={scrolled} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={rightClick}
        onClick={(e) => { if (e.nativeEvent.pointerType === 'touch' && !e.target.closest('[data-editor]')) { const p = spot(e); if (!p.head && p.c >= 0) { go(p.r, p.c); grab() } } }}
        onDoubleClick={(e) => { const p = spot(e); if (p.head || e.target.closest('[data-editor]')) return; if (p.c < 0) { if (byId.has(ids[p.r])) onOpen?.(byId.get(ids[p.r])) } else begin(undefined, true) }}
        onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && sel && typed.current[sel.a.id]) saveDraft(sel.a.id) }}
        className="panel relative h-[68vh] min-h-80 cursor-cell select-none overflow-auto overscroll-contain rounded-md">
        <textarea ref={catcher} rows={1} defaultValue=" " autoComplete="off" spellCheck={false} aria-describedby={`${name}-help`}
          aria-label={here ? `${label}, ${letterOf(here.c)}${numberOf(sel.a.id)}, ${columns[here.c].label}: ${textAt(sel.a.id, here.c) || 'empty'}` : `${label}, table. Press an arrow key to start`}
          onFocus={() => { if (ids.length) setSel((s) => s ?? { a: { id: ids[0], c: 0 }, f: { id: ids[0], c: 0 } }) }}
          onKeyDown={keys} onInput={(e) => { const t = e.target.value; e.target.value = ' '; e.target.select(); if (t.trim()) begin(t.trim()) }} onCopy={copy} onCut={(e) => copy(e, true)} onPaste={paste}
          className="pointer-events-none sticky left-0 top-0 z-0 -mb-6 block h-6 w-6 resize-none border-0 p-0 opacity-0" />
        <table className="table-fixed border-separate border-spacing-0 text-left text-sm" style={{ width: left.at(-1) }}>
          <colgroup><col style={{ width: NUM }} />{wide.map((w, i) => <col key={columns[i].key} style={{ width: w }} />)}</colgroup>
          <thead><tr>
            <th scope="col" className="sticky left-0 top-0 z-30 border-b border-r border-zinc-700 bg-zinc-800" style={{ height: HEAD }}><span className="sr-only">Row</span></th>
            {columns.map((c, i) => (
              <th key={c.key} scope="col" className={`sticky top-0 border-b border-r border-zinc-700 px-2 font-medium ${i === 0 ? 'z-30' : 'z-20'} ${i > 0 && allColumns.indexOf(c) !== allColumns.indexOf(columns[i - 1]) + 1 ? 'border-l-4 border-l-brand-500' : ''} ${range && i >= range.c1 && i <= range.c2 ? 'bg-zinc-700 text-zinc-100' : 'bg-zinc-800 text-zinc-300'}`} style={i === 0 ? { left: NUM } : undefined}>
                <span aria-hidden="true" className="block text-center text-[11px] font-normal leading-4 text-zinc-400">{letterOf(i)}</span><span className="block truncate text-xs">{c.label}</span>
                <span data-resize={i} aria-hidden="true" className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize" />
              </th>))}
          </tr></thead>
          <tbody>
            {first > 0 && <tr aria-hidden="true"><td colSpan={columns.length + 1} className="p-0" style={{ height: first * ROW }} /></tr>}
            {ids.slice(first, end).map((id, i) => {
              const r = first + i, row = byId.get(id)
              return (
                <tr key={id} style={{ height: ROW }}>
                  <th scope="row" className={`sticky left-0 z-10 border-b border-r border-zinc-700 text-center text-xs font-normal tabular-nums ${row && place.get(id) !== (r ? place.get(ids[r - 1]) : 0) + 1 ? 'border-t-4 border-t-brand-500' : ''} ${range && r >= range.r1 && r <= range.r2 ? 'bg-zinc-700 text-zinc-100' : 'bg-zinc-800 text-zinc-400'}`}>{numberOf(id)}</th>
                  {columns.map((c, n) => {
                    const v = raw(id, n), on = here && here.r === r && here.c === n, text = asText(c, v), corner = range && !edit && r === range.r2 && n === range.c2
                    return (
                      <td key={c.key} className={`relative h-[34px] border-b border-r border-zinc-700/70 p-0 ${n === 0 ? 'sticky z-10 font-medium text-zinc-100' : 'text-zinc-300'} ${c.readOnly ? 'bg-zinc-800' : 'bg-zinc-900'}`} style={n === 0 ? { left: NUM } : undefined}>
                        <span className={`block truncate px-2 ${c.type === 'number' ? 'text-right tabular-nums' : ''}`} title={text.length > 18 ? text : undefined}>{c.show && row ? c.show(v, row) : c.type === 'date' && text ? fmtDay(text) : text}</span>
                        {inside(range, r, n) && many && !on && <span className="pointer-events-none absolute inset-0 bg-brand-500/15" />}
                        {inside(fill, r, n) && !inside(range, r, n) && <span className="pointer-events-none absolute inset-0 border border-dashed border-brand-500 bg-brand-500/10" />}
                        {on && <span className="pointer-events-none absolute inset-0 border-2 border-brand-500" />}
                        {corner && onEdit && <span data-fill title="Drag to copy" className="absolute -bottom-1 -right-1 z-10 h-2.5 w-2.5 cursor-crosshair touch-none border border-zinc-900 bg-brand-500" />}
                        {edit?.id === id && edit.c === n && <Editor col={c} edit={edit} finish={finish} />}
                      </td>)
                  })}
                </tr>)
            })}
            {end < ids.length && <tr aria-hidden="true"><td colSpan={columns.length + 1} className="p-0" style={{ height: (ids.length - end) * ROW }} /></tr>}
          </tbody>
        </table>
      </section>
      {menu && (
        <ul onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(null); grab() } }} aria-label="Hide or show" className="anim-pop panel absolute z-50 w-52 p-1.5 shadow-xl" style={{ left: menu.x, top: menu.y }}>
          {menu.whole !== 'col' && <li><button type="button" className={item} disabled={!picked.length} onClick={hideRows}><EyeOff size={14} /> Hide {nRows > 1 ? `${nRows} rows` : 'row'}</button></li>}
          {menu.whole !== 'row' && <li><button type="button" className={item} onClick={hideCols}><EyeOff size={14} /> Hide {nCols > 1 ? `${nCols} columns` : 'column'}</button></li>}
          {gone > 0 && <li><button type="button" className={item} onClick={showRows}><Eye size={14} /> Show {plural(gone, 'hidden row')}</button></li>}
          {hiddenCols > 0 && <li><button type="button" className={item} onClick={() => store('cols', [])}><Eye size={14} /> Show {plural(hiddenCols, 'hidden column')}</button></li>}
        </ul>)}
      <p className="mt-2 flex flex-wrap justify-between gap-x-6 gap-y-1 text-xs text-zinc-500">
        <span id={`${name}-help`}>Copy, paste and undo as in Excel. Drag the corner square to copy a cell. Double-click to edit, right-click to hide. To leave with the keyboard: Escape, then Tab.</span>
        <span className="tabular-nums">{many ? [`${(range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1)} cells`, nums.length > 1 && `sum ${nums.reduce((a, b) => a + b, 0).toLocaleString()}`].filter(Boolean).join(', ') : `${plural(rows.length, 'row')}${gone ? `, ${gone} hidden` : ''}`}</span>
      </p>
      <p role="status" className="mt-1 min-h-5 text-sm text-zinc-300">{note}</p>
    </section>
  )
}

function Editor({ col, edit, finish }) {
  const ref = useRef(null)
  const options = col.type === 'select' ? optionsOf(col) : null
  const guess = options && edit.typed ? options.find((o) => o.label.toLowerCase().startsWith(edit.text.toLowerCase()))?.label ?? '' : edit.text
  const picker = !!options || (col.type === 'date' && !edit.typed)
  useEffect(() => {
    const el = ref.current
    el.focus({ preventScroll: true })
    if (picker) { try { el.showPicker() } catch { /* the list opens on a click instead */ } } else el.setSelectionRange(el.value.length, el.value.length)
  }, [picker])
  const keys = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); finish(null, [0, 0]) }
    else if (e.key === 'Enter' && !(e.altKey && col.lines)) { e.preventDefault(); finish(e.target.value, [e.shiftKey ? -1 : 1, 0]) }
    else if (e.key === 'Tab') { e.preventDefault(); finish(e.target.value, [0, e.shiftKey ? -1 : 1]) }
  }
  const all = { ref, 'data-editor': true, 'aria-label': col.label, onKeyDown: keys, onBlur: (e) => finish(e.target.value), onCopy: (e) => e.stopPropagation(), onPaste: (e) => e.stopPropagation(), className: 'absolute inset-0 z-20 h-full w-full cursor-text select-text border-2 border-brand-500 bg-zinc-900 px-1.5 text-sm text-zinc-100 outline-none' }
  if (options) return <select {...all} defaultValue={guess} onChange={(e) => finish(e.target.value, [0, 0])}>{(col.allowEmpty || !guess) && <option value="" />}{options.map((o) => <option key={o.value}>{o.label}</option>)}</select>
  if (col.type === 'date' && !edit.typed) return <input type="date" {...all} defaultValue={edit.text} />
  return col.lines ? <textarea {...all} defaultValue={edit.text} className={`${all.className} h-24 min-w-72`} /> : <input type="text" {...all} defaultValue={edit.text} />
}
