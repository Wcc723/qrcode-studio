import { encodeVCard, type VCardInputData } from './vcard'

export type { VCardInputData }

/** 全部沒填，或網站欄放不進名片，就回空字串 */
export function buildVCard(d: VCardInputData): string {
  if (!Object.values(d).some(v => v.trim() !== '')) return ''
  return encodeVCard(d) ?? ''
}
