// The WorkHub add-on for the Claude app: an MCP server without any packages. Claude talks to it over stdin and stdout; the WorkHub page that the person
// has open connects to it on this computer and does the work there, logged in as that person. This file never sees a password and stores nothing.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'

const { version, instructions, tools } = JSON.parse(readFileSync(new URL('./tools.json', import.meta.url), 'utf8'))
const PORT = Number(process.env.WORKHUB_PORT) || 47615, WAIT = 55_000, LIMIT = 2_000_000
const log = (...a) => console.error('[workhub]', ...a)

// Only WorkHub's own addresses may connect. The setting of the add-on can add one more.
const allowed = new Set(['https://workhubtest.netlify.app', 'https://uwr-workhub-preview.netlify.app'])
try { const u = new URL(process.env.WORKHUB_ADDRESS); if (u.protocol === 'https:') allowed.add(u.origin) } catch { /* not filled in */ }
const isWorkHub = (origin) => allowed.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)

const CLOSED = { error: 'WorkHub is not connected. Ask the person to open WorkHub in the browser, press Ask, choose Claude and press Connect. Then try again.' }
let page = null // { res, token }
const waiting = new Map()
function askPage(name, input) {
  if (!page) return CLOSED
  const id = randomUUID(), at = page
  return new Promise((ok) => {
    const end = (out) => { clearTimeout(t); waiting.delete(id); ok(out) }
    const t = setTimeout(() => end({ error: 'WorkHub did not answer in time. Look up whether the change is there before you try again.' }), WAIT)
    waiting.set(id, { end, at })
    at.res.write(`${JSON.stringify({ id, name, input })}\n`)
  })
}
const drop = (p) => { for (const w of waiting.values()) if (w.at === p) w.end({ error: 'WorkHub was closed or disconnected before it answered. Look up whether the change is there before you try again.' }); if (page === p) page = null }

const body = async (req) => { let s = ''; for await (const c of req) { s += c; if (s.length > LIMIT) throw new Error('too long') } return JSON.parse(s) }
const http = createServer(async (req, res) => {
  const origin = req.headers.origin, end = (code, out) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(out ? JSON.stringify(out) : '') }
  try {
    // Another name for this computer in the address means that a website is trying to get in.
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return end(403)
    if (req.url === '/call') { // another copy of this add-on, for example a second Claude window
      if (origin || req.method !== 'POST' || req.headers['x-workhub-addon'] !== '1') return end(403)
      const { name, input } = await body(req)
      return end(200, await askPage(name, input))
    }
    if (req.url !== '/workhub' || !origin || !isWorkHub(origin)) return end(403)
    res.setHeader('access-control-allow-origin', origin); res.setHeader('vary', 'origin')
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type, x-workhub', 'access-control-allow-private-network': 'true', 'access-control-max-age': '600' }); return res.end() }
    if (!req.headers['x-workhub']) return end(403)
    if (req.method === 'GET') {
      const mine = { res, token: randomUUID() }, old = page
      page = mine
      if (old) { old.res.end(`${JSON.stringify({ taken: true })}\n`); drop(old) }
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
      res.write(`${JSON.stringify({ token: mine.token, version })}\n`)
      const beat = setInterval(() => res.write('\n'), 15_000)
      res.on('close', () => { clearInterval(beat); drop(mine) })
      return
    }
    if (req.method === 'POST') {
      if (req.headers['x-workhub'] !== page?.token) return end(403)
      const { id, out } = await body(req), w = waiting.get(id)
      if (w?.at === page) w.end(out)
      return end(204)
    }
    end(405)
  } catch (e) { log(e.message); if (!res.headersSent) end(400) }
})
// The first copy that runs holds the door; others pass their questions on to it, and take over when it is gone.
let mine = false
const listen = () => new Promise((ok) => { const no = () => ok(false); http.once('error', no); http.listen(PORT, '127.0.0.1', () => { http.off('error', no); mine = true; ok(true) }) })
async function work(name, input) {
  if (!mine) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/call`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-workhub-addon': '1' }, body: JSON.stringify({ name, input }) })
      if (r.ok) return await r.json()
      return { error: 'Another program on this computer uses the connection that WorkHub needs.' }
    } catch { if (!await listen()) return CLOSED; await new Promise((ok) => setTimeout(ok, 3500)) } // the page looks again every 3 seconds
  }
  return askPage(name, input)
}
await listen()
const retry = setInterval(() => { if (!mine) listen() }, 5000)

const KNOWN = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
async function answer({ id, method, params }) {
  if (id === undefined) return
  if (method === 'initialize') return send({ id, result: { protocolVersion: KNOWN.includes(params?.protocolVersion) ? params.protocolVersion : KNOWN[0], capabilities: { tools: {} }, serverInfo: { name: 'workhub', title: 'UWR WorkHub', version }, instructions } })
  if (method === 'ping') return send({ id, result: {} })
  if (method === 'tools/list') return send({ id, result: { tools } })
  if (method === 'tools/call') {
    if (!tools.some((t) => t.name === params?.name)) return send({ id, error: { code: -32602, message: 'There is no such tool.' } })
    const out = await work(params.name, params.arguments ?? {})
    return send({ id, result: { content: [{ type: 'text', text: JSON.stringify(out) }], isError: !!out?.error } })
  }
  send({ id, error: { code: -32601, message: 'Not supported.' } })
}
const input = createInterface({ input: process.stdin })
input.on('line', (l) => { if (!l.trim()) return; let m; try { m = JSON.parse(l) } catch { return send({ id: null, error: { code: -32700, message: 'Not JSON.' } }) } answer(m).catch((e) => { log(e.message); if (m.id !== undefined) send({ id: m.id, error: { code: -32603, message: 'Something went wrong.' } }) }) })
input.on('close', () => { clearInterval(retry); process.exit(0) })
