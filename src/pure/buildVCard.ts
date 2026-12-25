import { cardPhoneProblem } from './phoneNumber'

export interface VCardInputData {
  firstName: string; lastName: string; phone: string; email: string
  org: string; title: string; address: string; website: string
}

export function buildVCard(d: VCardInputData): string {
  const hasAny = Object.values(d).some(v => v.trim() !== '')
  if (!hasAny) return ''
  // 兩支號碼、分機直接接在後面：通訊錄會存成一支打不通的電話，不產生
  if (cardPhoneProblem(d.phone)) return ''
  const lines = ['BEGIN:VCARD', 'VERSION:3.0']
  lines.push(`N:${d.lastName};${d.firstName};;;`)
  lines.push(`FN:${[d.firstName, d.lastName].filter(Boolean).join(' ')}`)
  if (d.org) lines.push(`ORG:${d.org}`)
  if (d.title) lines.push(`TITLE:${d.title}`)
  if (d.phone) lines.push(`TEL:${d.phone}`)
  if (d.email) lines.push(`EMAIL:${d.email}`)
  if (d.address) lines.push(`ADR:;;${d.address};;;;`)
  if (d.website) lines.push(`URL:${d.website}`)
  lines.push('END:VCARD')
  return lines.join('\n')
}
