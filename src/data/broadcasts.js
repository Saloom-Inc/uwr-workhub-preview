// WhatsApp broadcasts. The live site asks the database (supabase/v42_whatsapp_broadcasts.sql) and the wh-whatsapp function.
// A site with sample data does the same here, and never sends anything.
import { fillIn, varCount, waPhone } from '../../supabase/functions/wh-whatsapp/rules.js'
import { today } from './dates'

// Meta's price for one marketing message to a UAE number, in AED, before VAT. Meta can change it every quarter: last checked January 2027.
export const PRICE = 0.2115

export const firstName = (n = '') => (!n.trim() || n === 'No name' || /[0-9@]/.test(n) ? 'there' : /^(mr|mrs|ms|dr|miss|eng|sheikh|sheikha)\.?\s/i.test(n) ? n.trim() : n.trim().split(' ')[0])
/** The message as one person would read it. */
export const sampleText = (t, vars, who) => fillIn(t?.body, (vars ?? []).map((v) => (v.fill === 'first_name' ? who?.name || 'Rana' : v.fill === 'program' ? who?.program || 'our robotics programs' : v.text?.trim())))
/** The blanks of a template, keeping what was chosen for them before. */
export const blanksOf = (t, vars = []) => Array.from({ length: varCount(t?.body) }, (_, i) => vars[i] ?? { fill: i === 0 ? 'first_name' : 'text', text: '' })
export const filled = (t, vars) => vars.length === varCount(t?.body) && vars.every((v) => v.fill !== 'text' || v.text?.trim())
/** Questions of the lead forms that could be a yes to WhatsApp messages. */
export const formQuestions = (leads) => [...new Set(leads.flatMap((l) => Object.keys(l.details ?? {})))].sort()

const YES = /^(yes|y|true|i agree|agree|agreed|i consent|checked|نعم)([^a-z].*)?$/i
// Sample leads have no phone, so each gets one that can't exist.
function demoPeople(db, a) {
  const program = (id) => db.programs.find((p) => p.id === id)?.name ?? '', out = new Map(); let bad = 0
  const put = (phone, name, prog) => { if (!phone) bad++; else if (!out.has(phone)) out.set(phone, { phone, name, program: prog }) }
  if (a.who !== 'leads') {
    db.students.filter((s) => ['Active', 'Paused'].includes(s.status) && s.notifyGuardian !== false).forEach((s) => {
      const ids = db.enrolments.filter((e) => e.studentId === s.id).map((e) => db.courses.find((c) => c.id === e.courseId)?.programId)
      if (!a.program || ids.includes(a.program)) put(waPhone(s.guardianPhone), s.guardianName, program(a.program || ids[0]))
    })
  }
  if (a.who !== 'parents') {
    db.leads.filter((l) => (!a.channels?.length || a.channels.includes(l.channel)) && (!a.program || l.programId === a.program) && (!a.from || l.enquiryDate >= a.from) && (!a.to || l.enquiryDate <= a.to) && (a.lost || l.status !== 'Lost') && (!a.question || YES.test(String(l.details?.[a.question] ?? '').trim())))
      .forEach((l) => put(l.phone ? waPhone(l.phone) : `97150000${String(1000 + db.leads.indexOf(l))}`, l.parentName, program(l.programId)))
  }
  return { people: [...out.values()], bad }
}

const wa = (db) => db.wa ?? { on: false, limit: 250, reserve: 50, used: 0, agreed: [], stopped: [] }
/** One action with sample data: [the new data, the answer]. Throws like the database does. */
export function demoWa(db, action, x, { uid, admin, me }) {
  const s = wa(db), set = (patch, more = {}) => ({ ...db, ...more, wa: { ...s, ...patch } })
  const change = (id, patch) => db.broadcasts.map((b) => (b.id === id ? { ...b, ...patch } : b))
  if (action === 'state') return [db, { on: s.on, limit: s.limit, reserve: s.reserve, used: s.used, agreed: s.agreed.length, stopped: s.stopped.length, maySwitch: admin }]
  if (action === 'settings') {
    if (!(x.limit >= 1 && x.limit <= 100000 && x.reserve >= 0 && x.reserve <= x.limit)) throw new Error('Check the daily limit and how much to keep free.')
    return [set({ on: x.on, limit: x.limit, reserve: x.reserve }), null]
  }
  if (action === 'optOut') {
    const phone = waPhone(x.phone)
    if (!phone) throw new Error('This is not a full phone number.')
    return [set({ stopped: [...new Set([...s.stopped, phone])], agreed: s.agreed.filter((p) => p !== phone) }), null]
  }
  if (action === 'preview' || action === 'consent') {
    const { people, bad } = demoPeople(db, x.audience)
    if (action === 'preview') {
      const stopped = people.filter((p) => s.stopped.includes(p.phone)).length, ready = people.filter((p) => s.agreed.includes(p.phone)).length, one = people.find((p) => p.name)
      return [db, { people: people.length, ready, stopped, unasked: people.length - ready - stopped, badNumber: bad, sample: one && { name: firstName(one.name), program: one.program } }]
    }
    if (x.how.trim().length < 10) throw new Error('Say where these people agreed, for example the form and the question.')
    if (!x.on || x.on > today()) throw new Error('Choose the day they agreed.')
    const fresh = people.map((p) => p.phone).filter((p) => !s.agreed.includes(p) && !s.stopped.includes(p))
    return [set({ agreed: [...s.agreed, ...fresh] }), fresh.length]
  }
  const b = db.broadcasts.find((r) => r.id === x.id)
  if (action === 'start') {
    if (!s.on) throw new Error('Sending is switched off. An admin can switch it on.')
    const t = db.waTemplates.find((r) => r.id === b?.templateId)
    if (!t) throw new Error('Choose a message first.')
    if (t.status !== 'APPROVED') throw new Error('Meta has not approved this message yet.')
    if (!filled(t, b.vars)) throw new Error('Fill in every blank of the message.')
    const n = demoPeople(db, b.audience).people.filter((p) => s.agreed.includes(p.phone)).length
    if (!n) throw new Error('Nobody in this group has agreed to WhatsApp messages yet.')
    return [set({}, { broadcasts: change(b.id, { status: 'Sending', startedAt: new Date().toISOString(), startedBy: me, counts: { total: n, waiting: n, sent: 0, delivered: 0, read: 0, failed: 0, skipped: 0, replies: 0, stops: 0, errors: {} } }) }), n]
  }
  // The sample data pretends that the messages have gone out.
  if (action === 'pretend') {
    if (b?.status !== 'Sending') return [db, null]
    const n = b.counts.total
    return [set({ used: s.used + n }, { broadcasts: change(b.id, { status: 'Done', counts: { ...b.counts, waiting: 0, sent: n, delivered: n, read: Math.round(n * 0.7), replies: 1 } }),
      waReplies: [...db.waReplies, { id: uid(), phone: '971500000000', name: 'Sample parent', body: 'Yes please, send me the details.', stopped: false, broadcastId: b.id, handled: false, createdAt: new Date().toISOString() }] }), null]
  }
  if (action === 'set') return [set({}, { broadcasts: change(x.id, { status: x.status, note: '' }) }), null]
  if (action === 'templates') return [db, { templates: db.waTemplates.length }]
  if (action === 'status') return [db, { missing: [] }]
  if (action === 'test') throw new Error('This site has sample data, so nothing is sent from here.')
  throw new Error('Unknown action')
}

/** The same actions on the live site: which database function or server job does it. */
export const LIVE = {
  state: () => ['wh_wa_state', {}], settings: (x) => ['wh_wa_settings', { p_on: x.on, p_limit: x.limit, p_reserve: x.reserve }], preview: (x) => ['wh_wa_preview', { p_audience: x.audience }],
  consent: (x) => ['wh_wa_record_consent', { p_audience: x.audience, p_how: x.how, p_on: x.on }], optOut: (x) => ['wh_wa_opt_out', { p_phone: x.phone }], start: (x) => ['wh_wa_start', { p_id: x.id }], set: (x) => ['wh_wa_set', { p_id: x.id, p_status: x.status }],
}

const T = (id, name, body, buttons, status = 'APPROVED') => ({ id, name, language: 'en', category: 'MARKETING', status, header: '', body, footer: 'Unique World Robotics', buttons, why: '', createdAt: '2027-01-01T08:00:00.000Z' })
/** The two messages to start with. They are also the text to copy into Meta. */
export const STARTERS = [
  T('wt1', 'uwr_parents_new_program', 'Hi {{1}}, it’s the Unique World Robotics team. Registration for {{2}} is now open, and as a current UWR family you’re hearing first. It starts on {{3}}. Would you like the details?', ['Send details', 'Stop promotions']),
  T('wt2', 'uwr_lead_new_dates', 'Hi {{1}}, you asked us about {{2}} at Unique World Robotics. We have new dates starting {{3}}. Would you like to book a trial or speak to our team?', ['Book a trial', 'Talk to us', 'Stop promotions']),
]
export const seedWa = () => ({
  waTemplates: [...STARTERS, T('wt3', 'uwr_holiday_hours', 'Hi {{1}}, our centre has new holiday hours this week. Reply here if you have a question.', ['Stop promotions'], 'PENDING')],
  broadcasts: [
    { id: 'bc1', name: 'WRO training, December leads', templateId: 'wt2', vars: [{ fill: 'first_name' }, { fill: 'program' }, { fill: 'text', text: '12 December' }], audience: { who: 'leads', channels: ['Meta Insta/FB'] }, status: 'Done', note: '', startedAt: '2026-12-08T07:00:00.000Z', createdAt: '2026-12-07T08:00:00.000Z',
      counts: { total: 48, waiting: 0, sent: 45, delivered: 44, read: 31, failed: 2, skipped: 1, replies: 9, stops: 1, errors: { 'Not on WhatsApp, or can’t get messages': 2 } } },
    { id: 'bc2', name: 'Term 2 classes, current families', templateId: 'wt1', vars: [{ fill: 'first_name' }, { fill: 'text', text: 'Term 2 weekend classes' }, { fill: 'text', text: '17 January' }], audience: { who: 'parents', channels: [] }, status: 'Draft', note: '', counts: {}, startedAt: '', createdAt: '2027-01-01T08:00:00.000Z' },
  ],
  waReplies: [
    { id: 'wr1', phone: '971500000011', name: 'Mrs. Patel', body: 'Is there a class on Sundays?', stopped: false, broadcastId: 'bc1', handled: false, createdAt: '2026-12-08T09:20:00.000Z' },
    { id: 'wr2', phone: '971500000012', name: 'Mr. Nair', body: 'Stop promotions', stopped: true, broadcastId: 'bc1', handled: true, createdAt: '2026-12-08T09:02:00.000Z' },
  ],
  wa: { on: false, limit: 250, reserve: 50, used: 0, agreed: ['971500000001'], stopped: ['971500000012'] },
})
