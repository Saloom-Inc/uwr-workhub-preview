// Lead sheets, ad spend and cost per lead. Run: npm run test:leads
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { detectMapping, headerAt, toLeads } from '../supabase/functions/wh-leads/rows.js'
import { readFileSync } from 'node:fs'
import { Say, findSheets, linkOf, readTab, syncSheet } from '../supabase/functions/wh-leads/read.js'

const META = ['id', 'created_time', 'ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name', 'form_id', 'form_name', 'is_organic', 'platform', 'which_age_group_is_this_enquiry_for?', 'email', 'full_name', 'phone_number', 'lead_status', 'Priority']
const row = (n, over = {}) => META.map((h) => ({ id: `l:90000000000000${n}`, created_time: '2026-12-15T16:42:04-05:00', ad_name: 'Reel', adset_name: 'Dubai parents', campaign_name: 'WRO', platform: 'fb', email: `p${n}@example.com`, full_name: `Parent ${n}`, phone_number: `p:+97150000000${n}`, 'which_age_group_is_this_enquiry_for?': '10_to_12', lead_status: 'CREATED', ad_id: 'ag:1', ...over })[h] ?? '')
let done = 0
const test = async (name, f) => { try { await f(); done++ } catch (e) { console.error(`FAILED ${name}\n${e.message}`); process.exitCode = 1 } }

await test('a Meta lead form is recognised by itself', async () => {
  const map = detectMapping(META)
  assert.deepEqual([map.name, map.phone, map.email, map.date, map.ad, map.campaign, map.grade, map.id], ['full_name', 'phone_number', 'email', 'created_time', 'ad_name', 'campaign_name', 'which_age_group_is_this_enquiry_for?', 'id'])
  const { leads, tests } = await toLeads([META, row(1), row(2, { full_name: '<test lead: dummy data for full_name>' })], map)
  assert.equal(leads.length, 1); assert.equal(tests, 1)
  // 16:42 in Lima is already the next day in Dubai.
  assert.equal(leads[0].date, '2026-12-16'); assert.equal(leads[0].phone, '+971500000001'); assert.equal(leads[0].external_id, 'l:900000000000001')
  assert.deepEqual(leads[0].details, { lead_status: 'CREATED' })
})
await test('a website sheet without lead numbers stays the same lead when notes are added or rows are sorted', async () => {
  const heads = ['Timestamp', 'Parent Name', 'Mobile', "Child's name", 'Notes'], a = ['12/3/2026 10:00:00', 'Asha', '0501234567', 'Dev', ''], b = ['12/20/2026 9:00:00', 'Omar', '0507654321', 'Sam', '']
  const map = detectMapping(heads), one = (await toLeads([heads, a, b], map)).leads, two = (await toLeads([heads, b, [...a.slice(0, 4), 'called']], map)).leads
  assert.equal(map.student, "Child's name"); assert.equal(one[0].date, '2026-12-03') // 20 cannot be a month, so months come first here
  assert.deepEqual(one.map((l) => l.external_id).sort(), two.map((l) => l.external_id).sort())
})
await test('titles above the column names and empty rows are fine', async () => {
  const rows = [['Winter camp'], [], ['Name', 'Phone', 'Date'], ['A', '0500000001', '2026-12-01'], ['', '', ''], ['', '', '2026-12-02']]
  assert.equal(headerAt(rows), 2)
  const r = await toLeads(rows, detectMapping(rows[2])); assert.equal(r.leads.length, 1); assert.equal(r.empty, 1)
})
const reply = (status, body, headers = {}) => ({ ok: status < 400, status, headers: new Headers(headers), json: async () => body, text: async () => body })
await test('a private sheet is read with the person’s Google account, by tab number', async () => {
  const asked = []
  const fetch = async (url, o) => { asked.push([url, o.headers.Authorization]); return url.includes('/values/') ? reply(200, { values: [META, row(1)] }) : reply(200, { properties: { title: 'WRO' }, sheets: [{ properties: { title: "Dec's form", sheetId: 7 } }] }) }
  const r = await readTab({ id: 'x', gid: '7', tab: 'Old name' }, { fetch, token: 't' })
  assert.equal(r.tab, "Dec's form"); assert.ok(asked[1][0].endsWith(encodeURIComponent("'Dec''s form'"))); assert.equal(asked[1][1], 'Bearer t')
})
await test('without the Sheets API a sheet is read through Google Drive', async () => {
  const { default: xlsx } = await import('read-excel-file/universal'), file = readFileSync('tests/leads.xlsx'), asked = []
  const google = (over = {}) => async (url, o) => {
    asked.push(url); assert.equal(o.headers.Authorization, 'Bearer t')
    if (url.startsWith('https://sheets.')) return reply(403, { error: { message: 'Google Sheets API has not been used in project 1 before or it is disabled.' } })
    if (url.includes('fields=name')) return reply(200, { name: 'Meta leads', mimeType: 'application/vnd.google-apps.spreadsheet', modifiedTime: '2026-12-30T08:00:00Z', ...over })
    return { ...reply(200, {}), arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.length) }
  }
  const more = { fetch: google(), token: 't', email: 'me@x', xlsx }
  const a = await readTab({ id: 'x', gid: '77' }, more); assert.deepEqual([a.name, a.tab, a.guess, a.tabs.length], ['Meta leads', 'Form 1', true, 2]); assert.ok(asked.at(-1).includes('/export?mimeType='))
  const { leads } = await toLeads(a.rows, detectMapping(a.rows[0])); assert.deepEqual(leads.map((l) => [l.date, l.parent_name, l.phone]), [['2026-12-28', 'A Parent', '971501112233'], ['2026-12-28', 'B Parent', '+971 50 111 2244']])
  await assert.rejects(readTab({ id: 'x', tab: 'Gone' }, more), Say); await assert.rejects(readTab({ id: 'x' }, { ...more, fetch: google({ mimeType: 'text/plain' }) }), /not a Google Sheet/)
  await readTab({ id: 'x' }, { ...more, fetch: google({ mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) }); assert.ok(asked.at(-1).includes('alt=media'))
  // Nobody touched it since the last look: not read again. A change just before that look is.
  let same = 0, saved = 0; const sheet = { id: 's', spreadsheet_id: 'x', tab: 'Form 1', gid: '', mapping: {}, last_error: '' }, how = { ...more, save: async () => { saved++; return { added: 0 } }, fail: assert.fail, same: async () => { same++ } }
  await syncSheet({ ...sheet, last_synced_at: '2026-12-30T08:10:00Z' }, how); assert.deepEqual([same, saved], [1, 0]); await syncSheet({ ...sheet, last_synced_at: '2026-12-30T08:01:00Z' }, how); assert.deepEqual([same, saved], [1, 1])
  await syncSheet({ ...sheet, last_error: 'x', last_synced_at: '2026-12-30T09:00:00Z' }, how); assert.equal(saved, 2)
})
await test('finding a sheet by name', async () => {
  let url; const files = await findSheets("Dec's \\ leads", { token: 't', fetch: async (u) => { url = new URL(u); return reply(200, { files: [{ id: 'a', name: 'L', modifiedTime: 'm', owners: [{ displayName: 'Me', me: true }] }, { id: 'b', name: 'M', owners: [{ displayName: 'Haritha' }] }] }) } })
  assert.ok(url.searchParams.get('q').endsWith(String.raw`name contains 'Dec\'s \\ leads'`)); assert.deepEqual(files.map((f) => f.owner), ['', 'Haritha'])
  await assert.rejects(findSheets('', { token: 't', fetch: async () => reply(403, { error: { message: 'Request had insufficient authentication scopes.' } }) }), /tick every box/)
})
await test('problems are explained and never stop the other sheets', async () => {
  const fetch = async () => reply(200, '<html>', { 'content-type': 'text/html' })
  let why = ''; const r = await syncSheet({ id: 's', spreadsheet_id: 'x', mapping: {} }, { fetch, save: () => assert.fail(), fail: (m) => { why = m } })
  assert.match(why, /private/); assert.equal(r.error, why)
  const renamed = async () => reply(200, 'Name,Tel no,Date\nA,1,2026-12-01\n')
  await syncSheet({ id: 's', spreadsheet_id: 'x', mapping: { phone: 'Phone' } }, { fetch: renamed, save: () => assert.fail(), fail: (m) => { why = m } }); assert.match(why, /“Phone” was renamed/)
  assert.throws(() => linkOf('https://evil.example/spreadsheets/d/aaaaaaaaaaaaaaaaaaaaaaaa'), Say)
})

const vite = await createServer({ configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] }, define: { __SUPABASE_URL__: '""', __SUPABASE_KEY__: '""' } })
const { leadCosts, parseSpend, readTabs, guessFor, campaignSpent } = await vite.ssrLoadModule('/src/data/leadSources.js')
await test('a Meta export: total line skipped, ad sets added up, WhatsApp campaigns seen', () => {
  const t = [['Reporting starts', 'Reporting ends', 'Campaign name', 'Ad name', 'Results', 'Result indicator', 'Amount spent (AED)'], ['2026-12-21', '2026-12-27', '', '', '', '', '300'], ['2026-12-21', '2026-12-27', 'Camp', 'Reel', '4', 'leadgen', '100.10'], ['2026-12-21', '2026-12-27', 'Camp', 'Reel', '1', 'leadgen', '49.90'], ['2026-12-21', '2026-12-27', 'Chat', 'Photo', '6', 'onsite_conversion.messaging_conversation_started_7d', '1,150']]
  const { rows } = parseSpend(t, '2026-12-28')
  assert.deepEqual(rows.map((r) => [r.weekStart, r.adCampaign, r.amount, r.results, r.whatsapp]), [['2026-12-21', 'Camp', 150, 5, false], ['2026-12-21', 'Chat', 1150, 6, true]])
  assert.match(parseSpend([t[0], ['2026-12-01', '2026-12-28', 'Camp', '', '4', '', '100']], '2026-12-21').error, /more than one week/)
  assert.match(parseSpend([['Campaign name', 'Amount spent (USD)'], ['Camp', '100']], '2026-12-21').error, /USD/)
  assert.ok(parseSpend([['Name', 'Phone'], ['a', 'b']], '2026-12-21').error)
})
await test('a Google Ads csv: UTF-16, tabs, title lines and totals', async () => {
  const text = 'Campaign report\n"December 21, 2026 - December 27, 2026"\nCampaign\tCurrency code\tCost\tConversions\nFTC search\tAED\t"1,200.50"\t10.00\nTotal: Account\t--\t1200.50\t10\n'
  const bytes = new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer)])
  const [{ rows }] = await readTabs(new File([bytes], 'Campaign report.csv')), r = parseSpend(rows, '2026-12-21')
  assert.deepEqual([r.dated, r.rows.length, r.rows[0].amount, r.rows[0].weekStart], [false, 1, 1200.5, '2026-12-21'])
})
await test('cost per lead leaves out weeks without spend, and free channels', () => {
  const l = (enquiryDate, channel, more) => ({ enquiryDate, channel, programId: 'p', status: 'New', ...more })
  const leads = [l('2026-12-21', 'Meta Insta/FB', { adCampaign: 'Camp', adName: 'Reel' }), l('2026-12-27', 'Meta Insta/FB', { adCampaign: 'camp ', adName: 'reel', status: 'Paid' }), l('2026-12-28', 'Meta Insta/FB'), l('2026-12-22', 'Websites')]
  const adSpend = [{ weekStart: '2026-12-21', channel: 'Meta Insta/FB', programId: 'p', campaignId: 'c', adCampaign: 'Camp', adName: 'Reel', amount: 100, results: 2 }]
  const r = leadCosts({ leads, adSpend, from: '2026-12-21', to: '2027-01-04' })
  assert.deepEqual([r.all.leads, r.all.counted, r.all.perLead, r.all.perPaid], [4, 2, 50, 100])
  assert.deepEqual(r.missing, [{ channel: 'Meta Insta/FB', week: '2026-12-28', leads: 1 }])
  assert.equal(leadCosts({ leads, adSpend, by: 'ad' }).groups[0].perLead, 50)
  assert.equal(guessFor('CAMP', { leads, adSpend }).programId, 'p')
  assert.equal(campaignSpent({ id: 'c', spent: 5 }, adSpend), 100); assert.equal(campaignSpent({ id: 'd', spent: 5 }, adSpend), 5)
})
await vite.close()
console.log(`Lead sheets: ${done} checks passed.`)
