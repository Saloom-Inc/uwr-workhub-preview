// To-dos one person gives another. Rules live in supabase/v26_assigned_todos.sql.
import { isHead } from './teams'
import { isTrainer } from './training'

/** Admins give to-dos to anyone but the owner; the training head gives them to trainers. Mirrors wh_can_ask. */
export const canAsk = (me, m) => !!me && !!m && m.id !== me.id && !m.isOwner
  && (me.access === 'admin' || (me.access === 'ops' && isHead(me) && isTrainer(m)))

/** The same to-dos shaped like a list, so the day's plan, the report and the team numbers count them. */
export const askLists = (asks) => asks.map((a) => ({ id: `ask-${a.id}`, memberId: a.memberId, title: '', createdAt: a.createdAt, lines: [{ id: a.id, text: a.title, level: 0, due: a.due, doneAt: a.doneAt, repeat: '', mark: false }] }))

/** Overdue first, then by date, then those without a date. */
export const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.createdAt || '').localeCompare(b.createdAt || '')
