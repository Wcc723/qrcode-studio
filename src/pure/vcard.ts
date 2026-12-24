/**
 * vCard 3.0（RFC 2426）的編碼與解碼，電子名片產生器與掃描器共用。零依賴純函式。
 *
 * - 文字欄位跳脫 `\ ; ,` 與換行；URL 是網址，不跳脫。
 * - 每行用 CRLF 結尾，超過 75 bytes 折行（下一行開頭加一個空格）。
 * - 解碼只收「本站表單放得進去、再做一次不會少東西」的卡片，其餘回 null：原文仍會完整顯示，只是不交棒。
 */
import { isEmailAddress } from './mailto'
import { plainPhoneText } from './phoneNumber'
import { checkWebUrl } from './webUrl'

export interface VCardInputData {
  firstName: string; lastName: string; phone: string; email: string
  org: string; title: string; address: string; website: string
}

const LINE_LIMIT = 75
const encoder = new TextEncoder()
const byteLength = (s: string) => encoder.encode(s).length

function escapeText(value: string): string {
  return value.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')
}

/** 折行：以「一個字，或一組跳脫」為單位往下放，不切斷多位元字元，也不把反斜線跟後面的字拆開 */
function fold(line: string): string {
  let out = ''
  let used = 0
  for (const unit of line.match(/\\.|[\s\S]/gu) ?? []) {
    const size = byteLength(unit)
    if (used + size > LINE_LIMIT) { out += '\r\n '; used = 1 }
    out += unit
    used += size
  }
  return out
}

/** 填了卻存進通訊錄也不能用的欄位；沒填的不算。電話在名片裡可以帶分機，所以只要求從號碼開始寫 */
export function vcardIssues(d: VCardInputData): { phone: boolean; email: boolean; website: boolean } {
  return {
    phone: !!d.phone.trim() && !/^[+(\s]*\d/.test(plainPhoneText(d.phone)),
    email: !!d.email.trim() && !isEmailAddress(d.email.trim()),
    website: !['ok', 'empty'].includes(checkWebUrl(d.website).status),
  }
}

/** 有填錯的欄位就回 null */
export function encodeVCard(d: VCardInputData): string | null {
  if (Object.values(vcardIssues(d)).includes(true)) return null
  const lines = [
    'BEGIN:VCARD', 'VERSION:3.0',
    `N:${escapeText(d.lastName)};${escapeText(d.firstName)};;;`,
    `FN:${escapeText(displayName(d))}`,
  ]
  if (d.org.trim()) lines.push(`ORG:${escapeText(d.org)}`)
  if (d.title.trim()) lines.push(`TITLE:${escapeText(d.title)}`)
  if (d.phone.trim()) lines.push(`TEL:${escapeText(plainPhoneText(d.phone))}`)
  if (d.email.trim()) lines.push(`EMAIL:${escapeText(d.email.trim())}`)
  if (d.address.trim()) lines.push(`ADR:;;${escapeText(d.address)};;;;`)
  const website = checkWebUrl(d.website)
  if (website.status === 'ok') lines.push(`URL:${website.url}`) // 沒寫開頭的補上 https://，跟網址產生器一樣
  lines.push('END:VCARD')
  return lines.map(fold).join('\r\n')
}

type NameParts = Pick<VCardInputData, 'firstName' | 'lastName'>
/** 只有漢字、假名、諺文（含長音 ー、分開存的濁點與異體字選擇符 \p{M}）。帶間隔號的多半是外文譯名，不算 */
const CJK_NAME = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー][\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー\p{M}]*$/u

/** 通訊錄上顯示的名字：姓和名都是中日韓文字時姓在前、不加空格，其他照「名 姓」（#32） */
function displayName(d: NameParts): string {
  const [first, last] = [d.firstName.trim(), d.lastName.trim()]
  return CJK_NAME.test(first) && CJK_NAME.test(last) ? last + first : givenNameFirst(d)
}

function givenNameFirst({ firstName, lastName }: NameParts): string {
  return [firstName, lastName].filter(Boolean).join(' ')
}

/** 還原跳脫；出現規格沒有的跳脫，或結尾只剩一個反斜線，就回 null */
function unescapeText(value: string): string | null {
  const rest = value.replace(/\\[\\;,nN]/g, '')
  if (rest.includes('\\')) return null
  return value.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
}

/** 照沒有跳脫的分隔符號切開，每一段再還原。任何一段壞掉就整個回 null */
function splitValue(value: string, separator: ';' | ','): string[] | null {
  const parts: string[] = []
  let current = ''
  for (const unit of value.match(/\\[\s\S]|[\s\S]/g) ?? []) {
    if (unit === separator) { parts.push(current); current = '' } else current += unit
  }
  parts.push(current)
  const decoded = parts.map(unescapeText)
  return decoded.includes(null) ? null : (decoded as string[])
}

/** 寫了跟沒寫一樣的參數（規格的預設值）。其他參數（手機、公司電話⋯）表單放不進去，不能默默丟掉 */
const NO_OP_PARAMS: Record<string, RegExp> = {
  TEL: /^TYPE=VOICE$/i,
  EMAIL: /^TYPE=INTERNET$/i,
  URL: /^VALUE=URI$/i,
}
const isNoOpParam = (name: string, param: string) => /^CHARSET="?UTF-8"?$/i.test(param) || !!NO_OP_PARAMS[name]?.test(param)

interface Property { name: string; params: string[]; value: string }

/** `group.NAME;PARAM=…:value`；參數值可以用引號包住冒號與分號 */
function readProperty(line: string): Property | null {
  const m = /^(?:[A-Za-z0-9-]+\.)?([A-Za-z0-9-]+)((?:;(?:"[^"]*"|[^":;])+)*):([\s\S]*)$/.exec(line)
  if (!m) return null
  return { name: m[1].toUpperCase(), params: m[2].match(/(?:"[^"]*"|[^";])+/g) ?? [], value: m[3] }
}

export function decodeVCard(text: string): VCardInputData | null {
  const lines = text.replace(/(?:\r\n|\r|\n)[ \t]/g, '').split(/\r\n|\r|\n/).filter(l => l.trim())
  const props = lines.map(readProperty)
  if (props.length < 3 || props.includes(null)) return null
  const [begin, ...rest] = props as Property[]
  const end = rest.pop()!
  const isMarker = (p: Property, name: string) => p.name === name && !p.params.length && p.value.trim().toUpperCase() === 'VCARD'
  if (!isMarker(begin, 'BEGIN') || !isMarker(end, 'END')) return null

  const seen = new Map<string, string>()
  for (const { name, params, value } of rest) {
    if (seen.has(name) || params.some(p => !isNoOpParam(name, p))) return null
    seen.set(name, value)
  }

  const d: VCardInputData = { firstName: '', lastName: '', phone: '', email: '', org: '', title: '', address: '', website: '' }
  let fullName: string | null = null
  if (seen.get('VERSION')?.trim() !== '3.0') return null
  seen.delete('VERSION')
  for (const [name, value] of seen) {
    switch (name) {
      case 'N':
      case 'ADR': {
        // 這兩欄裡沒跳脫的逗號代表「同一格有好幾個值」，表單只有一格，放不進去
        const parts = splitValue(value, ';')
        if (!parts || splitValue(value, ',')?.length !== 1) return null
        const kept = name === 'N' ? [0, 1] : [2]
        if (parts.some((p, i) => p.trim() && !kept.includes(i))) return null
        if (name === 'N') { d.lastName = parts[0]; d.firstName = parts[1] ?? '' } else d.address = parts[2] ?? ''
        break
      }
      case 'ORG': {
        const parts = splitValue(value, ';')
        if (!parts || parts.slice(1).some(p => p.trim())) return null // 部門
        d.org = parts[0]
        break
      }
      case 'URL':
        d.website = value.trim()
        break
      case 'FN': case 'TITLE': case 'TEL': case 'EMAIL': {
        const plain = unescapeText(value)
        if (plain === null) return null
        if (name === 'FN') fullName = plain
        else d[({ TITLE: 'title', TEL: 'phone', EMAIL: 'email' } as const)[name]] = plain
        break
      }
      default:
        return null
    }
  }
  // 顯示名稱是由姓、名組回去的，組不回同一個名字就不替他改名。1.15.2 以前的中文名片寫成「小明 王」，也認得
  if (fullName !== null && ![displayName(d), givenNameFirst(d)].some(name => name.trim() === fullName!.trim())) return null
  return Object.values(d).some(v => v.trim()) ? d : null
}
