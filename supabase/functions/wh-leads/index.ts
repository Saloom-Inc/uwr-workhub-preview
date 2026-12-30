// WorkHub lead sheets: reads the Google Sheets that Marketing connected and adds their new rows to the Sales lead log.
// It uses the Google connection stored by wh-google (wh_google_tokens) of whoever connected the sheet, and needs drive.readonly.
// It never changes anything in Google. How rows become leads: rows.js.
//   Marketing: find {text}, look {url, tab}, sync {sheet_id?}, status.   Cron (x-wh-cron secret): sync.
import { createClient } from 'npm:@supabase/supabase-js@2'
import readExcel from 'npm:read-excel-file@9.3.32/universal-single-thread'
import { findSheets, linkOf, readTab, Say, syncSheet } from './read.js'

const env = (k: string) => Deno.env.get(k) ?? ''
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const xlsx = (file: ArrayBuffer) => readExcel(file)

/** A fresh Google token for a member who let WorkHub read their files, and the address it belongs to. */
async function google(memberId: string | null) {
  const none = { token: '', email: '' }
  if (!memberId) return none
  const { data: row } = await db.from('wh_google_tokens').select('refresh_token,google_email').eq('member_id', memberId).maybeSingle()
  if (!row) return none
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), refresh_token: row.refresh_token, grant_type: 'refresh_token' }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !String(j.scope ?? '').includes('drive.readonly')) return none
  return { token: j.access_token as string, email: row.google_email as string }
}

async function sync(sheetId?: string, all = false) {
  let q = db.from('wh_lead_sheets').select('*').eq('kind', 'link').eq('active', true).order('created_at')
  if (sheetId) q = q.eq('id', sheetId)
  const { data: sheets, error } = await q
  if (error) throw new Error(error.message)
  const tokens = new Map<string, Promise<{ token: string; email: string }>>()
  const results = []
  for (const s of sheets ?? []) {
    if (!tokens.has(s.member_id)) tokens.set(s.member_id, google(s.member_id))
    results.push(await syncSheet(s, {
      fetch, xlsx, ...(await tokens.get(s.member_id)!),
      ...(all || sheetId ? {} : { same: async () => { await db.from('wh_lead_sheets').update({ last_synced_at: new Date().toISOString() }).eq('id', s.id) } }),
      save: async (rows: unknown[]) => { const { data, error: e } = await db.rpc('wh_import_leads', { p_sheet: s.id, p_rows: rows }); if (e) throw new Error(e.message); return data },
      fail: async (last_error: string) => { await db.from('wh_lead_sheets').update({ last_error }).eq('id', s.id) },
    }))
  }
  return { sheets: results }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'POST only' })
  let body: Record<string, string> = {}
  try { body = await req.json() } catch { /* empty */ }
  try {
    const secret = req.headers.get('x-wh-cron') ?? ''
    if (secret) {
      const { data } = await db.from('wh_settings').select('value').eq('key', 'cron_secret').maybeSingle()
      if (!data || data.value !== secret) return reply(401, { error: 'bad secret' })
      return reply(200, await sync())
    }
    const user = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
    })
    const [{ data: me }, { data: runs }] = await Promise.all([user.rpc('wh_me'), user.rpc('wh_manages', { p_area: 'marketing' })])
    if (!me?.id || runs !== true) return reply(403, { error: 'Only Marketing can connect lead sheets.' })
    if (body.job === 'status') { const g = await google(me.id); return reply(200, { connected: !!g.token, email: g.email }) }
    if (body.job === 'find') { const g = await google(me.id); if (!g.token) return reply(400, { error: 'Connect Google first.' }); return reply(200, { files: await findSheets(body.text, { fetch, ...g }) }) }
    if (body.job === 'look') { const { id, gid } = linkOf(body.url); return reply(200, { id, ...await readTab({ id, gid: body.tab ? '' : gid, tab: body.tab }, { fetch, xlsx, ...await google(me.id) }) }) }
    if (body.job === 'sync') return reply(200, await sync(body.sheet_id, true))
  } catch (e) {
    if (e instanceof Say) return reply(400, { error: e.message })
    console.error(e); return reply(500, { error: 'Something went wrong. Try again in a minute.' })
  }
  return reply(400, { error: 'unknown job' })
})
