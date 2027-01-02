// WhatsApp broadcasts: everything that can be checked without the network. Used by the server function, the page and the tests.

/** A phone number the way WhatsApp wants it: digits with the country code. '' when it can't be one. Mirrors wh_wa_phone in the database. */
export function waPhone(v) {
  let d = String(v ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (/^05\d{8}$/.test(d)) d = `971${d.slice(1)}`
  else if (/^5\d{8}$/.test(d)) d = `971${d}`
  else if (/^97105\d{8}$/.test(d)) d = `971${d.slice(4)}`
  return /^[1-9]\d{9,14}$/.test(d) ? d : ''
}

/** How many numbers in {{1}}, {{2}} a text asks for. */
export const varCount = (body) => Math.max(0, ...[...String(body ?? '').matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])))
export const fillIn = (body, vars) => String(body ?? '').replace(/\{\{(\d+)\}\}/g, (all, n) => vars[n - 1] || all)

/** What a blank can be filled with. */
export const FILLS = [['first_name', 'First name of the parent'], ['program', 'Program they asked about or joined'], ['text', 'The same words for everyone']]

/** A template as Meta lists it, in the shape WorkHub keeps. why: the reason WorkHub can't send it, or ''. */
export function readTemplate(t) {
  const part = (type) => (t.components ?? []).find((c) => c.type === type)
  const head = part('HEADER'), buttons = part('BUTTONS')?.buttons ?? [], body = part('BODY')?.text ?? ''
  const why = t.parameter_format === 'NAMED' ? 'Its blanks have names. Make it with numbers, like {{1}}.'
    : head && head.format !== 'TEXT' ? 'It has a picture, video or file at the top, which WorkHub can’t send yet.'
      : /\{\{/.test(head?.text ?? '') ? 'It has a blank in its title.'
        : buttons.some((b) => /\{\{/.test(b.url ?? '') || !['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(b.type)) ? 'It has a button that needs its own details.' : ''
  return { meta_id: String(t.id ?? ''), name: t.name, language: t.language, category: t.category ?? '', status: t.status ?? '', header: head?.format === 'TEXT' ? head.text ?? '' : '', body, footer: part('FOOTER')?.text ?? '', buttons: buttons.map((b) => b.text ?? ''), why }
}

/** The request for one message. ref comes back with every status, so an update finds its message. */
export const sendBody = ({ phone, template, language, vars, ref }) => ({
  messaging_product: 'whatsapp', to: phone, type: 'template', ...(ref && { biz_opaque_callback_data: ref }),
  template: { name: template, language: { code: language }, ...(vars.length && { components: [{ type: 'body', parameters: vars.map((t) => ({ type: 'text', text: String(t || '-').replace(/\s+/g, ' ').trim().slice(0, 300) })) }] }) },
})

/**
 * What to do after Meta refuses a message. 'later': it was certainly not sent, try again. 'stop': something is wrong with the account or
 * the template, so pause the broadcast. 'no': only this person can't get it.
 */
export function afterError(status, code) {
  if (status === 429 || [4, 80007, 130429, 131056].includes(code)) return 'later'
  if (status === 401 || status === 403 || [0, 10, 190, 200, 131031, 131042, 131045, 131048, 131064, 132000, 132001, 132007, 132012, 132015, 132016, 133010, 368].includes(code)) return 'stop'
  return 'no'
}
const REASONS = {
  131026: 'Not on WhatsApp, or can’t get messages', 131049: 'WhatsApp held it back: this person got enough marketing messages lately', 131050: 'Stopped marketing messages from us in WhatsApp',
  131048: 'WhatsApp limits this number because people blocked or reported messages', 131042: 'The payment card in Meta needs attention', 131031: 'Meta has locked this WhatsApp account',
  190: 'The WhatsApp key has expired', 132001: 'This template is not in Meta, or not in this language', 132015: 'Meta paused this template because of low quality', 132016: 'Meta switched this template off', 133010: 'The number is not registered with WhatsApp yet',
}
export const reason = (code, text) => REASONS[code] ?? (String(text || '').slice(0, 200) || 'WhatsApp did not accept it')

/** Someone who wants no more messages, in the words people use. Whole message only: "please don't stop" is not one. */
export const isStop = (text) => /^(stop|stop all|stop promotions|stop messages|stop messaging me|stop sending( me)?( messages)?|unsubscribe|unsubscribe me|opt out|optout|remove me|remove my number|no more messages|do not message me|don'?t message me|توقف|إيقاف|ايقاف|الغاء الاشتراك|إلغاء الاشتراك)$/i.test(String(text ?? '').replace(/’/g, "'").replace(/\bplease\b/gi, '').replace(/[.!,\s]+/g, ' ').trim())

/** What Meta sends to the webhook, in short: updates of our messages, what people wrote, and who used WhatsApp's own stop button. */
export function readWebhook(payload, phoneId) {
  const out = { statuses: [], messages: [], choices: [] }, at = (t) => new Date(Number(t) * 1000 || Date.now()).toISOString()
  for (const { value: v = {}, field } of (payload?.entry ?? []).flatMap((e) => e.changes ?? [])) {
    if (phoneId && v.metadata?.phone_number_id && v.metadata.phone_number_id !== phoneId) continue
    if (field === 'messages') {
      for (const s of v.statuses ?? []) {
        const e = s.errors?.[0]
        out.statuses.push({ wa_id: s.id, ref: s.biz_opaque_callback_data ?? '', status: s.status, at: at(s.timestamp), error: e ? reason(e.code, e.title ?? e.message) : '', stopped: e?.code === 131050, phone: waPhone(s.recipient_id) })
      }
      for (const m of v.messages ?? []) {
        if (m.type === 'reaction') continue
        const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? m[m.type]?.caption ?? ''
        const phone = waPhone(m.from)
        if (phone) out.messages.push({ wa_id: m.id, phone, name: v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? '', text: text || `(${m.type === 'unsupported' ? 'message' : m.type}, open it in WhatsApp)`, at: at(m.timestamp), stop: isStop(text) })
      }
    }
    if (field === 'user_preferences') {
      for (const p of v.user_preferences ?? []) if (p.category === 'marketing_messages' && ['stop', 'resume'].includes(p.value)) out.choices.push({ phone: waPhone(p.wa_id), stop: p.value === 'stop' })
    }
  }
  return out
}

/** Is this really from Meta? It signs the body with the app secret. */
export async function signedByMeta(raw, header, secret) {
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(header ?? '')?.[1]
  if (!hex || !secret) return false
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16)), enc.encode(raw))
}
