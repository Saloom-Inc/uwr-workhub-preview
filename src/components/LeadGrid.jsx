// The lead log as a spreadsheet. The same rules as the form: a trial still has to be requested, and what a lead sheet filled in stays as it came.
import { useState } from 'react'
import { useStore } from '../data/store'
import { isOpen } from '../data/growth'
import { today } from '../data/dates'
import SheetGrid from './SheetGrid'
import { useRights } from './growth'
import { Badge } from './ui'

const ORDER = ['parentName', 'studentName', 'grade', 'phone', 'email', 'programId', 'status', 'ownerId', 'nextFollowUp', 'enquiryDate', 'source', 'channel', '+adName', '+adCampaign', '+sheet', 'notes', 'campaignId', 'trialDate', 'fee', 'reasonLost']
const LABEL = { grade: 'Grade / age', source: 'Source', channel: 'Channel', reasonLost: 'Reason lost', notes: 'Notes', trialDate: 'Trial date', nextFollowUp: 'Next follow-up' }
const WIDTH = { parentName: 180, grade: 100, email: 200, programId: 200, status: 160, notes: 260, fee: 100, trialDate: 120, enquiryDate: 120, nextFollowUp: 130 }
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-9)

export default function LeadGrid({ rows, filter, fields: all, onOpen, needsTrial, askTrial }) {
  const { leads, leadSheets, bulk, updateMany, remove, heads, previewing } = useStore()
  const { edits, fields, defaults } = useRights('leads', all)
  // Like a filter in Excel, a row stays put while you work on it, also when it no longer matches. Choosing a filter again tidies up.
  const [kept, setKept] = useState({ filter, ids: rows.map((l) => l.id) })
  const have = new Set(kept.ids), fresh = rows.filter((l) => !have.has(l.id)).map((l) => l.id)
  if (kept.filter !== filter) setKept({ filter, ids: rows.map((l) => l.id) })
  else if (fresh.length) setKept({ filter, ids: [...fresh, ...kept.ids] })
  const by = new Map(leads.map((l) => [l.id, l])), shown = kept.ids.map((id) => by.get(id)).filter(Boolean)

  const extra = {
    '+adName': { key: 'adName', label: 'Ad', readOnly: true, width: 180 }, '+adCampaign': { key: 'adCampaign', label: 'Ad campaign', readOnly: true, width: 180 },
    '+sheet': { key: 'sheetName', label: 'Lead sheet', readOnly: true, width: 170, get: (l) => leadSheets.find((s) => s.id === l.sheetId)?.label ?? '' },
  }
  const columns = ORDER.map((k) => {
    if (extra[k]) return extra[k]
    const f = fields.find((x) => x.name === k)
    return { key: k, label: LABEL[k] ?? f.label, width: WIDTH[k], type: ['select', 'date', 'number'].includes(f.type) ? f.type : 'text', options: f.options, allowEmpty: f.allowEmpty, required: f.required, preset: k === 'enquiryDate', lines: f.type === 'textarea',
      ...(k === 'status' && { show: (v) => <Badge value={v} /> }) }
  })
  const onEdit = async (changes) => {
    let held = 0
    const list = changes.map(({ row, patch }) => {
      if (patch.status !== 'Trial booked' || !needsTrial(row, patch.status)) return { id: row.id, patch }
      if (changes.length === 1) askTrial(row); else held++
      const { status: _, ...rest } = patch // eslint-disable-line no-unused-vars
      return { id: row.id, patch: rest }
    }).filter((x) => Object.keys(x.patch).length)
    const failed = list.length ? await updateMany('leads', list) : 0
    return [held && `${held} ${held === 1 ? 'lead needs' : 'leads need'} a trial request first. Set Trial booked one at a time.`, failed && `${failed} ${failed === 1 ? 'row was' : 'rows were'} not saved. Try those again.`].filter(Boolean).join(' ')
  }
  const onAdd = async (patches) => {
    const real = patches.filter((p) => Object.values(p).some((v) => v !== '' && v != null)), good = real.filter((p) => p.parentName), known = new Set(leads.map((l) => digits(l.phone)).filter((d) => d.length > 6))
    const trial = good.filter((p) => p.status === 'Trial booked').length, twice = good.filter((p) => known.has(digits(p.phone))).length
    const items = good.map((p) => {
      const l = { studentName: '', grade: '', phone: '', email: '', programId: '', status: 'New', ownerId: '', nextFollowUp: '', source: 'Other', channel: 'Others', campaignId: '', trialDate: '', fee: '', reasonLost: '', notes: '', ...defaults, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '')) }
      if (l.status === 'Trial booked') l.status = 'Contacted'
      return { ...l, enquiryDate: p.enquiryDate || today(), nextFollowUp: l.nextFollowUp || (isOpen(l) ? today() : '') }
    })
    if (items.length && !await bulk('leads', [], items)) return 'The new leads could not be saved. Paste them again.'
    return [items.length && `${items.length} ${items.length === 1 ? 'lead' : 'leads'} added at the top.`, real.length > good.length && `${real.length - good.length} without a parent name left out.`, twice && `${twice} ${twice === 1 ? 'has a phone number that is' : 'have phone numbers that are'} already in the log.`, trial && `${trial} set to Contacted: request the trial from the lead.`].filter(Boolean).join(' ')
  }
  const may = !previewing && edits()
  return <SheetGrid name="leads" label="Lead log" rowName="lead" columns={columns} rows={shown} blank={may ? 20 : 0} canEdit={edits} onEdit={may ? onEdit : undefined} onAdd={may ? onAdd : undefined} onOpen={onOpen}
    onDelete={may && heads('sales') ? (list) => list.forEach((l) => remove('leads', l.id)) : undefined} />
}
