// Load many students from the Excel sheet: choose the file, see what is right and wrong, then save.
import { useState } from 'react'
import { FileSpreadsheet, Loader2 } from 'lucide-react'
import { useStore } from '../data/store'
import { parseCsv } from '../data/csv'
import { checkRows, headerRow } from '../data/studentImport'
import { currentPlan } from '../data/plans'
import { addDaysIso, today } from '../data/dates'
import { entry } from './Competing'
import { Modal } from './ui'

async function readRows(file) {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text())
  const { default: read } = await import('read-excel-file/browser')
  const sheets = await read(file)
  return (sheets.find((s) => headerRow(s.data) >= 0) ?? sheets[0]).data
}
const people = (n) => `${n} ${n === 1 ? 'student' : 'students'}`

export default function StudentImport({ onClose }) {
  const { courses, members, students, enrolments, plans, competitions, planStudents, entries, add, bulk, can } = useStore()
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const choose = async (file) => {
    if (!file) return
    setErr(''); setRows(null)
    try {
      const found = checkRows(await readRows(file), { courses, members, students, enrolments, plans, competitions })
      if (!found) setErr('I could not find the column names. Use the WorkHub student sheet, with Student name and Course in the header row.')
      else if (!found.length) setErr('The sheet has no students yet.')
      else setRows(found)
    } catch { setErr('This file could not be read. Save it as .xlsx or .csv and try again.') }
  }

  const ready = (rows || []).filter((r) => !r.problems.length && !r.already)
  const wrong = (rows || []).filter((r) => r.problems.length)
  const already = (rows || []).filter((r) => r.already && !r.problems.length)
  const incomplete = ready.filter((r) => r.notes.length)
  const newPeople = new Set(ready.filter((r) => !r.studentId).map((r) => r.person)).size

  const save = async () => {
    setBusy(true)
    const ids = new Map()
    let added = 0, enrolled = 0
    const failed = [], onPlan = new Set(planStudents.filter((x) => currentPlan(planStudents, x.studentId)).map((x) => x.studentId)), joined = new Set(entries.map((e) => `${e.studentId}|${e.competitionId}`))
    for (const r of ready) {
      let id = r.studentId || ids.get(r.person)
      if (!id) {
        const s = await add('students', r.student)
        if (s) { id = s.id; ids.set(r.person, id); added++ }
      }
      const e = id && await add('enrolments', { ...r.enrolment, studentId: id })
      if (e) enrolled++; else failed.push(r)
      if (id && r.plan && can('yearlong') && !onPlan.has(id)) {
        const from = r.enrolment.startDate || today()
        if (await add('planStudents', { planId: r.plan.id, studentId: id, courseIds: r.plan.courseIds, startDate: from, endDate: addDaysIso(from, 364), status: 'Active', note: '' })) onPlan.add(id)
      }
      const fresh = id && can('competitions') ? r.comps.filter((c) => !joined.has(`${id}|${c.id}`)) : []
      if (fresh.length && await bulk('entries', [], fresh.map((c) => entry(c.id, id)))) fresh.forEach((c) => joined.add(`${id}|${c.id}`))
    }
    setBusy(false); setResult({ added, enrolled, failed })
  }

  return (
    <Modal open title="Import students from Excel" onClose={busy ? () => {} : onClose} width={640}>
      {result ? (
        <div className="space-y-4">
          <p role="status" className="text-sm text-zinc-200">Added {people(result.added)} and {result.enrolled} course {result.enrolled === 1 ? 'enrolment' : 'enrolments'}.</p>
          {result.failed.length > 0 && <p role="alert" className="text-sm text-rose-400">Not saved: {result.failed.map((r) => `row ${r.line} (${r.name})`).join(', ')}. Import the same file again to retry; students already saved are skipped.</p>}
          <div className="flex justify-end"><button className="btn-primary" onClick={onClose}>Done</button></div>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="si-file">Student sheet (.xlsx or .csv)</label>
            <input id="si-file" type="file" accept=".xlsx,.csv" disabled={busy} onChange={(e) => choose(e.target.files[0])} className="input h-auto py-1.5" />
            <p className="mt-2 text-xs text-zinc-500">One row per student and course. Nothing is saved until you press Import.</p>
          </div>
          {err && <p role="alert" className="text-sm text-rose-400">{err}</p>}
          {rows && (
            <div role="status" className="space-y-4">
              <p className="text-sm text-zinc-200"><b className="font-display text-lg">{ready.length}</b> of {rows.length} rows are ready: {people(newPeople)} to add.</p>
              {wrong.length > 0 && <Rows title="These rows need fixing and will be skipped" tone="text-rose-400" list={wrong.map((r) => [r, r.problems.join(', ')])} />}
              {incomplete.length > 0 && <Rows title="These will be added, but something is missing" tone="text-amber-400" list={incomplete.map((r) => [r, r.notes.join(', ')])} />}
              {already.length > 0 && <p className="text-sm text-zinc-500">{already.length} {already.length === 1 ? 'row is' : 'rows are'} already in WorkHub and will be skipped.</p>}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={busy || !ready.length} onClick={save}>{busy ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />} {busy ? 'Importing' : 'Import'}{ready.length ? ` ${ready.length} ${ready.length === 1 ? 'row' : 'rows'}` : ''}</button>
          </div>
        </div>
      )}
    </Modal>
  )
}

const Rows = ({ title, tone, list }) => (
  <div>
    <h3 className={`text-sm font-medium ${tone}`}>{title}</h3>
    <ul className="mt-1.5 max-h-40 divide-y divide-zinc-700/70 overflow-y-auto rounded-lg bg-zinc-800/60 px-3" tabIndex={0} aria-label={title}>
      {list.map(([r, why]) => <li key={r.line} className="py-1.5 text-sm text-zinc-300">Row {r.line}, {r.name || 'no name'}: {why}</li>)}
    </ul>
  </div>
)
