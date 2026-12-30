// What heads ask for in WorkHub. Rules live in supabase/v32_requests.sql.
import { AREAS, LEVELS, levelName, levelOf } from './areas'
import { isHead } from './teams'

/** A head: an ops admin or admin, someone whose title says so, or whoever is in charge of an area. Mirrors wh_may_request. */
export const mayRequest = (m) => !!m && (!!m.isOwner || ['ops', 'admin'].includes(m.access) || isHead(m) || AREAS.some((a) => levelOf(m, a.key) === 'manage'))

/** The levels above the one someone has now. */
export const higherLevels = (m, area) => LEVELS.slice(LEVELS.indexOf(levelOf(m, area)) + 1)

export const accessTitle = (area, level) => `${AREAS.find((a) => a.key === area)?.label}: ${levelName(area, level)}`

/** Demo only: what the database does when a request comes in or is decided. */
export const demoRequestEffects = (db, row, was, uid) => {
  const at = new Date().toISOString()
  const tell = (memberId, title, body = '') => { db.notifications = [...db.notifications, { id: uid(), memberId, title, body, link: `/requests?show=${row.id}`, automationId: '', createdAt: at }] }
  if (!was) { tell(db.members.find((m) => m.isOwner)?.id, `Request from ${db.members.find((m) => m.id === row.memberId)?.name}: ${row.title}`, row.detail); return db }
  if (was.status === row.status) return db
  const status = row.kind === 'access' && row.status === 'Approved' ? 'Live' : row.status
  db.requests = db.requests.map((r) => (r.id === row.id ? { ...r, status, decidedAt: status === 'New' ? '' : r.decidedAt || at, liveAt: status === 'Live' ? at : '' } : r))
  if (row.kind === 'access' && status === 'Live') db.members = db.members.map((m) => (m.id === row.memberId ? { ...m, areas: { ...m.areas, [row.area]: row.level } } : m))
  if (status !== 'New') tell(row.memberId, `${{ Approved: 'Approved', Live: row.kind === 'access' ? 'Approved, you have it now' : 'Now in WorkHub', Declined: 'Not approved' }[status]}: ${row.title}`, row.answer)
  return db
}
