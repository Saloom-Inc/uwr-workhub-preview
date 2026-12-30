import { Sparkles } from 'lucide-react'
import { useAutoUpdate } from '../data/autoUpdate'

/** Loads a new version of WorkHub by itself, and says so while it waits for someone to finish. */
export default function AutoUpdate() {
  const { ready, load } = useAutoUpdate()
  return (
    <div role="status" className="fixed bottom-4 left-4 right-20 z-40 print:hidden sm:right-auto sm:max-w-md">
      {ready && (
        <div className="panel anim-pop flex items-center gap-4 px-4 py-4 text-sm text-zinc-200 shadow-xl">
          <Sparkles size={20} aria-hidden="true" className="shrink-0 text-brand-400" />
          <span className="min-w-0 flex-1">A new version of WorkHub is ready. It opens by itself when you finish here.</span>
          <button type="button" onClick={load} className="btn-primary h-8 shrink-0 px-4 text-xs">Update now</button>
        </div>
      )}
    </div>
  )
}
