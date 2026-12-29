// The link between this page and the WorkHub add-on in the Claude app on the same computer (claude/server/index.mjs).
// The page opens it, so it works for WorkHub on this computer and on a website. Each line that comes in is one tool that Claude wants to use.
export const BRIDGE = 'http://127.0.0.1:47615'
const FLAG = 'wh-claude-link', AUTO = 'wh-claude-auto'
const get = (box, k) => { try { return window[box].getItem(k) } catch { return null } }
const put = (box, k, v) => { try { if (v) window[box].setItem(k, v); else window[box].removeItem(k) } catch { /* private window */ } }
/** Stays on when this tab is reloaded, not in other tabs. */
export const wasLinked = () => get('sessionStorage', FLAG) === '1'
export const setLinked = (on) => put('sessionStorage', FLAG, on && '1')
export const getAuto = () => get('localStorage', AUTO) === '1'
export const setAuto = (on) => put('localStorage', AUTO, on && '1')
export const forgetLink = () => { setLinked(false); setAuto(false) }

// Chrome asks the person once when a website wants to reach an app on the same computer.
const ask = (path, options) => fetch(BRIDGE + path, { ...options, targetAddressSpace: 'loopback' })
/**
 * Keeps the link open until signal stops it. onState: 'on', 'looking' (the Claude app is closed or has no add-on) or 'taken' (another tab has it now).
 * run(name, input) gives what Claude gets back.
 */
export async function link({ signal, onState, run }) {
  const pause = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); signal.addEventListener('abort', () => { clearTimeout(t); ok() }, { once: true }) })
  while (!signal.aborted) {
    try {
      const r = await ask('/workhub', { signal, headers: { 'x-workhub': '1' } })
      if (!r.ok) throw new Error(String(r.status))
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
      let rest = '', token = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        const lines = (rest + value).split('\n'); rest = lines.pop()
        for (const l of lines.filter(Boolean)) {
          const m = JSON.parse(l)
          if (m.token) { token = m.token; onState('on') }
          if (m.taken) { onState('taken'); return }
          if (m.id) Promise.resolve().then(() => run(m.name, m.input)).catch(() => ({ error: 'Something went wrong in WorkHub.' }))
            .then((out) => ask('/workhub', { method: 'POST', headers: { 'x-workhub': token, 'content-type': 'application/json' }, body: JSON.stringify({ id: m.id, out }) })).catch(() => {})
        }
      }
    } catch { /* closed: look again */ }
    if (signal.aborted) return
    onState('looking')
    await pause(3000)
  }
}
