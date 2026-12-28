// WorkHub content library: lists the names and links of the files in one Google Drive folder for the Content page.
// It uses the Google connection stored by wh-google (wh_google_tokens) and needs drive.metadata.readonly,
// which only the Content page asks for. It never changes anything in Drive.
//   Logged-in member: status. Content managers: connect {url}, refresh {source_id}, remove {source_id}.
//   Cron (x-wh-cron secret): refresh.
import { createClient } from 'npm:@supabase/supabase-js@2'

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
  return { token: j.access_token as string, email: row.google_email as string, content: String(j.scope ?? '').includes('drive.metadata.readonly') }
}

async function get(token: string, url: string) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(`Google ${r.status} ${j?.error?.message ?? ''}`), { status: r.status })
  return j
}

const FOLDER = 'application/vnd.google-apps.folder'
const SHORTCUT = 'application/vnd.google-apps.shortcut'
const ALL_DRIVES = 'supportsAllDrives=true&includeItemsFromAllDrives=true'
type DriveFile = { id: string; name: string; mimeType: string; webViewLink?: string; size?: string; modifiedTime?: string; parents?: string[]; shortcutDetails?: { targetId: string; targetMimeType: string } }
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
  const started = new Date().toISOString(), deadline = Date.now() + 100_000
  const seen = new Set([source.folder_id])
  let queue = [source.folder_id], files = 0, complete = true
  while (queue.length) {
    const batch = queue.slice(0, 20), inBatch = new Set(batch)
    queue = queue.slice(20)
    const q = `(${batch.map((id) => `'${id}' in parents`).join(' or ')}) and trashed=false`
    let page = ''
    do {
      if (Date.now() > deadline || files > 20000) { complete = false; break }
      const r = await get(token, `${DRIVE}?q=${encodeURIComponent(q)}&pageSize=1000&${ALL_DRIVES}&fields=${encodeURIComponent('nextPageToken,files(id,name,mimeType,webViewLink,size,modifiedTime,parents,shortcutDetails)')}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`)
      const rows = (r.files as DriveFile[] ?? []).filter((f) => !seen.has(f.id) && seen.add(f.id)).map((f) => {
        const isFolder = f.mimeType === FOLDER
        if (isFolder) queue.push(f.id); else files++
        const target = f.mimeType === SHORTCUT ? f.shortcutDetails : undefined
        return {
          source_id: source.id, id: f.id, parent_id: f.parents?.find((p) => inBatch.has(p)) ?? batch[0], name: f.name,
          mime: target?.targetMimeType ?? f.mimeType, url: target ? `https://drive.google.com/open?id=${target.targetId}` : f.webViewLink ?? `https://drive.google.com/open?id=${f.id}`,
          size: f.size ? Number(f.size) : null, is_folder: isFolder, modified_at: f.modifiedTime ?? null, seen_at: started,
        }
      })
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await db.from('wh_content_files').upsert(rows.slice(i, i + 500))
        if (error) throw new Error(error.message)
      }
      page = r.nextPageToken ?? ''
    } while (page)
    if (!complete) break
  }
  // Only a full walk can tell that a file is gone.
  if (complete) await db.from('wh_content_files').delete().eq('source_id', source.id).lt('seen_at', started)
  await db.from('wh_content_sources').update({ files, synced_at: new Date().toISOString(), error: complete ? '' : 'This folder is very large, so some files are not listed yet.' }).eq('id', source.id)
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'POST only' })
  let body: Record<string, string> = {}
  try { body = await req.json() } catch { /* empty */ }

  const secret = req.headers.get('x-wh-cron') ?? ''
  if (secret) {
    const { data } = await db.from('wh_settings').select('value').eq('key', 'cron_secret').maybeSingle()
    if (!data || data.value !== secret) return reply(401, { error: 'bad secret' })
    // The database does not wait: answer now, finish in the background.
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime.waitUntil(contentRefresh().catch((e) => console.error(e)))
    return reply(202, { started: true })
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
    if (!me.content_lead && !['admin', 'ops'].includes(me.access)) return reply(403, { error: 'Only content managers can change the library.' })
    if (body.job === 'connect') return reply(200, await contentConnect(me, String(body.url ?? '')))
    if (body.job === 'refresh') return reply(200, await contentRefresh(body.source_id, me))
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
