// Photos of classes and files of school programs. Stored privately (bucket wh-media); each one opens with a short-lived link.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export const MEDIA_BUCKET = 'wh-media'
export const MAX_FILE = 50 * 1024 * 1024
const HOUR = 3600

/** The stored files that go when a record is removed. */
export function filesOf(db, collection, id) {
  const media = (db.media || []).filter((m) => m.path)
  if (collection === 'media') return media.filter((m) => m.id === id)
  if (collection === 'schoolLogs') return media.filter((m) => m.logId === id)
  if (collection === 'schoolGroups') return media.filter((m) => m.groupId === id || db.schoolLogs.some((l) => l.id === m.logId && l.groupId === id))
  const field = { students: 'studentId', enrolments: 'enrolmentId', sessions: 'id' }[collection]
  if (!field) return []
  const gone = new Set(db.sessions.filter((s) => s[field] === id).map((s) => s.id))
  return media.filter((m) => gone.has(m.sessionId))
}

/** A phone photo is far bigger than a report needs. Redrawing it also drops the place it was taken from the file. */
async function shrink(file, side) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
  if (!img) throw new Error(`${file.name} could not be read as a photo. Save it as JPG or PNG and try again.`)
  const k = Math.min(1, side / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k)
  const pen = canvas.getContext('2d')
  pen.fillStyle = 'white'; pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.82) })
}
const asText = (blob) => new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob) })

/** Uploads one file for { sessionId } or { logId } or { groupId }. Throws with a message people can act on. */
export async function uploadMedia(file, owner, { live, add, asPhoto }) {
  const photo = asPhoto
  if (!photo && file.size > MAX_FILE) throw new Error(`${file.name} is over 50 MB. Put it in Google Drive and add the link instead.`)
  const body = photo ? await shrink(file, live ? 1600 : 480) : file
  const name = photo ? file.name.replace(/\.\w+$/, '') + '.jpg' : file.name
  const item = { ...owner, kind: photo ? 'photo' : 'file', name, size: body.size, mime: photo ? 'image/jpeg' : file.type || '' }
  if (!live) {
    if (!photo) throw new Error('Files upload on the live site. Add a link here instead.')
    return add('media', { ...item, url: await asText(body), path: '' })
  }
  const [kind, id] = owner.sessionId ? ['session', owner.sessionId] : owner.logId ? ['log', owner.logId] : ['group', owner.groupId]
  const path = `${kind}/${id}/${crypto.randomUUID()}-${name.replace(/[^\w.-]+/g, '_').slice(-80)}`
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, body, { contentType: item.mime || 'application/octet-stream' })
  if (error) throw new Error(`${file.name} did not upload. ${error.message}`)
  const saved = await add('media', { ...item, path })
  if (!saved) { await supabase.storage.from(MEDIA_BUCKET).remove([path]); throw new Error(`${file.name} did not save. Try again.`) }
  return saved
}

export async function openMedia(m) {
  if (!m.path) { window.open(m.url, '_blank', 'noopener'); return '' }
  // Opened first and filled in after, or the browser takes it for a pop-up.
  const tab = window.open('', '_blank')
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(m.path, 600)
  if (error) { tab?.close(); return 'That file did not open. Try again.' }
  if (tab) { tab.opener = null; tab.location.href = data.signedUrl } else window.location.href = data.signedUrl
  return ''
}

const known = new Map() // path -> { url, until }
/** Links to show stored photos: { [media id]: url }. Asks for all missing ones at once and keeps them for most of an hour. */
export function useMediaUrls(list) {
  const [, redraw] = useState(0)
  const paths = list.filter((m) => m.path).map((m) => m.path).sort().join('\n')
  useEffect(() => {
    const need = paths.split('\n').filter((p) => p && !(known.get(p)?.until > Date.now()))
    if (!need.length || !supabase) return undefined
    let on = true
    supabase.storage.from(MEDIA_BUCKET).createSignedUrls(need, HOUR).then(({ data }) => {
      ;(data || []).forEach((d, i) => { if (d.signedUrl) known.set(need[i], { url: d.signedUrl, until: Date.now() + (HOUR - 600) * 1000 }) })
      if (on) redraw((n) => n + 1)
    })
    return () => { on = false }
  }, [paths])
  return Object.fromEntries(list.map((m) => [m.id, m.path ? known.get(m.path)?.url : m.url]))
}
