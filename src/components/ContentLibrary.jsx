// The content library: browse and search the teaching files kept in Google Drive, without leaving WorkHub.
// The database holds names and links only. Google still decides who can open each file.
import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, ExternalLink, File, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, FolderPlus, Loader2, Presentation, RefreshCw, Search, Unplug } from 'lucide-react'
import { useStore } from '../data/store'
import { supabase } from '../data/supabase'
import { connectGoogle, contentCall, takeGoogleResult } from '../data/google'
import { fmtDate } from '../data/dates'
import { DEMO_FILES, DEMO_SOURCES } from '../data/demoContent'
import { EmptyState, Modal } from './ui'

const KINDS = [
  [/presentation|powerpoint/, Presentation, '#ffcf45', 'Slides'], [/spreadsheet|excel|csv/, FileSpreadsheet, '#8fe0b8', 'Sheet'],
  [/^video/, FileVideo, '#ffab7a', 'Video'], [/^image/, FileImage, '#f8c6dc', 'Picture'],
  [/pdf/, FileText, '#ffab7a', 'PDF'], [/document|word|^text/, FileText, '#8ccbf5', 'Document'], [/folder/, Folder, '#c3b3f5', 'Folder'],
]
const kindOf = (mime) => KINDS.find(([re]) => re.test(mime)) ?? [null, File, '#c3b3f5', 'File']
const LIMIT = 200

/** Google's own small viewer. It needs the reader to be signed in to Google with access to the file. */
const viewer = (f) => {
  const own = f.mime.match(/google-apps\.(document|spreadsheet|presentation)$/)?.[1]
  const id = f.url.match(/open\?id=([\w-]+)/)?.[1] ?? f.id
  return own ? `https://docs.google.com/${own === 'spreadsheet' ? 'spreadsheets' : own}/d/${id}/preview` : `https://drive.google.com/file/d/${id}/preview`
}

async function listFiles({ live, sourceId, parentId, find }) {
  if (!live) {
    const rows = DEMO_FILES.filter((f) => (find ? !f.is_folder && f.name.toLowerCase().includes(find.toLowerCase()) : f.source_id === sourceId && f.parent_id === parentId))
    return { rows }
  }
  let q = supabase.from('wh_content_files').select('*').order('is_folder', { ascending: false }).order('name').limit(LIMIT)
  q = find ? q.ilike('name', `%${find.replace(/[\\%_]/g, '\\$&')}%`) : q.eq('source_id', sourceId).eq('parent_id', parentId)
  const { data, error } = await q
  return { rows: data ?? [], error: error?.message }
}

export default function ContentLibrary() {
  const { live, isContent, members, me, previewing } = useStore()
  const [sources, setSources] = useState(live ? null : DEMO_SOURCES)
  const [path, setPath] = useState([]) // [{ source, id, name }]
  const [q, setQ] = useState('')
  const [found, setFound] = useState({ key: '', rows: [] })
  const [open, setOpen] = useState(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [turn, setTurn] = useState(0)
  const manage = isContent && !previewing

  const loadSources = useCallback(async () => {
    if (!live) return
    const { data } = await supabase.from('wh_content_sources').select('*').order('created_at')
    setSources(data ?? [])
  }, [live])
  useEffect(() => { loadSources() }, [loadSources]) // eslint-disable-line react-hooks/set-state-in-effect

  // Back from Google: say what happened and carry on with the folder link.
  useEffect(() => {
    if (!live) return undefined
    const onResult = () => {
      const r = takeGoogleResult()
      if (!r) return
      if (r.error) setNote(r.error)
      else setAdding(true)
    }
    onResult()
    window.addEventListener('wh-google', onResult)
    return () => window.removeEventListener('wh-google', onResult)
  }, [live])

  // With one shared folder, open it straight away.
  const at = path.length ? path : sources?.length === 1 ? [{ source: sources[0], id: sources[0].folder_id, name: sources[0].name }] : []
  const here = at[at.length - 1]
  const find = q.trim().length > 1 ? q.trim() : ''
  const key = find ? `find ${find}` : here ? `${here.source.id} ${here.id}` : ''
  const sourceId = here?.source.id, parentId = here?.id

  useEffect(() => {
    if (!key) return undefined
    let current = true
    const t = setTimeout(async () => {
      const r = await listFiles({ live, sourceId, parentId, find })
      if (current) { setFound({ key, rows: r.rows }); if (r.error) setNote(r.error) }
    }, find ? 250 : 0)
    return () => { current = false; clearTimeout(t) }
  }, [key, live, sourceId, parentId, find, turn])

  // The course sheets fill themselves from the overview files in the library.
  const fillCourses = async (first) => {
    if (!live) return
    setNote(`${first} Reading the course overviews.`)
    try {
      const { filled } = await contentCall('courses')
      setNote(`${first} ${filled ? `${filled} course ${filled === 1 ? 'sheet' : 'sheets'} filled in from the overview files. Check them on the Courses page.` : 'No new course details found in the overview files.'}`)
    } catch (e) { setNote(`${first} ${e.message}`) }
  }
  const run = async (job, s) => {
    setBusy(job + s.id); setNote('')
    try {
      const r = await contentCall(job, { source_id: s.id })
      setNote(job === 'remove' ? `${s.name} is no longer listed here. The files are still in Google Drive.` : `Up to date: ${r.files} files.`)
      if (job === 'remove') setPath([])
      setTurn((n) => n + 1)
      if (job === 'refresh') await fillCourses(`Up to date: ${r.files} files.`)
    } catch (e) { setNote(e.message) }
    await loadSources(); setBusy('')
  }

  if (!sources) return <p role="status" className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 size={15} className="animate-spin" /> Loading the library</p>
  const folders = found.key === key ? found.rows.filter((f) => f.is_folder) : []
  const files = found.key === key ? found.rows.filter((f) => !f.is_folder) : []

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {sources.length > 0 && (
          <div className="relative w-full sm:w-80">
            <Search size={15} aria-hidden="true" className="absolute left-3 top-3 text-zinc-500" />
            <input aria-label="Search all files" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all files" className="input pl-9" />
          </div>
        )}
        {manage && sources.length > 0 && <button className="btn-ghost" onClick={() => setAdding(true)}><FolderPlus size={16} /> Add Drive folder</button>}
      </div>
      {note && <p role="status" className="mb-4 text-sm text-zinc-300">{note}</p>}

      {!sources.length ? (
        <div className="panel flex flex-col items-start gap-4 p-6">
          <span className="flex h-14 w-14 items-center justify-center rounded-md text-on-sun" style={{ background: '#ffcf45' }}><FolderPlus size={26} aria-hidden="true" /></span>
          <div className="max-w-xl">
            <h2 className="font-display text-xl font-bold tracking-tight">Bring your Drive content here</h2>
            <p className="mt-1 text-sm text-zinc-400">{manage ? 'Choose the Google Drive folder that holds your teaching content. Everyone who teaches can then browse, search and open it from this page.' : 'The head of content has not added the Drive folder yet.'}</p>
          </div>
          {manage && <button className="btn-primary" onClick={() => setAdding(true)}><FolderPlus size={16} /> Add Drive folder</button>}
        </div>
      ) : !key ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {sources.map((s) => (
            <li key={s.id}><button className="panel lift flex h-full w-full items-center gap-4 p-4 text-left" onClick={() => setPath([{ source: s, id: s.folder_id, name: s.name }])}>
              <KindTile mime="folder" /><span className="min-w-0"><span className="block truncate font-display text-lg font-bold tracking-tight">{s.name}</span><span className="text-sm text-zinc-500">{s.files} files</span></span>
            </button></li>
          ))}
        </ul>
      ) : (
        <>
          {find ? <h2 className="mb-4 font-display text-xl font-bold tracking-tight">Files with “{find}”</h2> : (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <nav aria-label="Folder" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
                {sources.length > 1 && <><button className="rounded px-1 text-zinc-400 hover:underline" onClick={() => setPath([])}>All folders</button><ChevronRight size={14} aria-hidden="true" className="text-zinc-500" /></>}
                {at.map((p, i) => i === at.length - 1
                  ? <h2 key={p.id} className="font-display text-xl font-bold tracking-tight">{p.name}</h2>
                  : <span key={p.id} className="flex items-center gap-1"><button className="rounded px-1 text-zinc-400 hover:underline" onClick={() => setPath(at.slice(0, i + 1))}>{p.name}</button><ChevronRight size={14} aria-hidden="true" className="text-zinc-500" /></span>)}
              </nav>
              <SourceTools s={sources.find((x) => x.id === here.source.id) ?? here.source} manage={manage && live} busy={busy} run={run} />
            </div>
          )}
          {folders.length > 0 && (
            <ul className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {folders.map((f) => (
                <li key={f.source_id + f.id}><button className="panel lift flex h-full w-full items-center gap-3 p-3 text-left" onClick={() => {
                  const s = sources.find((x) => x.id === f.source_id)
                  // From a search the folders above are not known, so start the trail at the shared folder.
                  setPath(find ? [{ source: s, id: s.folder_id, name: s.name }, { source: s, id: f.id, name: f.name }] : [...at, { source: s, id: f.id, name: f.name }]); setQ('')
                }}><KindTile mime="folder" /><span className="min-w-0 break-words font-medium leading-snug text-zinc-100">{f.name}</span></button></li>
              ))}
            </ul>
          )}
          {files.length > 0 && (
            <ul className="panel divide-y divide-zinc-700/70">
              {files.map((f) => (
                <li key={f.source_id + f.id} className="flex items-center gap-3 px-4 py-3">
                  <KindTile mime={f.mime} />
                  <button className="min-w-0 flex-1 rounded text-left hover:underline" onClick={() => setOpen(f)}>
                    <span className="block break-words font-medium leading-snug text-zinc-100">{f.name}</span>
                    <span className="block text-xs text-zinc-500">{[kindOf(f.mime)[3], f.modified_at && `changed ${fmtDate(String(f.modified_at).slice(0, 10))}`].filter(Boolean).join(', ')}</span>
                  </button>
                  <a href={f.url} target="_blank" rel="noreferrer" aria-label={`Open in Drive: ${f.name}`} className="btn-ghost shrink-0"><ExternalLink size={15} aria-hidden="true" /><span className="hidden sm:inline">Open in Drive</span></a>
                </li>
              ))}
            </ul>
          )}
          {found.key !== key ? <p role="status" className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 size={15} className="animate-spin" /> Loading</p>
            : !found.rows.length ? <EmptyState text={find ? 'No files match.' : 'This folder is empty.'} />
              : found.rows.length === LIMIT && <p className="mt-3 text-sm text-zinc-500">Showing the first {LIMIT}. Search by name to find the rest.</p>}
        </>
      )}

      <Modal open={!!open} title={open?.name ?? ''} onClose={() => setOpen(null)} width={960}>
        {open && <>
          {live ? <iframe title={open.name} src={viewer(open)} allow="fullscreen" className="aspect-[4/3] w-full rounded-lg border-0 bg-zinc-800" /> : <p className="flex aspect-[2/1] items-center justify-center rounded-lg bg-zinc-800 p-6 text-center text-sm text-zinc-400">The file shows here on the live site.</p>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-zinc-400">Nothing showing? Sign in to Google with the account that can open this file.</p>
            <a href={open.url} target="_blank" rel="noreferrer" className="btn-primary"><ExternalLink size={15} aria-hidden="true" /> Open in Drive</a>
          </div>
        </>}
      </Modal>
      {adding && <AddFolder email={members.find((m) => m.id === me)?.email} live={live} onClose={() => setAdding(false)} onDone={(r) => { setAdding(false); const said = `${r.name} is in the library: ${r.files} files.`; setNote(said); setPath([]); setTurn((n) => n + 1); loadSources(); fillCourses(said) }} />}
    </>
  )
}

function KindTile({ mime }) {
  const [, Icon, ground] = kindOf(mime)
  return <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-on-sun" style={{ background: ground }}><Icon size={20} aria-hidden="true" /></span>
}

function SourceTools({ s, manage, busy, run }) {
  const [sure, setSure] = useState(false)
  const when = s.synced_at && new Date(s.synced_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-500">
      <span>{s.error ? <span className="text-amber-400">{s.error}</span> : `${s.files} files${when ? `, checked ${when}` : ''}`}</span>
      {manage && (sure ? <>
        <span className="text-zinc-300">Stop listing {s.name}?</span>
        <button className="btn-ghost text-rose-400" disabled={!!busy} onClick={() => run('remove', s)}>Yes, remove</button>
        <button className="btn-ghost" onClick={() => setSure(false)}>Keep</button>
      </> : <>
        <button className="btn-ghost" disabled={!!busy} onClick={() => run('refresh', s)}><RefreshCw size={15} aria-hidden="true" className={busy === `refresh${s.id}` ? 'animate-spin' : ''} /> Check for new files</button>
        <button className="btn-ghost" aria-label={`Remove ${s.name} from the library`} disabled={!!busy} onClick={() => setSure(true)}><Unplug size={15} aria-hidden="true" /></button>
      </>)}
    </div>
  )
}

/** Two steps: allow WorkHub to see the file list, then paste the folder link. */
function AddFolder({ email, live, onClose, onDone }) {
  const [st, setSt] = useState(live ? null : { connected: true, content: true, google_email: 'content@example.com' })
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (live) contentCall('status').then(setSt).catch((e) => { setErr(e.message); setSt({}) }) }, [live])

  const connect = async () => { setBusy(true); try { await connectGoogle({ content: true, email }) } catch (e) { setErr(e.message); setBusy(false) } }
  const add = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    if (!live) { onDone({ name: 'Sample folder', files: 0 }); return }
    try { onDone(await contentCall('connect', { url })) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal open title="Add Drive folder" onClose={busy ? () => {} : onClose}>
      {!st ? <p role="status" className="flex items-center gap-2 py-4 text-sm text-zinc-500"><Loader2 size={15} className="animate-spin" /> Checking your Google account</p> : !st.content ? (
        <div className="space-y-4">
          <p className="text-sm text-zinc-300">First, let WorkHub read your Drive files. Choose <b>{email || 'your work account'}</b> on the Google page and tick every box.</p>
          <p className="text-sm text-zinc-500">WorkHub lists the folder you add next and opens the course overview files to fill in the course sheets. It cannot change or delete anything in Drive.</p>
          {err && <p role="alert" className="text-sm text-rose-400">{err}</p>}
          <div className="flex justify-end"><button className="btn-primary" disabled={busy} onClick={connect}>{busy && <Loader2 size={15} className="animate-spin" />} Connect Google</button></div>
        </div>
      ) : (
        <form onSubmit={add} className="space-y-4">
          <div>
            <label className="label" htmlFor="cl-url">Link of the Google Drive folder</label>
            <input id="cl-url" required className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/drive/folders/..." />
            <p className="mt-2 text-sm text-zinc-500">The folder must be shared with {st.google_email}. Add only the main folder. Every folder and file inside comes with it.</p>
          </div>
          {err && <p role="alert" className="text-sm text-rose-400">{err}</p>}
          <div className="flex items-center justify-end gap-3">
            {busy && <span role="status" className="text-sm text-zinc-500">Reading the folder, this can take a minute or two</span>}
            <button className="btn-primary" disabled={busy || !url.trim()}>{busy && <Loader2 size={15} className="animate-spin" />} Add folder</button>
          </div>
        </form>
      )}
    </Modal>
  )
}
