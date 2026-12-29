// Who can do what, area by area. Mirrors wh_area_of in the database (supabase/v30_schools_photos.sql): change both together.
// A person has a usual level from their job (Trainer, Ops admin and so on). member.areas keeps only what the owner changed.
import { BookOpenText, Building2, FileText, FolderKanban, GraduationCap, Megaphone, Route, School, TrendingUp, Trophy } from 'lucide-react'
import { teamsOf } from './teams'

export const AREAS = [
  { key: 'workshops', label: 'Workshops', icon: GraduationCap, to: '/workshops', levels: ['none', 'view', 'manage'], does: 'Schedules workshops in schools and changes any of them. Others can still update a workshop they give themselves.' },
  { key: 'competitions', label: 'Competitions', icon: Trophy, to: '/competitions', levels: ['none', 'view', 'manage'], does: 'Adds competitions and teams, chooses coaches, registers students.', records: true },
  { key: 'yearlong', label: 'Year-long', icon: Route, to: '/year-long', levels: ['none', 'manage'], does: 'Makes the year plans, puts students on them and starts the next course.', records: true },
  { key: 'classes', label: 'Classes and students', icon: School, to: '/sessions', levels: ['none', 'view', 'manage'], does: 'Adds students, books and moves classes, books trials.', records: true },
  { key: 'schools', label: 'Schools', icon: Building2, to: '/schools', levels: ['none', 'view', 'manage'], does: 'Sets up after-school activities and school programs, and assigns the trainers. A trainer sees only the ones they are assigned to.' },
  { key: 'courses', label: 'Courses', icon: BookOpenText, to: '/courses', levels: ['view', 'manage'], does: 'Writes the course sheets, sets prices and decides what Sales can see.' },
  { key: 'content', label: 'Content', icon: FileText, to: '/content', levels: ['none', 'view', 'manage'], does: 'Runs the content library and the pipeline.' },
  { key: 'projects', label: 'Projects', icon: FolderKanban, to: '/projects', levels: ['view', 'manage'], does: 'Starts and deletes projects, adds tasks to any of them. A project’s own lead can do that in that project.' },
  { key: 'sales', label: 'Sales', icon: TrendingUp, to: '/sales', levels: ['none', 'manage'], does: 'Works with enquiries, fees and follow-ups, and asks for trials.' },
  { key: 'marketing', label: 'Marketing', icon: Megaphone, to: '/marketing', levels: ['none', 'manage'], does: 'Works with campaigns, the content calendar and the website log.' },
]
export const areaOf = (key) => AREAS.find((a) => a.key === key)

/** What a level is called in an area. */
export const levelName = (area, level) => (level === 'manage' ? (['sales', 'marketing'].includes(area) ? 'Works here' : 'In charge')
  : level === 'view' ? ({ classes: 'Own classes only', schools: 'Own schools only' }[area] || 'Can view') : 'No access')

/** The level that comes with someone's job, before the owner changes anything. */
export const usualLevel = (m, area) => {
  if (!m) return 'none'
  if (m.access === 'admin') return 'manage'
  const teams = teamsOf(m), trainer = m.access === 'trainer' || !!m.isTrainer
  if (area === 'sales' || area === 'marketing') return teams.includes('Sales') || teams.includes('Marketing') ? 'manage' : 'none'
  if (m.access === 'ops') return 'manage'
  if (area === 'classes' || area === 'schools') return trainer ? 'view' : 'none'
  if (area === 'competitions') return trainer || teams.includes('Competitions') ? 'view' : 'none'
  if (area === 'yearlong') return 'none'
  if (area === 'content' && m.contentLead) return 'manage'
  if (area === 'workshops' || area === 'content') return trainer || m.contentLead || teams.includes('Operations') || teams.includes('Technical') ? 'view' : 'none'
  return 'view'
}
export const levelOf = (m, area) => (m && m.access !== 'admin' && m.areas?.[area]) || usualLevel(m, area)

/** The levels to offer for a person: a trainer always keeps their own classes. */
export const levelsFor = (m, area) => areaOf(area).levels.filter((l) => !(area === 'classes' && l !== 'manage' && l !== usualLevel({ ...m, access: m.access === 'ops' ? (m.isTrainer ? 'trainer' : 'member') : m.access }, 'classes')))

/** The areas to save after setting a level: a level that is the usual one is not kept. */
export const withLevel = (m, area, level) => {
  const next = { ...(m.areas || {}) }
  if (level === usualLevel(m, area)) delete next[area]; else next[area] = level
  return next
}
