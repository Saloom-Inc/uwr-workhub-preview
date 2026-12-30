// WorkHub updates itself: when a newer version is on the site, the open page loads it, so nobody has to refresh by hand.
// It never does that while someone is typing, has a window open or is saving.
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { savedAt, saving } from './saving'

const EVERY = 5 * 60000 // look for a new version this often while the page is on screen
const SOON = 20000 // coming back to the page also looks, but not more often than this
const QUIET = 60000 // on screen: wait until nobody has touched the page for this long
const TRIED = 'wh-update', PLACE = 'wh-place'
const keep = { get: (k) => { try { return sessionStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { sessionStorage.setItem(k, v) } catch { /* private window */ } }, drop: (k) => { try { sessionStorage.removeItem(k) } catch { /* private window */ } } }

/** The built files a page asks for. Their names change with every version. */
export const filesIn = (html) => [...new Set(html.match(/\/assets\/[\w.-]+\.(?:js|css)/g) || [])].sort().join(' ')

async function newest() {
  try {
    const r = await fetch('/index.html', { cache: 'no-store' })
    return r.ok ? filesIn(await r.text()) : ''
  } catch { return '' } // offline: look again later
}

export function useAutoUpdate() {
  const { pathname, search } = useLocation()
  const [ready, setReady] = useState('')
  const act = useRef({ typed: false, touched: 0, turn: () => {} })

  useEffect(() => {
    const mine = filesIn([...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((x) => x.getAttribute('src') || x.getAttribute('href')).join(' '))
    if (!mine) return undefined // npm run dev
    const a = act.current
    let found = '', looked = 0, leaving = false
    a.touched = Date.now()
    const busy = () => a.typed || saving() || Date.now() - savedAt() < 2000
      || !!document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open], [data-unsaved]')
      || !!document.activeElement?.closest?.('input, textarea, select, [contenteditable="true"]')
    // Load the new version. If the site still answers with the old one, don't keep trying.
    a.load = () => {
      if (leaving) return
      leaving = true
      keep.set(TRIED, JSON.stringify([found, Date.now()]))
      keep.set(PLACE, JSON.stringify([window.location.pathname + window.location.search, document.getElementById('main')?.scrollTop || 0]))
      window.location.reload()
    }
    a.turn = (now) => { if (found && !busy() && (now || document.hidden || Date.now() - a.touched > QUIET)) a.load() }
    const look = async (now) => {
      if (!found && Date.now() - looked > SOON) {
        looked = Date.now()
        const files = await newest()
        const [tried, at] = JSON.parse(keep.get(TRIED) || '[]')
        if (files && files !== mine && !(tried === files && Date.now() - at < 10 * 60000)) { found = files; setReady(files) }
      }
      a.turn(now)
    }
    const back = () => { if (!document.hidden) look(true); else a.turn() }
    const touch = () => { a.touched = Date.now() }
    // Anything typed, ticked or chosen on the page stays until they leave the page. A window is done when it is closed.
    const typed = (e) => { touch(); if (!e.target.closest?.('[role="dialog"], dialog')) a.typed = true }
    const pick = (e) => { if (e.target.type === 'file') a.typed = true }
    const on = [['input', typed], ['change', typed], ['paste', typed], ['drop', typed], ['click', pick], ['pointerdown', touch], ['keydown', touch], ['wheel', touch], ['touchmove', touch]]
    on.forEach(([k, f]) => document.addEventListener(k, f, { capture: true, passive: true }))
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    window.addEventListener('online', back)
    const timer = setInterval(() => { if (found) a.turn(); else if (!document.hidden && Date.now() - looked > EVERY) look() }, 5000)
    looked = Date.now()
    return () => {
      clearInterval(timer)
      on.forEach(([k, f]) => document.removeEventListener(k, f, { capture: true }))
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
      window.removeEventListener('online', back)
    }
  }, [])

  // Another page: what was typed on the last one is gone or saved, and this is a good moment.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return undefined }
    act.current.typed = false
    const t = setTimeout(() => act.current.turn(true), 50)
    return () => clearTimeout(t)
  }, [pathname, search])

  return { ready: !!ready, load: () => act.current.load?.() }
}

/** After an update, put the page back where it was scrolled to. */
export function useKeepPlace(loading) {
  useEffect(() => {
    if (loading) return undefined
    const [url, top] = JSON.parse(keep.get(PLACE) || '[]')
    if (top && url === window.location.pathname + window.location.search) document.getElementById('main')?.scrollTo(0, top)
    const t = setTimeout(() => keep.drop(PLACE), 2000) // not at once: the page can be built a second time while it starts
    return () => clearTimeout(t)
  }, [loading])
}
