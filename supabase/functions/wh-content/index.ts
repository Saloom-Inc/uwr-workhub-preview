// WorkHub content library: lists the names and links of the files in one Google Drive folder for the Content page.
// It also reads each course's overview file and fills the empty boxes of the course sheet from it (see overview.ts).
// It uses the Google connection stored by wh-google (wh_google_tokens) and needs drive.readonly,
// which only the Content page asks for. It never changes anything in Drive.
//   Logged-in member: status. Content managers: connect {url}, refresh {source_id}, remove {source_id}, courses {course_id}.
//   Cron (x-wh-cron secret): refresh, then courses.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { unzipSync, strFromU8 } from 'npm:fflate@0.8.2'
import { officeText, readOverview } from './overview.ts'
import { type DriveFile, FOLDER, SHORTCUT, walk } from './walk.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const DRIVE = 'https://www.googleapis.com/drive/v3/files'

/** A fresh Google token for a member, the address it belongs to and what they allowed. */
async function google(memberId: string | null | undefined) {
  const none = { token: '', email: '', content: false }
  if (!memberId) return none
  const { data: row } = await db.from('wh_google_tokens').select('refresh_token,google_email').eq('member_id', memberId).maybeSingle()
  if (!row) return none
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), refresh_token: row.refresh_token, grant_type: 'refresh_token' }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) { console.error('token refresh failed', memberId, r.status, j.error); return none }
  return { token: j.access_token as string, email: row.google_email as string, content: String(j.scope ?? '').includes('drive.readonly') }
}

async function get(token: string, url: string, again = 3): Promise<any> { // deno-lint-ignore-line no-explicit-any
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  const j = await r.json().catch(() => ({}))
  if (again && (r.status === 429 || r.status >= 500 || (r.status === 403 && /rate/i.test(j?.error?.message ?? '')))) {
    await new Promise((ok) => setTimeout(ok, (4 - again) * 1000 + Math.random() * 500))
    return get(token, url, again - 1)
  }
  if (!r.ok) throw Object.assign(new Error(`Google ${r.status} ${j?.error?.message ?? ''}`), { status: r.status })
  return j
}

const ALL_DRIVES = 'supportsAllDrives=true&includeItemsFromAllDrives=true'
class Say extends Error {} // a message meant for the person

const folderIdOf = (v: string) => v.match(/\/folders\/([\w-]{10,})/)?.[1] ?? v.match(/[?&]id=([\w-]{10,})/)?.[1] ?? (/^[\w-]{15,}$/.test(v) ? v : '')

function explain(e: unknown, email: string) {
  const { status, message = '' } = e as { status?: number; message?: string }
  if (status === 404) return `${email || 'Your Google account'} can't open this folder. Share the folder with that address in Google Drive, then try again.`
  if (status === 403 && /scope|insufficient/i.test(message)) return 'Google has not allowed WorkHub to see your file list yet. Press Connect Google and tick every box.'
  if (status === 403 && /rate|quota/i.test(message)) return 'Google is busy. Try again in a few minutes.'
  return 'Google Drive could not be read. Try again in a few minutes.'
}

/** Walk one folder and everything under it, and make the saved list match. */
async function walkSource(source: { id: string; folder_id: string }, token: string) {
  const started = new Date().toISOString()
  const fields = encodeURIComponent('nextPageToken,files(id,name,mimeType,webViewLink,size,modifiedTime,shortcutDetails)')
  const { files, complete, under } = await walk(source.folder_id,
    (folder, page) => get(token, `${DRIVE}?q=${encodeURIComponent(`'${folder}' in parents and trashed=false`)}&pageSize=1000&${ALL_DRIVES}&fields=${fields}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`),
    async (rows) => {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await db.from('wh_content_files').upsert(rows.slice(i, i + 500).map((x) => ({ ...x, source_id: source.id, seen_at: started })))
        if (error) throw new Error(error.message)
      }
    }, { deadline: Date.now() + 100_000 })
  // Only a full walk can tell that a file is gone.
  if (complete) await db.from('wh_content_files').delete().eq('source_id', source.id).lt('seen_at', started)
  await db.from('wh_content_sources').update({ files, synced_at: new Date().toISOString(), error: complete ? '' : 'This folder is very large, so some files are not listed yet.' }).eq('id', source.id)
  // A folder that was added by itself and is now fully listed inside this one would show everything twice.
  if (complete) {
    const { data: others } = await db.from('wh_content_sources').select('id,folder_id,files').neq('id', source.id)
    const inside = (others ?? []).filter((o) => under.has(o.folder_id) && under.get(o.folder_id)! >= o.files).map((o) => o.id)
    if (inside.length) await db.from('wh_content_sources').delete().in('id', inside)
  }
  return { files, complete }
}

async function contentConnect(me: { id: string }, url: string) {
  const folder = folderIdOf(url.trim())
  if (!folder) throw new Say('That is not a Google Drive folder link. Open the folder in Drive and copy the link from the address bar.')
  const { token, email } = await google(me.id)
  if (!token) throw new Say('Connect your Google account first.')
  let f: DriveFile
  try { f = await get(token, `${DRIVE}/${folder}?supportsAllDrives=true&fields=id,name,mimeType,webViewLink`) } catch (e) { throw new Say(explain(e, email)) }
  if (f.mimeType !== FOLDER) throw new Say('That link opens a file. Use the link of the folder that holds your content.')
  // Already inside a folder that is in the library: check that one again, so nothing is listed twice.
  const { data: within } = await db.from('wh_content_files').select('source_id').eq('id', folder).eq('is_folder', true).limit(1).maybeSingle()
  if (within) {
    const { data: outer } = await db.from('wh_content_sources').select('id,name').eq('id', within.source_id).single()
    return { name: `${f.name} (inside ${outer?.name})`, ...await contentRefresh(within.source_id, me) }
  }
  const { data: source, error } = await db.from('wh_content_sources')
    .upsert({ folder_id: folder, name: f.name, url: f.webViewLink ?? `https://drive.google.com/drive/folders/${folder}`, member_id: me.id }, { onConflict: 'folder_id' }).select().single()
  if (error) throw new Error(error.message)
  try { return { name: f.name, ...await walkSource(source, token) } } catch (e) { console.error(e); throw new Say(explain(e, email)) }
}

async function contentRefresh(sourceId?: string, me?: { id: string }) {
  let q = db.from('wh_content_sources').select('*')
  if (sourceId) q = q.eq('id', sourceId)
  const { data: sources } = await q
  let files = 0, failed = ''
  for (const s of sources ?? []) {
    // An earlier walk in this run may have taken this folder in.
    if (!(await db.from('wh_content_sources').select('id').eq('id', s.id).maybeSingle()).data) continue
    let { token, email, content } = await google(s.member_id)
    if (!content && me) ({ token, email } = await google(me.id))
    try {
      if (!token) throw new Say('The Google account that shared this folder is no longer connected. Connect it again.')
      files += (await walkSource(s, token)).files
    } catch (e) {
      console.error(e)
      failed = e instanceof Say ? e.message : explain(e, email)
      await db.from('wh_content_sources').update({ error: failed }).eq('id', s.id)
    }
  }
  if (failed && me) throw new Say(failed)
  return { files }
}

type Course = Record<string, string | number | boolean | null> & { id: string; name: string; brochure_url: string }
const BOXES: [string, string][] = [['audience', 'who it is for'], ['duration', 'length'], ['outcomes', 'what students learn'], ['builds', 'what they build']]
const fileIdOf = (v: string) => v.match(/\/(?:d|folders)\/([\w-]{10,})/)?.[1] ?? v.match(/[?&]id=([\w-]{10,})/)?.[1] ?? ''
const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const inLibrary = async (id: string) => !!(await db.from('wh_content_files').select('id').eq('id', id).limit(1).maybeSingle()).data

/** The words in one Drive file. Slides, Docs, PowerPoint, Word and PDF. */
async function fileText(token: string, f: DriveFile) {
  if (/google-apps\.(presentation|document)$/.test(f.mimeType)) {
    const r = await fetch(`${DRIVE}/${f.id}/export?mimeType=text%2Fplain`, { headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) throw Object.assign(new Error(`Google export ${r.status} ${(await r.text()).slice(0, 200)}`), { status: r.status })
    return r.text()
  }
  const pdf = f.mimeType === 'application/pdf'
  if (!pdf && !/presentationml|wordprocessingml/.test(f.mimeType)) throw new Say('The overview is not slides, a document or a PDF, so WorkHub can’t read it. Save it as Google Slides, or type the details in.')
  if (Number(f.size ?? 0) > 60_000_000) throw new Say('The overview file is too large to read. Open it in Google Slides and save it there, or type the details in.')
  const r = await fetch(`${DRIVE}/${f.id}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw Object.assign(new Error(`Google file ${r.status}`), { status: r.status })
  const bytes = new Uint8Array(await r.arrayBuffer())
  if (pdf) {
    const { extractText } = await import('npm:unpdf@3.1.1')
    const { text } = await extractText(bytes, { mergePages: false })
    const words = text.join('\n')
    if (words.trim().length < 40) throw new Say('The overview PDF is made of pictures, so WorkHub can’t read its words. Use the Google Slides version, or type the details in.')
    return words
  }
  const parts = unzipSync(bytes, { filter: (x) => /^ppt\/slides\/slide\d+\.xml$|^word\/document\.xml$/.test(x.name) && x.originalSize < 20_000_000 })
  const order = (n: string) => Number(n.match(/(\d+)\.xml$/)?.[1] ?? 0)
  return Object.keys(parts).sort((a, b) => order(a) - order(b)).map((k) => officeText(strFromU8(parts[k]))).join('\n')
}

/** Read the overviews of courses that still have empty boxes, and fill only the empty ones. No AI, only the words under clear headings. */
async function readCourses(courseId?: string, me?: { id: string }) {
  let q = db.from('wh_courses').select('*')
  if (courseId) q = q.eq('id', courseId)
  const courses = ((await q).data ?? []) as Course[]
  const need = courses.filter((c) => BOXES.some(([k]) => !c[k]))
  const mine = me ? await google(me.id) : null
  let g = mine
  if (!g?.content) {
    const { data: sources } = await db.from('wh_content_sources').select('member_id')
    for (const id of new Set((sources ?? []).map((s) => s.member_id))) { g = await google(id as string); if (g.content) break }
  }
  if (!g?.content) throw new Say('WorkHub can’t read Drive files yet. The head of content connects Google on the Content page first.')
  // On someone else's connection, open only what is in the shared library.
  const own = g === mine, deadline = Date.now() + 110_000
  let filled = 0
  const checked: string[] = []
  for (const c of need) {
    if (Date.now() > deadline) break
    const save = (more: Record<string, unknown>) => db.from('wh_courses').update({ ...more, overview_read_at: new Date().toISOString() }).eq('id', c.id)
    try {
      let id = fileIdOf(c.brochure_url), link = ''
      if (!c.brochure_url) {
        // A new overview in the library, named after the course.
        const { data } = await db.from('wh_content_files').select('id,name,url').eq('is_folder', false).ilike('name', '%overview%').limit(1000)
        const hits = [...new Map((data ?? []).map((f) => [f.id, f])).values()].filter((f) => ` ${plain(f.name)} `.includes(` ${plain(c.name)} `))
        if (hits.length !== 1) continue
        id = hits[0].id; link = hits[0].url
      }
      if (!id) continue
      if (!own && !await inLibrary(id)) {
        if (courseId) throw new Say('The overview file is not in the content library. Move it into the shared Drive folder, or type the details in.')
        continue
      }
      const fields = 'id,name,mimeType,size,modifiedTime,shortcutDetails'
      const open = (x: string) => get(g!.token, `${DRIVE}/${x}?supportsAllDrives=true&fields=${fields}`) as Promise<DriveFile>
      let f = await open(id)
      if (f.mimeType === FOLDER) {
        const { files } = await get(g.token, `${DRIVE}?q=${encodeURIComponent(`'${id}' in parents and trashed=false`)}&pageSize=200&${ALL_DRIVES}&fields=files(${fields})`) as { files: DriveFile[] }
        // Slides and documents first, a PDF only when there is nothing better.
        const only = (re: RegExp) => {
          const docs = files.filter((x) => re.test(x.mimeType)), named = docs.filter((x) => /overview/i.test(x.name))
          return named.length === 1 ? named[0] : docs.length === 1 ? docs[0] : null
        }
        const pick = only(/presentation|document/) ?? only(/pdf/)
        if (!pick) throw new Say('The overview link opens a folder. Put the link of the overview file itself in the course sheet.')
        f = pick
      }
      if (f.mimeType === SHORTCUT && f.shortcutDetails) f = await open(f.shortcutDetails.targetId)
      // Nothing new since the last look.
      if (!courseId && c.overview_read_at && f.modifiedTime && Date.parse(f.modifiedTime) < Date.parse(String(c.overview_read_at))) continue
      const got = readOverview(await fileText(g.token, f)) as Record<string, string | number>
      const more: Record<string, unknown> = link ? { brochure_url: link } : {}
      const took: string[] = []
      for (const [k, label] of BOXES) if (!c[k] && got[k]) { more[k] = got[k]; took.push(label) }
      // 12 is what a new course starts with, so on a draft it means nobody has set it.
      if (got.sessions && c.published === false && c.sessions_planned === 12 && got.sessions !== 12) { more.sessions_planned = got.sessions; took.push('number of sessions') }
      const left = BOXES.filter(([k]) => !c[k] && !got[k]).map(([, l]) => l)
      if (took.length) filled++
      checked.push(c.name)
      await save({ ...more, overview_note: [took.length && `Filled from the overview file: ${took.join(', ')}. Please check.`, left.length && `Not found in the overview file: ${left.join(', ')}.`].filter(Boolean).join(' ') })
    } catch (e) {
      console.error(c.id, e)
      const status = (e as { status?: number }).status
      const why = e instanceof Say ? e.message : status === 404 || status === 403 ? `${g.email} can’t open the overview file. Share it with that address in Google Drive.` : 'The overview file could not be read.'
      // No read time, so the next check tries again.
      await db.from('wh_courses').update({ overview_note: why }).eq('id', c.id)
      if (courseId) throw new Say(why)
    }
  }
  return { filled, checked: checked.length }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'POST only' })
  let body: Record<string, string> = {}
  try { body = await req.json() } catch { /* empty */ }

  const secret = req.headers.get('x-wh-cron') ?? ''
  if (secret) {
    const { data } = await db.from('wh_settings').select('value').eq('key', 'cron_secret').maybeSingle()
    if (!data || data.value !== secret) return reply(401, { error: 'bad secret' })
    // Work first, answer after: work left for after the answer did not run (seen Dec 29). The database stops waiting; the work goes on.
    try {
      const { files } = await contentRefresh()
      return reply(200, { files, ...await readCourses() })
    } catch (e) { console.error(e); return reply(500, { error: 'failed' }) }
  }

  const user = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
  })
  const { data: me } = await user.rpc('wh_me')
  if (!me?.id) return reply(403, { error: 'Only WorkHub members.' })
  try {
    if (body.job === 'status') {
      const { token, email, content } = await google(me.id)
      return reply(200, { connected: !!token, google_email: email, content })
    }
    const { data: runs } = await user.rpc('wh_is_content') // in charge of Content on the Access page
    if (!runs) return reply(403, { error: 'Only content managers can change the library.' })
    if (body.job === 'connect') return reply(200, await contentConnect(me, String(body.url ?? '')))
    if (body.job === 'refresh') return reply(200, await contentRefresh(body.source_id, me))
    if (body.job === 'courses') return reply(200, await readCourses(body.course_id, me))
    if (body.job === 'remove') {
      const { error } = await db.from('wh_content_sources').delete().eq('id', body.source_id)
      if (error) throw new Error(error.message)
      return reply(200, { removed: true })
    }
  } catch (e) {
    if (e instanceof Say) return reply(400, { error: e.message })
    console.error(e); return reply(500, { error: 'Something went wrong. Try again in a minute.' })
  }
  return reply(400, { error: 'unknown job' })
})
