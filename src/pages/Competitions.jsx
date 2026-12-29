// Competitions: dates, teams, coaches, and which students are in each one.
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Banknote, CalendarClock, CalendarDays, ExternalLink, MapPin, Pencil, Plus, Printer, UserPlus, UserRound, UsersRound } from 'lucide-react'
import { useStore } from '../data/store'
import { Avatar, Badge, EmptyState, Modal, PageHeader, Pills, RecordForm } from '../components/ui'
import { Card, CardButton, Cards, DateFace, Face, Facts, SceneCover, Section, ViewToggle, useView } from '../components/ui/card'
import { AddEntrants } from '../components/Competing'
import { ENTRY_STATUSES, closing, inOrder, isOver, phaseOf } from '../data/competitions'
import { isTrainer } from '../data/training'
import { fmtDay } from '../data/dates'

const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
const useCoaches = () => useStore().members.filter((m) => isTrainer(m) || ['ops', 'admin'].includes(m.access) || (m.alsoTeams || []).includes('Competitions')).map((m) => ({ value: m.id, label: m.name }))
const fields = (coaches) => [
  { name: 'name', label: 'Competition', required: true, placeholder: 'FIRST Tech Challenge' },
  { name: 'season', label: 'Season or theme', placeholder: '2026-27' },
  { name: 'registerBy', label: 'Register by', type: 'date' },
  { name: 'coachId', label: 'Head coach', type: 'select', options: coaches, allowEmpty: true },
  { name: 'eventDate', label: 'Event starts', type: 'date' },
  { name: 'endDate', label: 'Event ends (if longer)', type: 'date' },
  { name: 'location', label: 'Place' },
  { name: 'fee', label: 'Fee', placeholder: 'AED 500 per student' },
  { name: 'link', label: 'Website', full: true, placeholder: 'https://' },
  { name: 'note', label: 'Notes (rules, age groups, what to bring)', type: 'textarea' },
]

export default function Competitions() {
  const { competitions, compTeams, entries, add, can, memberName } = useStore()
  const runs = can('competitions')
  const [show, setShow] = useState('coming')
  const [adding, setAdding] = useState(false)
  const coaches = useCoaches(), navigate = useNavigate()
  const list = inOrder(competitions).filter((c) => isOver(c) === (show === 'past'))
  return (
    <>
      <PageHeader title="Competitions" subtitle="Dates, teams and coaches, and which students are in each one."
        action={runs && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add competition</button>} />
      <div className="mb-5"><Pills label="When" value={show} onChange={setShow} options={[['coming', 'Coming up'], ['past', 'Finished']]} /></div>
      {!list.length ? <EmptyState text={show === 'past' ? 'No finished competitions yet.' : runs ? 'No competitions yet. Press Add competition, for example FTC or WRO.' : 'No competitions coming up.'} /> : (
        <Cards>
          {list.map((c) => {
            const inIt = entries.filter((e) => e.competitionId === c.id && e.status !== 'Withdrawn'), waiting = inIt.filter((e) => e.status === 'To register').length
            const teams = compTeams.filter((t) => t.competitionId === c.id), close = closing(c, waiting), done = inIt.length - waiting
            return (
              <li key={c.id} className="anim-item">
                <Card to={`/competitions/${c.id}`} cover={<SceneCover page="/competitions" name={c.name} />} badge={phaseOf(c)} face={<DateFace date={c.eventDate} />}
                  title={c.name} meta={[c.season, c.location].filter(Boolean).join(', ') || 'Place not set yet'}
                  ring={{ pct: inIt.length ? Math.round((done / inIt.length) * 100) : 0, label: `${done} of ${inIt.length} students registered`, text: `${done}/${inIt.length}` }} line={`${many(inIt.length, 'student')}, ${many(teams.length, 'team')}`} sub={c.coachId ? `Head coach ${memberName(c.coachId)}` : 'No head coach yet'}
                  foot={<><CalendarClock size={15} aria-hidden="true" /><span className={close?.tone}>{close?.text || (c.eventDate ? fmtDay(c.eventDate) : 'No date yet')}</span></>} />
              </li>
            )
          })}
        </Cards>
      )}
      <Modal open={adding} title="Add competition" onClose={() => setAdding(false)}>
        <RecordForm fields={fields(coaches)} submitLabel="Add competition" onSubmit={async (d) => { const c = await add('competitions', d); if (c) navigate(`/competitions/${c.id}`) }} />
      </Modal>
    </>
  )
}

function EntryRow({ e, teams, mayEdit, mayMove }) {
  const { students, update, remove, can } = useStore()
  const runs = can('competitions')
  const s = students.find((x) => x.id === e.studentId)
  if (!s) return null
  const tick = (field, label) => <label className="flex min-h-6 items-center gap-2 whitespace-nowrap text-xs text-zinc-300"><input type="checkbox" className="h-4 w-4 accent-brand-500" disabled={!mayEdit} checked={!!e[field]} onChange={(x) => update('entries', e.id, { [field]: x.target.checked })} aria-label={`${label}, ${s.name}`} />{label}</label>
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
      <span className="min-w-40 flex-1"><Link to={`/students/${s.id}`} className="inline-block min-h-6 text-sm font-medium text-zinc-200 hover:underline">{s.name}</Link><span className="block text-xs text-zinc-500">{[s.grade, s.school].filter(Boolean).join(', ')}</span></span>
      {tick('consent', 'Parent consent')}{tick('feePaid', 'Fee paid')}
      {mayMove && <select aria-label={`Team of ${s.name}`} className="input h-8 w-36 py-0 text-xs print:hidden" value={e.teamId || ''} onChange={(x) => update('entries', e.id, { teamId: x.target.value })}><option value="">No team yet</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
      {mayEdit ? <select aria-label={`Registration of ${s.name}`} className="input h-8 w-32 py-0 text-xs" value={e.status} onChange={(x) => update('entries', e.id, { status: x.target.value })}>{ENTRY_STATUSES.map((v) => <option key={v}>{v}</option>)}</select> : <Badge value={e.status} />}
      {runs && e.status === 'Withdrawn' && <button className="btn-ghost h-8 px-2 text-xs print:hidden" onClick={() => remove('entries', e.id)} aria-label={`Remove ${s.name}`}>Remove</button>}
    </li>
  )
}

/** One student in the competition: what is still missing before they are registered. */
function EntryCard({ e, teams, mayEdit, mayMove }) {
  const { students, update, remove, can } = useStore()
  const s = students.find((x) => x.id === e.studentId)
  if (!s) return null
  const steps = [['consent', 'Parent consent', !!e.consent], ['feePaid', 'Fee paid', !!e.feePaid], ['', 'Registration', !['To register', 'Withdrawn'].includes(e.status)]]
  const done = steps.filter(([, , ok]) => ok).length, left = steps.filter(([, , ok]) => !ok).map(([, l]) => l.toLowerCase())
  const team = teams.find((t) => t.id === e.teamId)
  return (
    <li className="anim-item">
      <Card to={`/students/${s.id}`} cover={<SceneCover page="/competitions" name={team?.name || s.name} />} badge={e.status} face={<Avatar name={s.name} size="h-12 w-12" />}
        title={s.name} meta={[s.grade, s.school].filter(Boolean).join(', ') || 'No school added'} ring={{ pct: Math.round((done / 3) * 100), text: `${done}/3`, label: `${done} of 3 steps done` }} line={team ? team.name : 'No team yet'} sub={left.length ? `Still needed: ${left.join(', ')}` : 'Everything is ready'}
        actions={can('competitions') && e.status === 'Withdrawn' && <CardButton onClick={() => remove('entries', e.id)} aria-label={`Remove ${s.name}`}>Remove</CardButton>}>
        <div className="relative z-[2] mt-auto space-y-2.5 border-t border-zinc-700/70 pt-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {steps.slice(0, 2).map(([k, l, ok]) => <label key={k} className="flex min-h-6 items-center gap-2 text-xs text-zinc-300"><input type="checkbox" className="h-4 w-4 accent-brand-500" disabled={!mayEdit} checked={ok} onChange={(x) => update('entries', e.id, { [k]: x.target.checked })} aria-label={`${l}, ${s.name}`} />{l}</label>)}
          </div>
          {(mayMove || mayEdit) && <div className="grid grid-cols-2 gap-2">
            {mayMove && <select aria-label={`Team of ${s.name}`} className="input h-8 py-0 text-xs" value={e.teamId || ''} onChange={(x) => update('entries', e.id, { teamId: x.target.value })}><option value="">No team yet</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
            {mayEdit && <select aria-label={`Registration of ${s.name}`} className="input h-8 py-0 text-xs" value={e.status} onChange={(x) => update('entries', e.id, { status: x.target.value })}>{ENTRY_STATUSES.map((v) => <option key={v}>{v}</option>)}</select>}
          </div>}
        </div>
      </Card>
    </li>
  )
}

function Group({ title, sub, list, teams }) {
  return (
    <section className="panel p-5">
      <h2 className="font-display text-lg font-bold tracking-tight text-zinc-100">{title}</h2>{sub && <p className="text-sm text-zinc-500">{sub}</p>}
      {list.length ? <ul className="mt-2 divide-y divide-zinc-700/70">{list.map((e) => <EntryRow key={e.id} e={e} teams={teams} />)}</ul> : <p className="mt-3 text-sm text-zinc-500">No students yet.</p>}
    </section>
  )
}

export function CompetitionDetail() {
  const { id } = useParams()
  const { competitions, compTeams, entries, add, update, remove, can, heads, me, memberName } = useStore()
  const runs = can('competitions')
  const [mode, setMode] = useState('')
  const [team, setTeam] = useState(null)
  const [show, setShow] = useState('')
  const [view, setView] = useView('entries')
  const coaches = useCoaches(), navigate = useNavigate()
  const c = competitions.find((x) => x.id === id)
  if (!c) return <p className="text-zinc-400">This competition was removed. <Link to="/competitions" className="text-brand-400 underline underline-offset-4">Back to competitions</Link></p>
  const teams = compTeams.filter((t) => t.competitionId === id), mine = entries.filter((e) => e.competitionId === id)
  const inIt = mine.filter((e) => e.status !== 'Withdrawn'), waiting = inIt.filter((e) => e.status === 'To register').length, close = closing(c, waiting)
  const loose = inIt.filter((e) => !teams.some((t) => t.id === e.teamId)), out = mine.filter((e) => e.status === 'Withdrawn')
  const may = (t) => runs || c.coachId === me || t?.coachId === me
  const mayRow = (e) => may(teams.find((t) => t.id === e.teamId))
  const picked = show === 'out' ? out : show === 'none' ? loose : inIt.filter((e) => !show || e.teamId === show)
  const facts = [[CalendarDays, 'Event', c.eventDate && `${fmtDay(c.eventDate)}${c.endDate && c.endDate !== c.eventDate ? ` to ${fmtDay(c.endDate)}` : ''}`], [MapPin, 'Place', c.location], [UserRound, 'Head coach', c.coachId && memberName(c.coachId)], [CalendarClock, 'Register by', c.registerBy && fmtDay(c.registerBy)], [Banknote, 'Fee', c.fee]].filter(([, , v]) => v)
  return (
    <>
      <PageHeader title={c.name} subtitle={[c.season, many(teams.length, 'team'), many(inIt.length, 'student')].filter(Boolean).join(', ')}
        action={<div className="flex flex-wrap items-center gap-2 print:hidden">
          <Badge value={phaseOf(c)} />
          {inIt.length > 0 && <button className="btn-ghost h-9 border border-white/10 px-3 text-sm" onClick={() => window.print()}><Printer size={15} /> Print list</button>}
          {runs && <><button className="btn-ghost h-9 border border-white/10 px-3 text-sm" onClick={() => setMode('edit')}><Pencil size={15} /> Edit</button><button className="btn-ghost h-9 border border-white/10 px-3 text-sm" onClick={() => setTeam({})}><UsersRound size={15} /> Add team</button><button className="btn-primary" onClick={() => setMode('add')}><UserPlus size={16} /> Add students</button></>}
        </div>} />
      <Facts items={facts.length ? facts : [[CalendarDays, 'Dates', 'Not set yet']]}>
        {close && <p className={`mt-4 text-sm font-medium ${close.tone}`}>{close.text}{waiting > 0 && c.registerBy && !close.text.includes('not registered') && `, ${waiting} still to register`}</p>}
        {c.note && <p className="mt-3 whitespace-pre-wrap text-sm text-zinc-300">{c.note}</p>}
        {/^https?:\/\//i.test(c.link) && <a href={c.link} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-6 items-center gap-1.5 text-sm font-medium text-brand-400 underline underline-offset-4">Competition website <ExternalLink size={14} aria-hidden="true" /></a>}
      </Facts>

      {teams.length > 0 && <div className="print:hidden">
        <Section title="Teams" count={teams.length} />
        <Cards>
          {teams.map((t) => {
            const list = inIt.filter((e) => e.teamId === t.id), done = list.filter((e) => e.status !== 'To register').length
            return (
              <li key={t.id} className="anim-item">
                <Card onClick={() => { setShow(t.id); document.getElementById('cp-students')?.scrollIntoView({ block: 'start' }) }} cover={<SceneCover page="/competitions" name={t.name} />} badge={t.result || undefined} face={t.coachId ? <Avatar name={memberName(t.coachId)} size="h-12 w-12" /> : <Face icon={UsersRound} />}
                  title={t.name} meta={t.number ? `Team ${t.number}` : 'No team number yet'} ring={{ pct: list.length ? Math.round((done / list.length) * 100) : 0, label: `${done} of ${list.length} students registered`, text: `${done}/${list.length}` }}
                  line={many(list.length, 'student')} sub={t.coachId ? `Coach ${memberName(t.coachId)}` : 'No coach yet'} foot={list.length ? 'Open the students' : 'No students yet'}
                  actions={runs && <CardButton onClick={() => setTeam(t)} aria-label={`Edit team ${t.name}`}><Pencil size={14} /> Edit team</CardButton>} />
              </li>
            )
          })}
        </Cards>
      </div>}

      <div id="cp-students" className="scroll-mt-20 print:hidden">
        <Section title="Students" count={inIt.length}>
          {(teams.length > 0 || out.length > 0) && <Pills label="Team" value={show} onChange={setShow} options={[['', 'All', inIt.length], ...teams.map((t) => [t.id, t.name, inIt.filter((e) => e.teamId === t.id).length]), ...(loose.length && teams.length ? [['none', 'No team yet', loose.length]] : []), ...(out.length ? [['out', 'Withdrawn', out.length]] : [])]} />}
          {picked.length > 0 && <ViewToggle view={view} setView={setView} />}
        </Section>
        {!picked.length ? <EmptyState text={runs ? 'No students here yet. Press Add students.' : 'No students here yet. You see the students of your own teams.'} />
          : view === 'table' ? <ul className="panel divide-y divide-zinc-700/70 px-5 py-2">{picked.map((e) => <EntryRow key={e.id} e={e} teams={teams} mayEdit={mayRow(e)} mayMove={may()} />)}</ul>
            : <Cards>{picked.map((e) => <EntryCard key={e.id} e={e} teams={teams} mayEdit={mayRow(e)} mayMove={may()} />)}</Cards>}
      </div>

      {/* The printed list keeps its teams, whatever is picked on screen. */}
      <div className="hidden space-y-5 print:block">
        {teams.map((t) => <Group key={t.id} title={t.name} teams={teams} list={inIt.filter((e) => e.teamId === t.id)} sub={[t.number && `team ${t.number}`, t.coachId && `coach ${memberName(t.coachId)}`, t.result && `result: ${t.result}`].filter(Boolean).join(', ')} />)}
        {loose.length > 0 && <Group title={teams.length ? 'No team yet' : 'Students'} list={loose} teams={teams} />}
        {out.length > 0 && <Group title="Withdrawn" list={out} teams={teams} />}
      </div>
      <Modal open={mode === 'edit'} title="Edit competition" onClose={() => setMode('')}>
        <RecordForm fields={fields(coaches)} initial={c} onSubmit={async (d) => { if (await update('competitions', id, d)) setMode('') }}
          onDelete={!heads('competitions') ? undefined : async () => { if (window.confirm(`Delete ${c.name} with its teams and its list of ${many(mine.length, 'student')}? The students themselves stay.`) && await remove('competitions', id)) navigate('/competitions') }} />
      </Modal>
      <Modal open={!!team} title={team?.id ? 'Edit team' : 'Add team'} onClose={() => setTeam(null)}>
        <RecordForm initial={team || {}} submitLabel={team?.id ? 'Save' : 'Add team'}
          fields={[{ name: 'name', label: 'Team name', required: true }, { name: 'number', label: 'Team number' }, { name: 'coachId', label: 'Coach', type: 'select', options: coaches, allowEmpty: true }, { name: 'result', label: 'Result or award', placeholder: 'After the event' }]}
          onSubmit={async (d) => { if (team.id ? await update('compTeams', team.id, d) : await add('compTeams', { ...d, competitionId: id })) setTeam(null) }}
          onDelete={team?.id ? async () => { if (window.confirm(`Delete team ${team.name}? Its students stay in the competition.`) && await remove('compTeams', team.id)) setTeam(null) } : undefined} />
      </Modal>
      {mode === 'add' && <AddEntrants competition={c} teams={teams} onClose={() => setMode('')} />}
    </>
  )
}
