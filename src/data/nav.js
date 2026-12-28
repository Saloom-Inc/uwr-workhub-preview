import { TEAMS } from './constants'
import { ListChecks, GanttChart, Rocket, LayoutDashboard, FolderKanban, GraduationCap, FileText, Users, CalendarDays, Plug, CalendarClock, School, CalendarCheck, BarChart3, NotebookPen, TrendingUp, Megaphone, Zap, UsersRound, BookOpenText, Route, Trophy } from 'lucide-react'

// Sidebar sections.
export const SECTIONS = [
  { title: '', items: [
    { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
    { to: '/issues', label: 'Issues', icon: ListChecks },
    { to: '/timeline', label: 'Timeline', icon: GanttChart },
    { to: '/projects', label: 'Projects', icon: FolderKanban },
    { to: '/meetings', label: 'Meetings', icon: UsersRound },
    { to: '/courses', label: 'Courses', icon: BookOpenText },
  ] },
  { title: 'Delivery', items: [
    { to: '/workshops', label: 'Workshops', icon: GraduationCap, delivery: true },
    { to: '/content', label: 'Content', icon: FileText, delivery: true },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
    { to: '/daily', label: 'My day', icon: NotebookPen },
    { to: '/class-overview', label: 'Class overview', icon: BarChart3, roles: ['trainer', 'ops', 'admin'] },
    { to: '/students', label: 'Students', icon: School, roles: ['trainer', 'ops', 'admin'] },
    { to: '/year-long', label: 'Year-long', icon: Route, roles: ['ops', 'admin'] },
    { to: '/competitions', label: 'Competitions', icon: Trophy, roles: ['trainer', 'ops', 'admin'] },
    { to: '/sessions', label: 'Sessions', icon: CalendarCheck, roles: ['trainer', 'ops', 'admin'] },
    { to: '/availability', label: 'Availability', icon: CalendarClock, delivery: true },
  ] },
  { title: 'Growth', items: [
    { to: '/sales', label: 'Sales', icon: TrendingUp, growth: true },
    { to: '/marketing', label: 'Marketing', icon: Megaphone, growth: true },
  ] },
  { title: 'Organisation', items: [
    { to: '/team', label: 'Team', icon: Users },
    { to: '/automations', label: 'Automations', icon: Zap, roles: ['ops', 'admin'] },
    { to: '/integrations', label: 'Integrations', icon: Plug },
    { to: '/mission', label: 'Mission Control', icon: Rocket, roles: ['ops', 'admin'] },
  ] },
]

export const NAV_ITEMS = SECTIONS.flatMap((s) => s.items)

export const pageMeta = (pathname) => {
  const hit = NAV_ITEMS.find((n) => (n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(n.to + '/')))
  return hit ? { icon: hit.icon, to: hit.to } : null
}

// People on these teams work on growth, not delivery: they don't get the training pages
// (Workshops, Content, Availability) unless they are also trainers or managers.
export const GROWTH_TEAMS = ['Sales', 'Marketing']

/**
 * Whether a nav item is open to this person (the same rule for the sidebar, the search palette and page guards).
 * Takes { myAccess, amTrainer, inGrowth, myTeam, myTeams }, as useStore() gives them.
 */
export const canSee = (n, { myAccess, amTrainer, inGrowth, myTeam, myTeams = [myTeam] }) => {
  if (n.growth) return inGrowth
  const manager = myAccess === 'ops' || myAccess === 'admin'
  if (n.delivery && !manager && !amTrainer && GROWTH_TEAMS.includes(myTeam) && !myTeams.some((t) => TEAMS.includes(t) && !GROWTH_TEAMS.includes(t))) return false
  return !n.roles || n.roles.includes(myAccess) || (amTrainer && n.roles.includes('trainer'))
}

/**
 * The few pages each person keeps up front in the sidebar, in order. Everything else they can open
 * sits under a closed "More" section (Mukhtar, Dec 27: "too much, need to simplify").
 */
export const pinnedFor = (who) => {
  const pins = mainPins(who)
  // Someone who also works for Sales or Marketing gets that page up front too.
  const also = who.myAccess === 'admin' ? [] : GROWTH_TEAMS.filter((t) => who.myTeams?.includes(t)).map((t) => `/${t.toLowerCase()}`).filter((p) => !pins.includes(p))
  return [...pins.slice(0, 2), ...also, ...pins.slice(2)]
}
const mainPins = ({ myAccess, amTrainer, myTeam, isContent }) => {
  if (myAccess === 'ops') return ['/', '/daily', '/issues', '/projects', '/meetings', '/sessions', '/students', '/year-long', '/competitions', '/courses', '/content', '/team']
  if (myAccess === 'admin') return ['/', '/daily', '/issues', '/projects', '/meetings', '/sessions', '/students', '/year-long', '/competitions', '/courses', '/sales', '/marketing', '/team']
  if (isContent) return ['/', '/daily', '/content', '/projects', '/courses', '/issues', ...(amTrainer ? ['/sessions', '/students', '/availability'] : [])]
  if (GROWTH_TEAMS.includes(myTeam)) {
    // Someone in Sales or Marketing who also trains keeps their team page first, then their classes.
    return ['/', '/daily', `/${myTeam.toLowerCase()}`, '/courses', '/meetings', '/issues', ...(amTrainer ? ['/sessions', '/availability'] : [])]
  }
  if (amTrainer || myAccess === 'trainer') return ['/', '/daily', '/sessions', '/students', '/competitions', '/availability', '/issues']
  return ['/', '/issues', '/projects', '/daily', '/meetings']
}

/** The nav item a path belongs to, for guarding pages someone opens by link. */
export const navItemFor = (pathname) => NAV_ITEMS.find((n) => (n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(n.to + '/')))

/** Sample people for the "Who sees what" table. */
export const PERSONAS = [
  { key: 'admin', label: 'Admin', view: { myAccess: 'admin', amTrainer: false, inGrowth: true, myTeam: 'Operations' } },
  { key: 'ops', label: 'Ops admin', view: { myAccess: 'ops', amTrainer: false, inGrowth: false, myTeam: 'Operations' } },
  { key: 'trainer', label: 'Trainer', view: { myAccess: 'trainer', amTrainer: true, inGrowth: false, myTeam: 'Technical' } },
  { key: 'member', label: 'Technical or Operations member', view: { myAccess: 'member', amTrainer: false, inGrowth: false, myTeam: 'Technical' } },
  { key: 'sales', label: 'Sales member', view: { myAccess: 'member', amTrainer: false, inGrowth: true, myTeam: 'Sales' } },
  { key: 'marketing', label: 'Marketing member', view: { myAccess: 'member', amTrainer: false, inGrowth: true, myTeam: 'Marketing' } },
]
