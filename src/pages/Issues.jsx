import { Check, Circle, Hammer, Plus, ScanEye } from 'lucide-react'
import { TASK_STATUSES } from '../data/constants'
import { useStore } from '../data/store'
import { PageHeader } from '../components/ui'
import { FilterBar, IssueList, useIssueFilter } from '../components/issues'
import { openCreate } from '../components/CreateIssue'
import { ImportButton, ExportButton } from '../components/ImportExport'

const LOOK = { 'To do': [Circle, '#8ccbf5', '#10231b'], 'In progress': [Hammer, '#ffcf45', '#10231b'], Review: [ScanEye, '#c3b3f5', '#10231b'], Done: [Check, '#0a7a4c', '#ffffff'] }

export default function Issues() {
  const { tasks, me } = useStore()
  const { filter, setFilter, filtered } = useIssueFilter(tasks, { withProject: true })
  const mineOpen = tasks.filter((t) => t.assigneeId === me && t.status !== 'Done').length
  return (
    <>
      <PageHeader
        title="Issues"
        subtitle={`${tasks.length} issues across all projects${me ? `, ${mineOpen} open and assigned to you` : ''}. Press C to create, Ctrl/Cmd+K to search.`}
        action={
          <div className="flex flex-wrap gap-2">
            <ImportButton />
            <ExportButton issues={filtered} />
            <button className="btn-primary" onClick={() => openCreate()}><Plus size={16} /> Create issue</button>
          </div>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4" role="group" aria-label="Status">
        {TASK_STATUSES.map((st) => {
          const [Icon, ground, ink] = LOOK[st] || LOOK['To do']
          const on = filter.status === st
          return (
            <button key={st} aria-pressed={on} onClick={() => setFilter((f) => ({ ...f, status: on ? '' : st }))} className={`panel lift flex items-center gap-4 p-4 text-left ${on ? 'ring-2 ring-brand-500' : ''}`}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md" style={{ background: ground, color: ink }}><Icon size={22} aria-hidden="true" /></span>
              <span><span className="figure block text-3xl leading-none text-zinc-100">{tasks.filter((t) => t.status === st).length}</span><span className="text-sm text-zinc-500">{st}</span></span>
            </button>
          )
        })}
      </div>
      <FilterBar filter={filter} setFilter={setFilter} showProject />
      <IssueList issues={filtered} showProject />
    </>
  )
}
