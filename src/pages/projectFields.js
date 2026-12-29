import { levelOf } from '../data/areas'
import { PROJECT_STATUSES, TEAMS } from '../data/constants'

/** With `leadId`, that person is the lead and nobody else can be chosen: only whoever works in Projects decides who leads. */
export const projectFields = (members, leadId) => [
  { name: 'name', label: 'Project name', required: true, full: true },
  { name: 'key', label: 'Key (e.g. GRN, used in issue numbers)' },
  { name: 'client', label: 'Client or school' },
  { name: 'team', label: 'Team', type: 'select', options: TEAMS },
  { name: 'status', label: 'Status', type: 'select', options: PROJECT_STATUSES },
  { name: 'ownerId', label: 'Lead', type: 'select', allowEmpty: !leadId, options: members.filter((m) => !leadId || m.id === leadId).map((m) => ({ value: m.id, label: m.name })) },
  { name: 'start', label: 'Start date', type: 'date' },
  { name: 'due', label: 'Due date', type: 'date' },
  { name: 'description', label: 'Description', type: 'textarea' },
]

const headsOf = (members, except) => members.filter((m) => m.access !== 'admin' && m.id !== except && levelOf(m, 'projects') === 'manage').map((m) => m.name)
const ownerOf = (members, except) => members.filter((m) => m.isOwner && m.id !== except).map((m) => m.name)
/** Everyone above a project's lead: whoever is in charge of Projects, then the owner. */
export const projectHeads = (members, leadId) => [...headsOf(members, leadId), ...ownerOf(members, leadId)]
/** The same as steps: "Akhila", then "Mukhtar". Someone in charge of Projects who leads it answers to the owner only. */
export const projectChain = (members, leadId) => {
  const lead = members.find((m) => m.id === leadId), top = lead && levelOf(lead, 'projects') === 'manage'
  return [lead?.isOwner || top ? '' : headsOf(members, leadId).join(' or '), ...ownerOf(members, leadId)].filter(Boolean)
}
