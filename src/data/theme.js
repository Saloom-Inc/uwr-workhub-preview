import { useEffect, useState } from 'react'

// Light / dark / follow the computer. The dark palette is the same token set Mission Control uses.
const KEY = 'wh-theme'
const media = () => window.matchMedia?.('(prefers-color-scheme: dark)')

export const getThemeChoice = () => localStorage.getItem(KEY) || 'light'
export const isDark = (choice = getThemeChoice()) => choice === 'dark' || (choice === 'system' && !!media()?.matches)

export function applyTheme(choice = getThemeChoice()) {
  const dark = isDark(choice)
  document.documentElement.classList.toggle('theme-dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
}

export function setTheme(choice) {
  localStorage.setItem(KEY, choice)
  applyTheme(choice)
  window.dispatchEvent(new Event('wh-theme'))
}

export function initTheme() {
  applyTheme()
  applyMotion()
  media()?.addEventListener?.('change', () => { if (getThemeChoice() === 'system') applyTheme() })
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

// React hook: the stored choice ('light' | 'dark' | 'system'), for the Astryx <Theme mode>.
export function useThemeChoice() {
  const [choice, setChoice] = useState(getThemeChoice)
  useEffect(() => {
    const on = () => setChoice(getThemeChoice())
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
