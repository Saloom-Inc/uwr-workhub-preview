import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { ChevronRight, Plus, Search, LogOut, X, Loader2, Sun, Moon, Contrast, ChevronsUpDown, Keyboard, PanelLeftClose, PanelLeftOpen, MoreHorizontal, ChevronDown, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { motion } from 'motion/react'
import Letterhead from './components/Letterhead'
import Robot from './components/Robot'
import ClickSpark from './components/reactbits/ClickSpark'
import { Avatar, EmptyState } from './components/ui'
import Dashboard from './pages/Dashboard'
import Projects from './pages/Projects'
import ProjectDetail from './pages/ProjectDetail'
import Workshops from './pages/Workshops'
import YearLong from './pages/YearLong'
import Competitions, { CompetitionDetail } from './pages/Competitions'
import Schools, { SchoolDetail } from './pages/Schools'
import Content from './pages/Content'
import Team from './pages/Team'
import Access from './pages/Access'
import Requests from './pages/Requests'
import CalendarPage from './pages/Calendar'
import Availability from './pages/Availability'
import Students from './pages/Students'
import StudentDetail from './pages/StudentDetail'
import Sessions from './pages/Sessions'
import Daily from './pages/Daily'
import Sales from './pages/Sales'
import Marketing from './pages/Marketing'
import ClassOverview from './pages/ClassOverview'
import StudentReport from './pages/StudentReport'
import Integrations from './pages/Integrations'
import Automations from './pages/Automations'
import Mission from './pages/Mission'
import Meetings, { MeetingDetail } from './pages/Meetings'
import CourseLibrary, { CourseSheet } from './pages/CourseLibrary'
import Issues from './pages/Issues'
import PortfolioTimeline from './pages/Timeline'
import IssueDrawer from './components/IssueDrawer'
import CreateIssue, { openCreate } from './components/CreateIssue'
import CommandPalette from './components/CommandPalette'
import { TrialReportDue } from './components/TrialDialogs'
import { useStore } from './data/store'
import { logout } from './components/AuthGate'
import Inbox from './components/Inbox'
import AskWorkHub from './components/AskWorkHub'
import Shortcuts, { openShortcuts } from './components/Shortcuts'
import { getThemeChoice, setStill, setTheme, useStill } from './data/theme'
import { today } from './data/dates'

import { NAV_ITEMS as NAV, canSee, navItemFor, pinnedFor } from './data/nav'

const titleFor = (pathname, projects) => {
  if (pathname.startsWith('/projects/')) {
    const p = projects.find((x) => x.id === pathname.split('/')[2])
    return ['Projects', p?.name]
  }
  if (pathname.startsWith('/competitions/')) return ['Competitions', 'Competition']
  if (pathname.startsWith('/schools/')) return ['Schools', 'School']
  if (pathname.startsWith('/students/')) return ['Students', pathname.endsWith('/report') ? 'Report' : 'Student']
  const hit = NAV.find((n) => (n.end ? pathname === n.to : (pathname === n.to || pathname.startsWith(n.to + '/'))))
  return [hit?.label ?? 'WorkHub']
}

const Moved = ({ to }) => <Navigate to={to + useLocation().search} replace />

const ROLE_LABEL = { admin: 'Admin', ops: 'Ops admin', trainer: 'Trainer', member: 'Member' }
const THEMES = [['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['minimal', Contrast, 'Minimal']]

function ThemeSwitch() {
  const [choice, setChoice] = useState(getThemeChoice)
  useEffect(() => {
    const on = () => setChoice(getThemeChoice())
    window.addEventListener('wh-theme', on)
    return () => window.removeEventListener('wh-theme', on)
  }, [])
  return (
    <SegmentedControl label="Theme" size="sm" layout="fill" value={choice} onChange={setTheme}>
      {THEMES.map(([k, Icon, label]) => <SegmentedControlItem key={k} value={k} label={label} icon={<Icon size={13} />} />)}
    </SegmentedControl>
  )
}

function UserMenu({ compact = false, up = false }) {
  const { me, memberName, live, myAccess, amTrainer, amOwner } = useStore()
  const [open, setOpen] = useState(false)
  const name = me ? memberName(me) : 'You'
  const still = useStill()
  useEffect(() => {
    if (!open) return undefined
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])
  const words = name.trim().split(/\s+/), initials = ((words[0]?.[0] || '?') + (words.length > 1 ? words.at(-1)[0] : '')).toUpperCase() // the letters on the round button
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={compact ? `${initials}, account menu, ${name}` : undefined} className={`flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left text-sm text-zinc-300 transition hover:bg-white/[0.06] ${compact ? 'justify-center' : ''}`}>
        <Avatar name={name} size="h-8 w-8" />
        {!compact && <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[13px] font-medium text-zinc-100">{name}</span>
          <span className="block text-[11px] text-zinc-500">{amOwner ? 'Owner' : ROLE_LABEL[myAccess] ?? 'Member'}{amTrainer && myAccess !== 'trainer' ? ', also trains' : ''}</span>
        </span>}
        {!compact && <ChevronsUpDown size={14} className="text-zinc-500" />}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className={`anim-pop panel absolute z-50 w-72 p-1.5 shadow-xl ${up ? 'bottom-12 left-0' : 'right-0 top-11'}`}>
            <p className="px-2.5 py-2 text-xs text-zinc-500">{live ? 'Live workspace, shared with the team' : 'Demo data, saved in this browser'}</p>
            <div className="px-1.5 pb-1.5"><ThemeSwitch /></div>
            <button onClick={() => setStill(!still)} aria-pressed={still} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-zinc-300 hover:bg-white/[0.06]">{still ? <Play size={15} /> : <Pause size={15} />} {still ? 'Play animations' : 'Pause animations'}</button>
            <button onClick={() => { setOpen(false); openShortcuts() }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-zinc-300 hover:bg-white/[0.06]"><Keyboard size={15} /> Keyboard shortcuts <kbd className="ml-auto rounded border border-zinc-700 px-1.5 font-sans text-[10px] text-zinc-500">?</kbd></button>
            {live && <button onClick={logout} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-zinc-300 hover:bg-white/[0.06]"><LogOut size={15} /> Log out</button>}
          </div>
        </>
      )}
    </div>
  )
}

function NavItem({ n: { to, label, icon: Icon, end }, collapsed, count }) {
  return (
    <NavLink key={to} to={to} end={end} title={collapsed ? label : undefined}
      className={`nav-item group relative flex h-10 items-center gap-3 rounded-md text-sm ${collapsed ? 'justify-center' : 'px-2.5'}`}>
      {({ isActive }) => (<>
        {isActive && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-md bg-sun" transition={{ type: 'spring', stiffness: 480, damping: 38 }} aria-hidden="true" />}
        <Icon size={18} className="relative" />
        {!collapsed && <span className="relative flex-1 truncate">{label}</span>}
        {count > 0 && (collapsed
          ? <span className="absolute -right-0.5 -top-0.5 rounded-full bg-sun px-1 text-[10px] font-semibold tabular-nums text-on-sun">{count}</span>
          : <span className={`relative rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${isActive ? 'bg-board text-board-type' : 'bg-board-tint-2 text-board-type'}`}>{count}</span>)}
      </>)}
    </NavLink>
  )
}

export default function App() {
  const { loading, error, clearError, projects, myAccess, can, isOps, isContent, amTrainer, inGrowth, myTeam, myTeams, me, myself, tasks, sessions, trials, leads, requests, amOwner, previewing, stopPreview, memberName, members } = useStore()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('wh-nav') === 'mini')
  const [moreWanted, setMoreWanted] = useState(() => localStorage.getItem('wh-more') === 'open')
  const allowed = (n) => canSee(n, myself || { access: myAccess, isOwner: false })
  const { pathname } = useLocation()
  // Name each page in the browser tab, and move the keyboard to its start when the page changes.
  const mainRef = useRef(null)
  const lastPath = useRef(pathname)
  const pageName = titleFor(pathname, projects).filter(Boolean).reverse().join(', ')
  useEffect(() => { document.title = `${pathname === '/mission' ? 'Mission Control' : pageName} | UWR WorkHub` }, [pathname, pageName])
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname])
  const hit = navItemFor(pathname)
  const closed = !!hit && hit.to !== '/' && !allowed(hit)
  if (pathname === '/mission' && !closed) return loading ? null : <Mission />
  const [section, page] = titleFor(pathname, projects)
  const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)
  const t0 = today()
  const counts = {
    '/issues': tasks.filter((t) => t.assigneeId === me && t.status !== 'Done').length,
    '/sessions': sessions.filter((s) => s.trainerId === me && s.status === 'Scheduled' && s.date <= t0).length + trials.filter((t) => (t.trainerId === me && t.status === 'Booked' && t.date <= t0) || (can('classes') && t.status === 'Requested')).length,
    '/sales': inGrowth ? leads.filter((l) => !['Paid', 'Active', 'Lost'].includes(l.status) && ((l.nextFollowUp && l.nextFollowUp <= t0) || (l.status === 'New' && l.enquiryDate < t0))).length : 0,
  }
  counts['/requests'] = amOwner ? requests.filter((r) => r.status === 'New').length : 0
  const pins = pinnedFor({ myself, myAccess, amTrainer, myTeam, myTeams, isContent: isContent && myself?.contentLead })
  const pinned = pins.map((to) => NAV.find((n) => n.to === to)).filter((n) => n && allowed(n))
  const more = NAV.filter((n) => allowed(n) && !pins.includes(n.to))
  const moreOpen = moreWanted || more.some((n) => n === hit)
  const toggleMore = () => { const next = !moreOpen; localStorage.setItem('wh-more', next ? 'open' : 'closed'); setMoreWanted(next) }
  const toggleNav = () => setCollapsed((c) => { localStorage.setItem('wh-nav', c ? 'full' : 'mini'); return !c })
  return (
    <ClickSpark sparkColor={['#ffcf45', '#0a7a4c']} sparkCount={8} sparkRadius={18} sparkSize={8} duration={360}>
    <div className="flex h-full">
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); mainRef.current?.focus() }}>Skip to the page</a>
      <aside aria-label="Sidebar" className={`sidebar theme-dark relative my-3 ml-3 hidden shrink-0 print:!hidden flex-col rounded-xl md:flex ${collapsed ? 'nav-mini w-[72px]' : 'w-[244px]'}`}>
        <div className={`relative flex h-[72px] items-center gap-2.5 ${collapsed ? 'justify-center px-2' : 'px-4'}`}>
          <Robot size={38} />
          {!collapsed && <div className="min-w-0 flex-1 leading-tight">
            <p className="font-display text-lg font-bold leading-tight tracking-tight text-board-type">WorkHub</p>
            <p className="truncate text-[11px] text-board-muted">Unique World Robotics</p>
          </div>}
          {!collapsed && <button onClick={toggleNav} title="Collapse sidebar" className="rounded-md p-1 text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"><PanelLeftClose size={16} /></button>}
        </div>
        {collapsed && <button onClick={toggleNav} title="Expand sidebar" className="mx-auto mb-1 rounded-md p-1.5 text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"><PanelLeftOpen size={16} /></button>}
        <nav aria-label="Pages" className={`relative flex-1 overflow-y-auto py-2 ${collapsed ? 'px-2' : 'px-3'}`}>
          {pinned.map((n) => <NavItem key={n.to} n={n} collapsed={collapsed} count={counts[n.to]} />)}
          {more.length > 0 && (<>
            <button onClick={toggleMore} aria-expanded={moreOpen} title={collapsed ? 'More pages' : undefined}
              className={`nav-item mt-3 flex h-10 w-full items-center gap-3 rounded-md text-sm ${collapsed ? 'justify-center' : 'px-2.5'}`}>
              <MoreHorizontal size={17} />
              {!collapsed && <span className="flex-1 text-left">More</span>}
              {!collapsed && <ChevronDown size={14} className={moreOpen ? 'rotate-180' : ''} />}
            </button>
            {moreOpen && more.map((n) => <NavItem key={n.to} n={n} collapsed={collapsed} count={counts[n.to]} />)}
          </>)}
        </nav>
        <div className={`relative border-t border-white/[0.08] ${collapsed ? 'p-2' : 'p-3'}`}>
          <UserMenu compact={collapsed} up />
          {!collapsed && <div className="mt-2 flex items-center justify-between px-1.5 text-[11px] text-zinc-500">
            <span>v5.5.2</span>
            <button onClick={openShortcuts} className="flex items-center gap-1 hover:text-zinc-300"><Keyboard size={12} /> Shortcuts</button>
          </div>}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-30 flex h-16 print:hidden shrink-0 items-center gap-3 bg-zinc-950 px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <span className={page ? 'text-zinc-500' : 'font-medium text-zinc-200'}>{section}</span>
            {page && <><ChevronRight size={14} className="text-zinc-500" /><span className="truncate font-medium text-zinc-200">{page}</span></>}
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={() => window.dispatchEvent(new Event('wh:palette'))}
              className="hidden h-9 w-64 items-center gap-2 rounded-md bg-zinc-900 px-3 text-sm text-zinc-500 shadow-[var(--shadow-stock)] transition-colors hover:text-zinc-300 sm:flex lg:w-80">
              <Search size={15} /> Search or jump to…
              <kbd className="ml-auto rounded border border-zinc-700 px-1.5 font-sans text-[10px] text-zinc-500">{isMac ? '⌘' : 'Ctrl'} K</kbd>
            </button>
            <Inbox />
            <span className="ml-1"><Button variant="primary" label="Create" icon={<Plus size={16} />} onClick={() => openCreate()} /></span>
            <div className="md:hidden"><UserMenu compact /></div>
          </div>
        </header>
        <nav aria-label="Pages" className="flex shrink-0 gap-1.5 overflow-x-auto px-3 pb-3 md:hidden print:hidden">
          {[...pinned, ...more].map(({ to, label, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm ${isActive ? 'bg-board font-medium text-sun' : 'bg-zinc-900 text-zinc-400'}`}>{label}</NavLink>
          ))}
        </nav>
        <main id="main" ref={mainRef} tabIndex={-1} className="flex-1 overflow-y-auto outline-none">
          <div key={pathname} className="anim-page mx-auto w-full max-w-[1480px] px-4 pb-36 pt-3 sm:px-6 lg:px-8">
          {/* Whatever page is printed or saved as PDF carries the logos. A student report has them already. */}
          {!pathname.endsWith('/report') && <Letterhead printOnly />}
          {error && (
            <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
              <span>{error}</span>
              <button onClick={clearError} aria-label="Dismiss"><X size={16} /></button>
            </div>
          )}
          {previewing && (
            <div role="status" className="mb-4 flex flex-wrap print:hidden items-center justify-between gap-3 rounded-lg border border-brand-500/40 bg-brand-500/10 px-4 py-3 text-sm text-zinc-200">
              <span><strong>Previewing as {memberName(previewing)}</strong>, {members.find((m) => m.id === previewing)?.team || 'no team'}. This is what they see. Changes are switched off.</span>
              <button onClick={stopPreview} className="btn-primary h-8 px-3 text-xs">Exit preview</button>
            </div>
          )}
          {loading ? <div role="status" className="flex h-64 items-center justify-center text-zinc-500"><Loader2 className="animate-spin" aria-hidden="true" /><span className="sr-only">Loading</span></div> : closed ? (
            <EmptyState text={`${hit.label} is not part of ${previewing ? `${memberName(previewing)}'s` : 'your'} WorkHub. Ask an admin if you need it.`} />
          ) : (
          <Routes>            <Route path="/" element={<Dashboard />} />
            <Route path="/issues" element={<Issues />} />
            <Route path="/timeline" element={<PortfolioTimeline />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:id" element={<ProjectDetail />} />
            <Route path="/workshops" element={<Workshops />} />
            <Route path="/year-long" element={<YearLong />} />
            <Route path="/competitions" element={<Competitions />} />
            <Route path="/competitions/:id" element={<CompetitionDetail />} />
            <Route path="/schools" element={<Schools />} />
            <Route path="/schools/:id" element={<SchoolDetail />} />
            {/* The old names, still in saved links and alerts. */}
            <Route path="/training" element={<Moved to="/workshops" />} />
            <Route path="/training-dashboard" element={<Moved to="/class-overview" />} />
            <Route path="/content" element={<Content />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/availability" element={<Availability />} />
            <Route path="/students" element={<Students />} />
            <Route path="/students/:id" element={<StudentDetail />} />
            <Route path="/students/:id/report" element={<StudentReport />} />
            <Route path="/sessions" element={<Sessions />} />
            <Route path="/daily" element={<Daily />} />
            <Route path="/sales" element={<Sales />} />
            <Route path="/marketing" element={<Marketing />} />
            <Route path="/class-overview" element={<ClassOverview />} />
            <Route path="/team" element={<Team />} />
            <Route path="/access" element={<Access />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/meetings" element={<Meetings />} />
            <Route path="/meetings/:id" element={<MeetingDetail />} />
            <Route path="/courses" element={<CourseLibrary />} />
            <Route path="/courses/:id" element={<CourseSheet />} />
            <Route path="/integrations" element={<Integrations />} />
            <Route path="/automations" element={isOps ? <Automations /> : <Dashboard />} />
          </Routes>
          )}
          </div>
        </main>
        <IssueDrawer />
        {!loading && <TrialReportDue />}
        <CreateIssue />
        <CommandPalette />
        <Shortcuts />
        {!loading && <AskWorkHub />}
      </div>
    </div>
    </ClickSpark>
  )
}
