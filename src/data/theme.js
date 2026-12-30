import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'

// Light, dark or minimal (a light look in blue and slate, only by shortcut). The dark palette is the same token set Mission Control uses.
const KEY = 'wh-theme'
const media = () => window.matchMedia?.('(prefers-color-scheme: dark)')

// Paper is white, so printing always uses the light look.
let printing = false
// "Auto" was a choice before Minimal took its place: whoever had it keeps following the computer until they pick another.
export const getThemeChoice = () => {
  if (printing) return 'light'
  const kept = localStorage.getItem(KEY) || 'light'
  return kept === 'system' ? (media()?.matches ? 'dark' : 'light') : kept
}
export const isDark = (choice = getThemeChoice()) => choice === 'dark'

export function applyTheme(choice = getThemeChoice()) {
  const dark = isDark(choice)
  document.documentElement.classList.toggle('theme-dark', dark)
  document.documentElement.classList.toggle('theme-minimal', choice === 'minimal')
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
}

export function setTheme(choice) {
  localStorage.setItem(KEY, choice)
  applyTheme(choice)
  window.dispatchEvent(new Event('wh-theme'))
}

// Minimal is not in the menu: Ctrl+Shift+M turns it on, and again goes back to the look from before.
const BEFORE = 'wh-theme-before'
export function toggleMinimal() {
  const kept = localStorage.getItem(KEY) || 'light'
  if (kept === 'minimal') setTheme(localStorage.getItem(BEFORE) || 'light')
  else { localStorage.setItem(BEFORE, kept); setTheme('minimal') }
}

export function initTheme() {
  applyTheme()
  window.addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && !e.repeat && e.code === 'KeyM') { e.preventDefault(); toggleMinimal() } })
  applyMotion()
  const print = (on) => () => { printing = on; applyTheme(); window.dispatchEvent(new Event('wh-theme')) }
  window.addEventListener('beforeprint', print(true)); window.addEventListener('afterprint', print(false))
  media()?.addEventListener?.('change', () => { if (localStorage.getItem(KEY) === 'system') { applyTheme(); window.dispatchEvent(new Event('wh-theme')) } })
}

// React hook: true while the app is in dark mode.
export function useIsDark() {
  const [dark, setDark] = useState(() => isDark())
  useEffect(() => {
    const on = () => setDark(isDark())
    window.addEventListener('wh-theme', on)
    const m = media(); m?.addEventListener?.('change', on)
    return () => { window.removeEventListener('wh-theme', on); m?.removeEventListener?.('change', on) }
  }, [])
  return dark
}

// React hook: the stored choice ('light' | 'dark' | 'minimal'), for the Astryx <Theme mode>.
export function useThemeChoice() {
  const [choice, setChoice] = useState(getThemeChoice)
  useEffect(() => {
    // At once, because the browser takes its picture of the page right after 'beforeprint'.
    const on = () => flushSync(() => setChoice(getThemeChoice()))
    window.addEventListener('wh-theme', on)
    return () => window.removeEventListener('wh-theme', on)
  }, [])
  return choice
}

// Animations on or off, for people who want the page to hold still. Off also follows the computer's own setting.
const STILL = 'wh-still'
export const isStill = () => localStorage.getItem(STILL) === '1' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const applyMotion = () => document.documentElement.classList.toggle('still', localStorage.getItem(STILL) === '1')
export function setStill(still) {
  if (still) localStorage.setItem(STILL, '1'); else localStorage.removeItem(STILL)
  applyMotion()
  window.dispatchEvent(new Event('wh-motion'))
}
export function useStill() {
  const [still, set] = useState(isStill)
  useEffect(() => {
    const on = () => set(isStill())
    window.addEventListener('wh-motion', on)
    return () => window.removeEventListener('wh-motion', on)
  }, [])
  return still
}
