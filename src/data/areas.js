// Who can do what, area by area. Mirrors wh_area_of in the database (supabase/v31_access_levels.sql): change both together.
// A person has a usual level from their job (Trainer, Ops admin and so on). member.areas keeps only what the owner changed.
import { BookOpenText, Building2, FileText, FolderKanban, GraduationCap, Megaphone, Route, School, TrendingUp, Trophy } from 'lucide-react'
import { isHead, teamsOf } from './teams'

export const AREAS = [
  { key: 'workshops', label: 'Workshops', icon: GraduationCap, to: '/workshops', does: 'Schedules workshops in schools and changes any of them. Others can still update a workshop they give themselves.', own: 'Own workshops only', ownIs: 'the workshops they give' },
  { key: 'competitions', label: 'Competitions', icon: Trophy, to: '/competitions', does: 'Adds competitions and teams, chooses coaches, registers students.', records: true, own: 'Own teams only', ownIs: 'the competitions and teams they coach' },
  { key: 'yearlong', label: 'Year-long', icon: Route, to: '/year-long', does: 'Makes the year plans, puts students on them and starts the next course.', records: true, own: 'Own students only', ownIs: 'the year plans of students they teach' },
  { key: 'classes', label: 'Classes and students', icon: School, to: '/sessions', does: 'Adds students, books and moves classes, books trials.', records: true, own: 'Own classes only', ownIs: 'the classes, trials and students they teach' },
  { key: 'schools', label: 'Schools', icon: Building2, to: '/schools', does: 'Sets up after-school activities and school programs, and assigns the trainers. A trainer sees only the ones they are assigned to.', own: 'Own schools only', ownIs: 'the schools they are assigned to' },
  { key: 'courses', label: 'Courses', icon: BookOpenText, to: '/courses', does: 'Writes the course sheets, sets prices and decides what Sales can see.', own: 'Own courses only', ownIs: 'the courses they teach' },
  { key: 'content', label: 'Content', icon: FileText, to: '/content', does: 'Runs the content library and the pipeline.', own: 'Own items only', ownIs: 'the content they write or review' },
  { key: 'projects', label: 'Projects', icon: FolderKanban, to: '/projects', does: 'Heads all projects: chooses who leads each one, adds tasks to any, deletes them. Anyone who can open Projects can start one and lead it.', own: 'Own projects only', ownIs: 'the projects they lead or have a task in' },
  { key: 'sales', label: 'Sales', icon: TrendingUp, to: '/sales', does: 'Works with enquiries, fees and follow-ups, and asks for trials.', own: 'Own enquiries only', ownIs: 'the enquiries they own' },
  { key: 'marketing', label: 'Marketing', icon: Megaphone, to: '/marketing', does: 'Works with campaigns, the content calendar and the website log.', own: 'Own work only', ownIs: 'the posts, activities and website changes they own' },
]
export const areaOf = (key) => AREAS.find((a) => a.key === key)

/** Every option, the same five in every area. */
export const LEVELS = ['none', 'own', 'view', 'work', 'manage']
/** What a level is called in an area. */
export const levelName = (area, level) => ({ own: areaOf(area).own, view: 'Can view', work: 'Works here', manage: 'In charge' }[level] || 'No access')
/** What a level lets someone do, in one line. */
export const levelMeans = (area, level) => ({
  none: 'The page is hidden. Work given to them personally still reaches them.',
  own: `Sees and updates only ${areaOf(area).ownIs}.`,
  view: area === 'competitions' ? 'Sees everything except the students, and changes nothing.' : 'Sees everything, and changes only what is given to them.',
  work: 'Adds and changes everything. Can’t delete, and gets no alerts for the area.',
  manage: 'Does everything, can delete, and gets the alerts.',
}[level])

/** The level that comes with someone's job, before the owner changes anything. */
export const usualLevel = (m, area) => {
  if (!m) return 'none'
  if (m.access === 'admin') return 'manage'
  const teams = teamsOf(m), trainer = m.access === 'trainer' || !!m.isTrainer
  if (area === 'sales' || area === 'marketing') return m.team?.toLowerCase() === area && isHead(m) ? 'manage' : teams.includes('Sales') || teams.includes('Marketing') ? 'work' : 'none'
  if (m.access === 'ops') return 'manage'
  if (area === 'classes' || area === 'schools') return trainer ? 'own' : 'none'
  if (area === 'competitions') return trainer || teams.includes('Competitions') ? 'view' : 'none'
  if (area === 'yearlong') return 'none'
  if (area === 'content' && m.contentLead) return 'manage'
  if (area === 'workshops' || area === 'content') return trainer || m.contentLead || teams.includes('Operations') || teams.includes('Technical') ? 'view' : 'none'
  return 'view'
}
export const levelOf = (m, area) => (m && m.access !== 'admin' && m.areas?.[area]) || usualLevel(m, area)

// The questions the pages ask about a level. Mirrors wh_manages, wh_leads_area and wh_sees.
export const mayWork = (l) => l === 'work' || l === 'manage'
export const maySee = (l) => l === 'view' || mayWork(l)

/** The areas to save after setting a level: a level that is the usual one is not kept. */
export const withLevel = (m, area, level) => {
  const next = { ...(m.areas || {}) }
  if (level === usualLevel(m, area)) delete next[area]; else next[area] = level
  return next
}
