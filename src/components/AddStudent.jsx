// Add a student with everything at once: details, course, year-long plan and competitions.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../data/store'
import { Modal, RecordForm } from './ui'
import { entry } from './Competing'
import { inOrder, isOver } from '../data/competitions'
import { lengthText, lengthsWith, startPlan } from '../data/classLength'
import { batchMinutes, batchTime } from '../data/batches'
import { isTrainer } from '../data/training'
import { addDaysIso, today } from '../data/dates'

export default function AddStudent({ fields, onClose }) {
  const { plans, courses, competitions, members, batches, add, bulk, can, batchAction } = useStore()
  const groups = batches.filter((b) => b.status === 'Active' && b.trainerId)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const open = inOrder(competitions).filter((c) => !isOver(c))
  const start = [
    ...(groups.length ? [{ name: 'batchId', label: 'Batch (brings its course, trainer and classes)', type: 'select', allowEmpty: true, full: true, options: groups.map((b) => ({ value: b.id, label: `${b.name}, ${batchTime(b)}` })) }] : []),
    ...(plans.length && can('yearlong') ? [{ name: 'planId', label: 'Year-long plan', type: 'select', allowEmpty: true, options: plans.map((p) => ({ value: p.id, label: p.name })) }] : []),
    { name: 'courseId', label: plans.length && can('yearlong') ? 'Course (empty: the first of the plan)' : 'Course', type: 'select', allowEmpty: true, options: courses.map((c) => ({ value: c.id, label: `${c.name}${c.level ? `, ${c.level}` : ''}` })) },
    { name: 'trainerId', label: 'Trainer', type: 'select', allowEmpty: true, options: members.filter(isTrainer).map((m) => ({ value: m.id, label: m.name })) },
    { name: 'classMinutes', label: 'Class length', type: 'select', options: [{ value: '', label: 'As the course' }, ...lengthsWith().map((m) => ({ value: m, label: lengthText(m) }))] },
    ...(open.length && can('competitions') ? [{ name: 'comps', label: 'Competitions', type: 'checks', options: open.map((c) => ({ value: c.id, label: c.name })), hint: 'They start as “To register”. Mark them registered on the competition’s page.' }] : []),
  ]
  const save = async ({ planId, courseId, trainerId, classMinutes, batchId, comps = [], ...d }) => {
    if (busy) return
    setBusy(true)
    const s = await add('students', { ...d, notifyGuardian: d.notifyGuardian !== 'false' })
    if (!s) { setBusy(false); return }
    const plan = plans.find((p) => p.id === planId), first = courseId || groups.find((b) => b.id === batchId)?.courseId || plan?.courseIds.find((c) => courses.some((x) => x.id === c))
    const batch = groups.find((b) => b.id === batchId)
    if (batch) { const p = startPlan(courses.find((c) => c.id === batch.courseId), batchMinutes(batch)); await batchAction('add', { p_batch: batchId, p_students: [s.id], p_plan: { planned: p.sessionsPlanned, minutes: p.classMinutes ?? null, hours: p.courseHours ?? null }, p_tell: true }) }
    if (first && first !== batch?.courseId) await add('enrolments', { studentId: s.id, courseId: first, trainerId, ...startPlan(courses.find((c) => c.id === first), classMinutes), startDate: today(), status: 'Active' })
    // A course chosen by hand that is not in the plan goes first in this student's own order.
    if (plan) await add('planStudents', { planId, studentId: s.id, courseIds: !first || plan.courseIds.includes(first) ? plan.courseIds : [first, ...plan.courseIds], startDate: today(), endDate: addDaysIso(today(), 364), status: 'Active', note: '' })
    if (comps.length) await bulk('entries', [], comps.map((c) => entry(c, s.id)))
    navigate(`/students/${s.id}`)
  }
  const at = fields.findIndex((f) => f.name === 'notes')
  return (
    <Modal open title="Add student" onClose={onClose}>
      <RecordForm fields={[...fields.slice(0, at), ...start, ...fields.slice(at)]} initial={{ status: 'Active', notifyGuardian: 'true' }} submitLabel={busy ? 'Adding' : 'Add student'} onSubmit={save} />
    </Modal>
  )
}
