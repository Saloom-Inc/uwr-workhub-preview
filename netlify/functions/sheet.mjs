// Only for a WorkHub site with sample data (no Supabase), where there is no wh-leads function: reads one tab of a Google Sheet that is open to
// anyone with the link and hands its rows to the page. It has no Google account, can't open private sheets, and keeps nothing.
import { linkOf, readTab, Say } from '../../supabase/functions/wh-leads/read.js'

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
export default async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'POST only' })
  if (req.headers.get('sec-fetch-site') !== 'same-origin') return reply(403, { error: 'Open this from WorkHub.' })
  try {
    const text = await req.text()
    if (text.length > 2000) return reply(400, { error: 'That link is too long.' })
    const { id, gid } = linkOf(JSON.parse(text).url)
    return reply(200, { id, ...await readTab({ id, gid }, { fetch: (url, o) => fetch(url, { ...o, signal: AbortSignal.timeout(8000) }) }) })
  } catch (e) {
    if (e instanceof Say) return reply(400, { error: e.message })
    console.error(e.name); return reply(502, { error: 'Google did not answer. Try again in a minute.' })
  }
}
export const config = { path: '/api/sheet' }
