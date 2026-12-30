// The "Minimal" colour mode: the same type, corners and spacing as Circuit, in slate, white and blue. A light look: the second value of each pair is Circuit's dark one, for Mission Control, which is always dark.
import { defineTheme } from '@astryxdesign/core/theme'
import { themePalette } from '@astryxdesign/core/palette'
import { FOUR_SIZES } from './sizes'

export const minimalTheme = defineTheme({
  name: 'minimal',
  palette: themePalette({ accent: '#4e7cff', neutral: '#6d7690', danger: '#f65164', vibrancy: 55, recipe: 'astryx-oklch-v2' }),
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
    '--color-background-body': ['#f5f7fb', '#0a1410'],
    '--color-background-surface': ['#ffffff', '#11201a'],
    '--color-background-card': ['#ffffff', '#11201a'],
    '--color-background-popover': ['#ffffff', '#172a22'],
    '--color-background-muted': ['#edf0f8', '#1a2e25'],
    '--color-border': ['#dde3ee', '#253b31'],
    '--color-border-emphasized': ['#b8c2d6', '#3b564a'],
    '--color-text-primary': ['#33394c', '#eaf4ee'],
    '--color-text-secondary': ['#5b6479', '#9db4a8'],
    '--color-accent': ['#3a62e0', '#4fd092'],
    '--color-on-accent': ['#ffffff', '#06231a'],
    '--color-text-accent': ['#3055cc', '#8fe0b8'],
    '--color-accent-muted': ['#e6edff', '#1a2e25'],
  },
  localTokens: {
    '--wh-ink-2': ['#3a4157', '#dce9e1'],
    '--wh-ink-3': ['#454d64', '#c3d5cb'],
    '--wh-ink-4': ['#525b71', '#a5bbb0'],
    '--wh-ink-6': ['#8a94aa', '#627a6e'],
    '--wh-overlay': ['#33394c', '#ffffff'],
    '--wh-accent-strong': ['#2d50c4', '#7be3b0'],
    '--wh-field': ['#7b86a0', '#6d8a7c'],
    '--wh-edge': ['rgb(51 57 76 / 0.09)', 'rgb(255 255 255 / 0.06)'],
    '--wh-cast': ['rgb(51 57 76 / 0.06)', 'rgb(0 0 0 / 0.5)'],
    '--wh-cast-lift': ['rgb(51 57 76 / 0.18)', 'rgb(0 0 0 / 0.7)'],
  },
})
