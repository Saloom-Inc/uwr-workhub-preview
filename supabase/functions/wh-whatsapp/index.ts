// WorkHub WhatsApp broadcasts, straight through Meta's WhatsApp Cloud API. What may be sent, when and to whom is decided in the
// database (supabase/v42_whatsapp_broadcasts.sql); this function only carries it out. Deploy without the JWT check, like wh-leads: Meta calls it too.
//   Meta: GET (setting up the webhook) and POST with a signature.   Cron (x-wh-cron secret): send.
//   Marketing: status, templates.   Whoever is in charge of Marketing: test {broadcast_id}, only ever to their own number.
// Secrets: WA_TOKEN, WA_PHONE_ID (shared with wh-notify), WA_WABA_ID (the WhatsApp Business Account), WA_APP_SECRET and WA_VERIFY_TOKEN (the webhook).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { afterError, readTemplate, readWebhook, reason, sendBody, signedByMeta, waPhone } from './rules.js'

const env = (k: string) => Deno.env.get(k) ?? ''
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const GRAPH = `https://graph.facebook.com/${env('WA_API_VERSION') || 'v23.0'}`
const PER_RUN = 40
const NEEDED = ['WA_TOKEN', 'WA_PHONE_ID', 'WA_WABA_ID', 'WA_APP_SECRET', 'WA_VERIFY_TOKEN']

const rpc = async (fn: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data }
type Out = { ok: boolean; id?: string; next?: string; error?: string }

async function post(body: unknown): Promise<Out> {
  let r: Response
  try {
    r = await fetch(`${GRAPH}/${env('WA_PHONE_ID')}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${env('WA_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })
  } catch { return { ok: false, next: 'no', error: 'No answer from WhatsApp. Not sent again, so nobody gets it twice.' } }
  const j = await r.json().catch(() => ({}))
  if (r.ok && j.messages?.[0]?.id) return { ok: true, id: j.messages[0].id }
  const e = j.error ?? {}
  return { ok: false, next: afterError(r.status, Number(e.code)), error: reason(Number(e.code), e.error_data?.details || e.message) }
}

async function send() {
  const rows = (await rpc('wh_wa_claim', { p_max: PER_RUN })) ?? []
  const out = { sent: 0, failed: 0, later: 0 }
  const halted = new Set<string>(), touched = new Set<string>()
  let slow = false
  for (const m of rows) {
    touched.add(m.broadcast_id)
    // Nothing was asked of Meta for these, so they go back in the queue.
    if (slow || halted.has(m.broadcast_id)) { await rpc('wh_wa_result', { p_id: m.id, p_status: 'queued' }); out.later++; continue }
    const r = await post(sendBody({ phone: m.phone, template: m.template, language: m.language, vars: m.vars, ref: m.id }))
    if (r.ok) { await rpc('wh_wa_result', { p_id: m.id, p_status: 'sent', p_wa_id: r.id }); out.sent++; continue }
    if (r.next === 'no') { await rpc('wh_wa_result', { p_id: m.id, p_status: 'failed', p_error: r.error }); out.failed++; continue }
    await rpc('wh_wa_result', { p_id: m.id, p_status: 'queued' }); out.later++
    if (r.next === 'later') slow = true
    else { halted.add(m.broadcast_id); await rpc('wh_wa_halt', { p_id: m.broadcast_id, p_why: r.error }) }
  }
  if (touched.size) await rpc('wh_wa_recount', { p_ids: [...touched] })
  return out
}

async function templates() {
  const rows = []
  let url = `${GRAPH}/${env('WA_WABA_ID')}/message_templates?fields=id,name,language,status,category,components,parameter_format&limit=100`
  for (let page = 0; url && page < 10; page++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${env('WA_TOKEN')}` }, signal: AbortSignal.timeout(15_000) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) return { error: reason(Number(j.error?.code), j.error?.message) }
    rows.push(...(j.data ?? []).map(readTemplate))
    url = j.paging?.cursors?.after && j.paging?.next ? `${GRAPH}/${env('WA_WABA_ID')}/message_templates?fields=id,name,language,status,category,components,parameter_format&limit=100&after=${encodeURIComponent(j.paging.cursors.after)}` : ''
  }
  await rpc('wh_wa_save_templates', { p_rows: rows })
  return { templates: rows.length }
}

async function test(memberId: string, broadcastId: string) {
  const { data: m } = await db.from('wh_members').select('name,phone').eq('id', memberId).maybeSingle()
  const phone = waPhone(m?.phone)
  if (!phone) return { error: 'Add your own WhatsApp number under Team first.' }
  const { data: b } = await db.from('wh_broadcasts').select('vars,template:wh_wa_templates(name,language,status,why)').eq('id', broadcastId).maybeSingle()
  const t = b?.template as unknown as { name: string; language: string; status: string; why: string } | null
  if (!t) return { error: 'Choose a message first.' }
  if (t.status !== 'APPROVED' || t.why) return { error: t.why || 'Meta has not approved this message yet.' }
  const vars = (b!.vars as { fill: string; text?: string }[]).map((v) => (v.fill === 'first_name' ? m!.name.split(' ')[0] : v.fill === 'program' ? 'Robotics' : v.text ?? ''))
  const r = await post(sendBody({ phone, template: t.name, language: t.language, vars, ref: '' }))
  return r.ok ? { sent: true } : { error: r.error }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const at = new URL(req.url)
  if (req.method === 'GET') {
    const q = at.searchParams, right = env('WA_VERIFY_TOKEN') && q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === env('WA_VERIFY_TOKEN')
    return right ? new Response(q.get('hub.challenge') ?? '', { headers: { 'Content-Type': 'text/plain' } }) : new Response('no', { status: 403 })
  }
  if (req.method !== 'POST') return reply(405, { error: 'POST only' })
  const raw = await req.text()
  try {
    const signature = req.headers.get('x-hub-signature-256')
    if (signature) {
      if (!await signedByMeta(raw, signature, env('WA_APP_SECRET'))) return reply(401, { error: 'bad signature' })
      const seen = readWebhook(JSON.parse(raw), env('WA_PHONE_ID'))
      if (seen.statuses.length || seen.messages.length || seen.choices.length) await rpc('wh_wa_events', { p: seen })
      return reply(200, { ok: true }) // an error above answers 500, and Meta tries again
    }
    let body: Record<string, string> = {}
    try { body = JSON.parse(raw) } catch { /* empty */ }
    const ready = NEEDED.filter((k) => !env(k))
    const secret = req.headers.get('x-wh-cron') ?? ''
    if (secret) {
      const { data } = await db.from('wh_settings').select('value').eq('key', 'cron_secret').maybeSingle()
      if (!data || data.value !== secret) return reply(401, { error: 'bad secret' })
      // Without the webhook a STOP would never reach us, so nothing is sent until every key is there.
      return ready.length ? reply(200, { skipped: `missing ${ready.join(', ')}` }) : reply(200, await send())
    }
    const user = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } })
    const [{ data: me }, { data: works }, { data: leads }] = await Promise.all([user.rpc('wh_me'), user.rpc('wh_manages', { p_area: 'marketing' }), user.rpc('wh_leads_area', { p_area: 'marketing' })])
    if (!me?.id || works !== true) return reply(403, { error: 'Only Marketing can use WhatsApp broadcasts.' })
    if (body.job === 'status') return reply(200, { missing: ready })
    if (body.job === 'templates' || body.job === 'test') {
      if (ready.some((k) => ['WA_TOKEN', 'WA_PHONE_ID', 'WA_WABA_ID'].includes(k))) return reply(400, { error: 'WhatsApp is not connected to Meta yet.' })
      if (body.job === 'test' && leads !== true) return reply(403, { error: 'Only whoever is in charge of Marketing can send.' })
      const r = body.job === 'test' ? await test(me.id, body.broadcast_id) : await templates()
      return reply('error' in r ? 400 : 200, r)
    }
  } catch (e) { console.error(e); return reply(500, { error: 'Something went wrong. Try again in a minute.' }) }
  return reply(400, { error: 'unknown job' })
})
