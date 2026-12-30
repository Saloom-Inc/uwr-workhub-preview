// The look, measured in the browser: four text sizes (12, 14, 20, 32) and spacing in steps of 4 and 8, on every page, on a computer and a phone.
// Run: npm run test:look
import { build, preview } from 'vite'
import { chromium } from 'playwright'

process.env.VITE_DEMO = '1'
const outDir = 'node_modules/.demo-look'
await build({ build: { outDir, emptyOutDir: true }, logLevel: 'error' })
const server = await preview({ build: { outDir }, preview: { port: 4197 } })
// Mission Control is a TV screen with its own sizes, so it is not here.
const PAGES = ['/', '/issues', '/issues?issue=t1', '/timeline', '/projects', '/projects/p1', '/projects/p1?view=list', '/workshops', '/content', '/content?folder=c1', '/content?view=pipeline', '/calendar', '/availability', '/students', '/students/st1', '/students/st1/report', '/sessions', '/sessions?view=batches', '/sessions?batch=b1', '/daily', '/daily?view=team',
  '/sales', '/sales?tab=leads', '/sales?tab=pipeline', '/sales?tab=sources', '/sales?tab=actions', '/marketing', '/marketing?tab=cost', '/marketing?tab=sheets', '/marketing?tab=spend', '/marketing?tab=content', '/marketing?tab=campaigns', '/marketing?tab=activities', '/class-overview', '/team', '/meetings', '/meetings/mt2', '/courses', '/courses/c1', '/integrations', '/automations', '/schools', '/schools/sg1', '/year-long', '/year-long?view=plans', '/competitions', '/competitions/cp1', '/access', '/access?open=m3', '/requests']
const browser = await chromium.launch()
const sizes = {}, steps = {}, problems = []
async function measure(phone, list) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  for (const path of list) {
    await page.goto(`http://localhost:4197${path}`)
    await page.locator('h1').first().waitFor(); await page.waitForTimeout(700)
    const found = await page.evaluate(() => {
      const type = [], space = []
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('svg, [role="img"], canvas, .cover-part') || !el.checkVisibility()) continue // drawings, and initials in a circle
        const c = getComputedStyle(el), at = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 90)}`
        const field = el.matches('input, select, textarea')
        if (field || [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) type.push([parseFloat(c.fontSize), field, at])
        if (/^astryx|\bx[a-z0-9]{5,}/.test(el.className)) continue // inside an Astryx part
        for (const k of ['paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'rowGap', 'columnGap']) { const v = parseFloat(c[k]); if (v > 0 && !el.style.padding && !el.style.paddingLeft) space.push([v, at]) }
      }
      return { type, space }
    })
    for (const [px, field, at] of found.type) { sizes[px] = (sizes[px] || 0) + 1; if (![12, 14, 20, 32].includes(px) && !(phone && field && px === 16)) problems.push(`text ${px}px on ${path}${phone ? ' (phone)' : ''}: ${at}`) }
    for (const [px, at] of found.space) { steps[px] = (steps[px] || 0) + 1; if (px > 1 && px % 4) /* 1 is a hairline */  problems.push(`space ${px}px on ${path}${phone ? ' (phone)' : ''}: ${at}`) }
  }
  await ctx.close()
}
const parts = (n) => Array.from({ length: n }, (_, i) => PAGES.filter((_, k) => k % n === i))
await Promise.all([...parts(3).map((l) => measure(false, l)), ...parts(3).map((l) => measure(true, l))])
await browser.close(); await server.close()
const total = Object.values(steps).reduce((a, b) => a + b, 0), eights = Object.entries(steps).reduce((a, [k, n]) => a + (k % 8 ? 0 : n), 0)
console.log('Text sizes:', sizes); console.log('Spaces:', steps, `${Math.round((eights / total) * 100)}% in steps of 8, the rest in steps of 4`)
const unique = [...new Set(problems.map((p) => p.replace(/ on \S+( \(phone\))?/, '')))]
if (unique.length) { console.error(`${problems.length} off the scale, ${unique.length} different:\n${unique.slice(0, 60).join('\n')}`); process.exit(1) }
console.log(`${PAGES.length} pages, computer and phone: all on the scale.`); process.exit(0)
