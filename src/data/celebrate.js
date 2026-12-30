import { getThemeChoice, isStill } from './theme'
import confetti from 'canvas-confetti'

/** A small burst when an issue is finished. Skipped for people who prefer less motion. */
export function celebrate() {
  if (isStill() || getThemeChoice() === 'minimal') return
  confetti({ particleCount: 70, spread: 65, startVelocity: 38, gravity: 1.1, ticks: 160, origin: { x: 0.5, y: 0.75 }, colors: ['#0a7a4c', '#ffcf45', '#e9503a', '#2f6fed'] })
}
