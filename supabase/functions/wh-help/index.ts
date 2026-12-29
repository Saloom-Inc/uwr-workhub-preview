// Ask WorkHub: answers "how do I" questions about the app for logged-in WorkHub members.
// It knows only help.json, which every build of the site puts out. It reads no students, enquiries or other records.
//   {job:'status'}                      -> {ai: true|false}
//   {job:'ask', messages, page, levels} -> {answer}
// Needs the secret ANTHROPIC_API_KEY. Without it the app answers from its own list of steps.
import { createClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk@1'

const env = (k: string) => Deno.env.get(k) ?? ''
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const SITE = 'https://uwrworkhub.netlify.app'
const AREAS = ['workshops', 'competitions', 'yearlong', 'classes', 'schools', 'courses', 'content', 'projects', 'sales', 'marketing']
const LEVELS: Record<string, string> = { none: 'No access', own: 'Own only', view: 'Can view', work: 'Works here', manage: 'In charge' }

let help = { text: '', at: 0 }
async function knowledge() {
  if (help.text && Date.now() - help.at < 600_000) return help.text
  const r = await fetch(`${SITE}/help.json`)
  if (r.ok) help = { text: await r.text(), at: Date.now() }
  if (!help.text) throw new Error(`help.json ${r.status}`)
  return help.text
}

const RULES = `You are the helper inside WorkHub, the work app of Unique World Robotics. Staff ask you how to do things in the app.

Answer only from the help data below. It lists what the app does, with the steps and the page of each.
- Give the shortest answer that gets the person there: one sentence if that is enough, otherwise numbered steps with the exact button names in bold.
- Link the page as [Sessions](/sessions), using only page addresses that stand in the help data.
- Use simple English, because many readers have it as a second language. If they write in another language, answer in that language and keep the button names in English.
- Check their access level first. If they can't open the page, say so and say who to ask.
- If the help data doesn't cover it, say that WorkHub can't do it as far as you know. Never guess a button or a page. Tell them how to ask for it: heads use the [Requests](/requests) page, everyone else asks their head.
- You can't see any records (classes, students, enquiries, to-dos) and can't change anything. If they ask for such information, say where to find it.
- For anything that is not about WorkHub or work in it, say in one sentence that you only help with WorkHub.
- Format: plain text, numbered lists, **bold** and links only. No headings or tables.`

// At most 30 questions in 10 minutes for each person, per running copy of this function. The real ceiling is the spend limit in the Claude Console.
const asked = new Map<string, number[]>()
const tooMany = (id: string) => {
  const recent = (asked.get(id) ?? []).filter((t) => Date.now() - t < 600_000)
  asked.set(id, [...recent, Date.now()])
  return recent.length >= 30
}

/** The last turns as plain text, starting with a question. */
const clean = (raw: unknown) => {
  const list = (Array.isArray(raw) ? raw : []).slice(-9)
    .filter((m) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, m.role === 'user' ? 1000 : 3000) }))
  while (list.length && list[0].role !== 'user') list.shift()
  return list
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'POST only' })
  const user = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
  })
  const { data: me } = await user.rpc('wh_me')
  if (!me?.id) return reply(403, { error: 'Only WorkHub members.' })
  const body = await req.json().catch(() => ({}))
  const key = env('ANTHROPIC_API_KEY')
  if (body.job === 'status') return reply(200, { ai: !!key })
  if (!key) return reply(503, { error: 'off' })
  const messages = clean(body.messages)
  if (messages.at(-1)?.role !== 'user') return reply(400, { error: 'Write a question first.' })
  if (tooMany(me.id)) return reply(429, { error: 'That was a lot of questions. Try again in a few minutes.' })

  const levels = AREAS.map((a) => `${a}: ${LEVELS[body.levels?.[a]] ?? 'not known'}`).join(', ')
  const page = /^\/[a-z-]{0,30}$/.test(body.page ?? '') ? body.page : '/'
  const person = `The person asking: ${me.is_owner ? 'the owner (Mukhtar), who can do everything' : `job "${String(me.role ?? '').slice(0, 80)}", WorkHub role "${me.access}"`}. ${body.head ? 'They are a head and can use Requests.' : 'They are not a head and do not have the Requests page.'} Access: ${levels}. They are on the page ${page}.`
  try {
    const client = new Anthropic({ apiKey: key, timeout: 45_000, maxRetries: 1 })
    const r = await client.beta.messages.create({
      model: 'claude-opus-5-6',
      max_tokens: 4000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [
        { type: 'text', text: `${RULES}\n\n<help>\n${await knowledge()}\n</help>`, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: person },
      ],
      messages,
    })
    if (r.stop_reason === 'refusal') return reply(200, { answer: 'I can’t help with that. I only answer questions about WorkHub.' })
    const answer = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim()
    if (!answer) throw new Error(`empty answer, ${r.stop_reason}`)
    return reply(200, { answer })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) console.error('The Anthropic key was refused')
    else if (e instanceof Anthropic.RateLimitError) console.error('Anthropic rate limit')
    else if (e instanceof Anthropic.APIError) console.error('Anthropic', e.status, e.message)
    else console.error(e)
    return reply(502, { error: 'The AI did not answer.' })
  }
})
