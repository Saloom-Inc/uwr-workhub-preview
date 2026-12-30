// WorkHub updates itself. Serves the demo build, then swaps in a "newer" one (same code under other file names) while pages are open.
// Run: npm run test:update
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import { build } from 'vite'
import { chromium } from 'playwright'

process.env.VITE_DEMO = '1'
const outDir = 'node_modules/.demo-update'
await build({ build: { outDir, emptyOutDir: true }, logLevel: 'error' })
const html = readFileSync(join(outDir, 'index.html'), 'utf8')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }

const cases = {
  async 'comes back to the page: updates at once'(t) { await t.release(); await t.back(); await t.updated() },
  async 'opens another page: updates there'(t) { await t.release(); await t.type(); await t.back(); await t.stays(); await t.page.locator('aside a[href="/projects"]').click(); await t.updated(); t.is(new URL(t.page.url()).pathname, '/projects') },
  async 'typed something: waits, says so, keeps the text'(t) { await t.release(); await t.type(); await t.back(); await t.stays(); await t.page.clock.runFor(10 * 60000); await t.stays(); t.is(await t.page.getByText('A new version of WorkHub is ready').count(), 1); t.is(await t.page.locator('main input:not([type=checkbox])').first().inputValue(), 'robot'); await t.page.getByRole('button', { name: 'Update now' }).click(); await t.updated() },
  async 'window open: waits until it is closed'(t) { await t.page.getByRole('button', { name: 'Create', exact: true }).click(); await t.page.waitForSelector('dialog[open]'); await t.release(); await t.back(); await t.stays(); await t.page.clock.runFor(5 * 60000); await t.stays(); await t.page.keyboard.press('Escape'); await t.page.waitForSelector('dialog[open]', { state: 'detached' }); await t.back(); await t.updated() },
  async 'page left alone on screen: finds it and updates by itself, same scroll'(t) { await t.release(); await t.page.evaluate(() => document.getElementById('main').scrollTo(0, 300)); await t.page.clock.runFor(4 * 60000); await t.stays(); await t.page.clock.runFor(2 * 60000); await t.updated(); await t.page.waitForTimeout(500); t.is(await t.page.evaluate(() => Math.round(document.getElementById('main').scrollTop)), 300) },
  async 'no new version: never reloads'(t) { await t.back(); await t.page.clock.runFor(20 * 60000); await t.stays(); t.is(await t.page.getByText('A new version of WorkHub is ready').count(), 0) },
  async 'site keeps answering with the old page: reloads once, not in a loop'(t) { t.stuck = true; await t.release(); await t.back(); await t.page.waitForFunction(() => !window.before); await t.page.waitForSelector('main h1'); await t.mark(); await t.back(); await t.page.clock.runFor(3 * 60000); await t.stays() },
  async 'site is down: nothing happens'(t) { t.down = true; await t.back(); await t.page.clock.runFor(10 * 60000); await t.stays() },
}

const browser = await chromium.launch()
const results = await Promise.all(Object.entries(cases).map(async ([name, run]) => {
  const t = { version: 1, is: (a, b) => { if (a !== b) throw new Error(`${a} instead of ${b}`) } }
  // Version 2 is the same build with "v2" in the file names. When stuck, only the check sees it and page loads still get version 1.
  const server = createServer((q, r) => {
    const path = new URL(q.url, 'http://x').pathname, file = join(outDir, path.replace('-v2.', '.'))
    if (extname(path) && path !== '/index.html') { if (!existsSync(file)) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }); return r.end(readFileSync(file)) }
    if (t.down) { r.writeHead(503); return r.end('down') }
    const v2 = t.version === 2 && !(t.stuck && path !== '/index.html')
    r.writeHead(200, { 'content-type': 'text/html' }); r.end(v2 ? html.replace(/(\/assets\/[\w.-]+?)\.(js|css)/g, '$1-v2.$2') : html)
  })
  await new Promise((ok) => server.listen(0, ok))
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 700 } }), page = await ctx.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  Object.assign(t, {
    page,
    mark: () => page.evaluate(() => { window.before = true }),
    release: async () => { t.version = 2 },
    back: async () => { await page.clock.runFor(25000); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(300) },
    type: async () => { await page.locator('main input:not([type=checkbox])').first().fill('robot'); await page.evaluate(() => document.activeElement.blur()) },
    stays: async () => { await page.waitForTimeout(300); t.is(await page.evaluate(() => !!window.before), true) },
    updated: async () => { await page.waitForSelector('script[src*="-v2."]', { state: 'attached', timeout: 8000 }); await page.waitForSelector('main h1'); t.is(await page.evaluate(() => !!window.before), false) },
  })
  try {
    await page.clock.install()
    await page.goto(`http://localhost:${server.address().port}/issues`)
    await page.waitForSelector('main h1')
    await t.mark()
    await run(t)
    if (errors.length) throw new Error(errors[0])
    return [name, '']
  } catch (e) { return [name, e.message.split('\n')[0]] } finally { await ctx.close(); server.close() }
}))
await browser.close()
results.forEach(([name, problem]) => console.log(problem ? `FAILED  ${name}: ${problem}` : `ok      ${name}`))
process.exit(results.some(([, p]) => p) ? 1 : 0)
