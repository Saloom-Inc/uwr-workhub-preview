// WhatsApp broadcasts: the rules that need no network. Run: npm run test:whatsapp
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { afterError, fillIn, isStop, readTemplate, readWebhook, sendBody, signedByMeta, varCount, waPhone } from '../supabase/functions/wh-whatsapp/rules.js'
let done = 0
const test = async (name, f) => { try { await f(); done++ } catch (e) { console.error(`FAILED ${name}\n${e.message}`); process.exitCode = 1 } }

await test('phone numbers', () => { for (const [a, b] of [['050 111 1111', '971501111111'], ['501111111', '971501111111'], ['+971 (0)50 111 1111', '971501111111'], ['00971501111111', '971501111111'], ['+91 98470 12345', '919847012345'], ['12', ''], [null, '']]) assert.equal(waPhone(a), b) })
await test('STOP is heard, also in Arabic, and only when it is the whole message', () => {
  for (const s of ['STOP', 'stop.', 'Stop promotions', 'Please stop', 'unsubscribe!', 'Don’t message me', 'إيقاف']) assert.ok(isStop(s), s)
  for (const s of ['Please don’t stop', 'Where is the bus stop?', 'Yes', '', 'Can we stop by on Saturday?']) assert.ok(!isStop(s), s)
})
await test('blanks', () => { assert.equal(varCount('Hi {{1}}, {{2}} and {{1}}'), 2); assert.equal(fillIn('Hi {{1}}, {{2}}', ['Rana', '$& camp']), 'Hi Rana, $& camp') })
await test('one message for Meta', () => {
  const b = sendBody({ phone: '971501111111', template: 'offer', language: 'en', vars: ['Rana\n R', ''], ref: 'x1' })
  assert.deepEqual([b.to, b.biz_opaque_callback_data, b.template.components[0].parameters.map((p) => p.text)], ['971501111111', 'x1', ['Rana R', '-']])
  assert.equal(sendBody({ phone: '1', template: 'a', language: 'en', vars: [], ref: '' }).template.components, undefined)
})
await test('templates WorkHub can’t send say why', () => {
  const t = (components, more) => readTemplate({ id: 1, name: 'a', language: 'en', status: 'APPROVED', category: 'MARKETING', components, ...more })
  assert.equal(t([{ type: 'BODY', text: 'Hi {{1}}' }, { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Stop promotions' }] }]).why, '')
  assert.match(t([{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Hi' }]).why, /picture/); assert.match(t([], { parameter_format: 'NAMED' }).why, /numbers/); assert.match(t([{ type: 'BUTTONS', buttons: [{ type: 'URL', text: 'x', url: 'https://a/{{1}}' }] }]).why, /button/)
})
await test('after an error: wait, pause or leave out', () => { assert.deepEqual([afterError(429, 130429), afterError(401, 190), afterError(400, 131026), afterError(400, 131049), afterError(400, 132001)], ['later', 'stop', 'no', 'no', 'stop']) })
await test('what Meta reports', () => {
  const v = (field, value) => ({ entry: [{ changes: [{ field, value: { metadata: { phone_number_id: '9' }, ...value } }] }] })
  const s = readWebhook(v('messages', { statuses: [{ id: 'w', status: 'failed', recipient_id: '971501111111', timestamp: '1767300000', biz_opaque_callback_data: 'x', errors: [{ code: 131050 }] }] }), '9').statuses[0]
  assert.deepEqual([s.ref, s.stopped, s.phone], ['x', true, '971501111111'])
  const m = readWebhook(v('messages', { contacts: [{ wa_id: '971501111111', profile: { name: 'Rana' } }], messages: [{ id: 'i', from: '971501111111', type: 'button', button: { text: 'Stop promotions' } }, { id: 'j', from: '971501111111', type: 'image', image: {} }] }), '9').messages
  assert.deepEqual(m.map((x) => [x.name, x.stop]), [['Rana', true], ['Rana', false]])
  assert.equal(readWebhook(v('messages', { messages: [{ id: 'i', from: '971501111111', type: 'text', text: { body: 'hi' } }] }), '8').messages.length, 0)
  assert.deepEqual(readWebhook(v('user_preferences', { user_preferences: [{ wa_id: '971501111111', category: 'marketing_messages', value: 'stop' }] }), '9').choices, [{ phone: '971501111111', stop: true }])
})
await test('only Meta can report', async () => {
  const raw = '{"a":"é"}', sig = `sha256=${createHmac('sha256', 'key').update(raw).digest('hex')}`
  assert.ok(await signedByMeta(raw, sig, 'key')); assert.ok(!await signedByMeta(`${raw} `, sig, 'key')); assert.ok(!await signedByMeta(raw, sig, '')); assert.ok(!await signedByMeta(raw, 'sha256=00', 'key'))
})
if (!process.exitCode) console.log(`WhatsApp broadcasts: ${done} checks passed.`)
