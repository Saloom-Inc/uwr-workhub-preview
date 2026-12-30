// WorkHub's Astryx theme: "Circuit". Solder-mask green, silkscreen white and one sun-yellow signal.
import { defineTheme } from '@astryxdesign/core/theme'
import { themePalette } from '@astryxdesign/core/palette'
import { FOUR_SIZES } from './sizes'

export const circuitTheme = defineTheme({
  name: 'circuit',
  palette: themePalette({ accent: '#0a7a4c', neutral: '#6f8078', danger: '#cf3a24', vibrancy: 55, recipe: 'astryx-oklch-v2' }),
  typography: {
    scale: { base: 14, ratio: 1.17 },
    body: { family: 'Funnel Sans Variable', fallbacks: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif' },
    heading: { family: 'Funnel Display Variable', fallbacks: 'ui-sans-serif, system-ui, sans-serif', weight: 650 },
    code: { family: 'Geist Mono', fallbacks: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
  },
  radius: { base: 10, multiplier: 1 },
  motion: { character: 'crisp' },
  tokens: {
    // Astryx's own parts use WorkHub's four text sizes too.
    ...FOUR_SIZES,
    '--color-background-body': ['#eff5f0', '#0a1410'],
    '--color-background-surface': ['#ffffff', '#11201a'],
    '--color-background-card': ['#ffffff', '#11201a'],
    '--color-background-popover': ['#ffffff', '#172a22'],
    '--color-background-muted': ['#e5eee7', '#1a2e25'],
    '--color-border': ['#d5e1d8', '#253b31'],
    '--color-border-emphasized': ['#aebfb4', '#3b564a'],
    '--color-text-primary': ['#0f241b', '#eaf4ee'],
    '--color-text-secondary': ['#53675c', '#9db4a8'],
    '--color-accent': ['#0a7a4c', '#4fd092'],
    '--color-on-accent': ['#ffffff', '#06231a'],
  },
  // WorkHub's own steps between Astryx's tokens, read by src/index.css.
  localTokens: {
    '--wh-ink-2': ['#1b3529', '#dce9e1'],
    '--wh-ink-3': ['#2f4a3d', '#c3d5cb'],
    '--wh-ink-4': ['#465d51', '#a5bbb0'],
    '--wh-ink-6': ['#8fa297', '#627a6e'],
    '--wh-overlay': ['#0f241b', '#ffffff'],
    '--wh-accent-strong': ['#075f3a', '#7be3b0'],
    '--wh-field': ['#7b8f83', '#6d8a7c'], // field outlines, 3:1 on their surface
    '--wh-edge': ['rgb(16 60 40 / 0.09)', 'rgb(255 255 255 / 0.06)'],
    '--wh-cast': ['rgb(16 60 40 / 0.10)', 'rgb(0 0 0 / 0.5)'],
    '--wh-cast-lift': ['rgb(16 60 40 / 0.20)', 'rgb(0 0 0 / 0.7)'],
  },
})
