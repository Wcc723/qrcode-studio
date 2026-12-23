/**
 * QR payload → 站內產生器型別的解析。零依賴、零 DOM 的純函式。
 *
 * 設計約束：
 * - 「認得出類型」跟「本站表單放得進去」是兩件事。認得出、但再做一張會少掉或改掉東西時，
 *   `kind` 照標、`data` 是 null：畫面照樣顯示完整原文，只是不給「用這個內容再做一張」。
 * - `data` 的形狀就是 src/pure/build*.ts 的輸入型別；不是 null 時，`buildPayload(kind, data)`
 *   一定做得出意思相同的內容（`handoffSafe` 把關，往返測試釘住）。
 * - 判不出類型就是 `text`，絕不臆測。連最重要的那一欄都沒有（例如缺 SSID 的 WIFI:）也回 text，
 *   但 `data` 是 null：再做一張只會多一個壞掉的 QR Code。
 * - 解析結果只是資料；是否可以點開由 `classifyUri` 單獨決定，且只認 http/https。
 */
import type { QrType } from '@/types'
import { buildPayload, type PayloadInputMap } from './index'
import type { WifiInputData, WifiEncryption } from './buildWifi'
import type { EmailInputData } from './mailto'
import { decodeMailto } from './mailto'
import { decodeVCard } from './vcard'
import { WEB_SCHEMES } from './webUrl'
import type { SmsInputData } from './buildSms'

export interface UriInfo {
  /** 小寫、不含冒號；不是 URI 時為 null。 */
  scheme: string | null
  /** 只有 http/https 才有意義；國際化網域會是 punycode，避免同形字混淆。 */
  host: string | null
  /** 只有 http/https 且 host 非空才為 true。 */
  openable: boolean
  /** openable 為 true 時的正規化絕對網址，否則為 null。UI 只能拿這個當 href。 */
  href: string | null
}

const NO_URI: UriInfo = { scheme: null, host: null, openable: false, href: null }

/**
 * 去掉前後空白與 C0／C1 控制字元再判定。
 * `\u0000javascript:` 這種前綴在部分解析器裡會被忽略掉，不先剝掉就會判成「非 URI」
 * 而漏掉警示；剝掉之後才會正確地被認成 javascript scheme 並標成不可開啟。
 */
function normalizeUriText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/^[\s\u0000-\u001f\u007f-\u009f]+/, '').replace(/[\s\u0000-\u001f]+$/, '')
}

export function classifyUri(text: string): UriInfo {
  const t = normalizeUriText(text)
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(t)
  if (!m) return NO_URI
  const scheme = m[1].toLowerCase()
  // 只有 http／https 允許提供直接開啟，其餘（含未知開頭）一律只顯示文字
  if (!WEB_SCHEMES.has(scheme)) return { scheme, host: null, openable: false, href: null }
  let url: URL
  try {
    url = new URL(t)
  } catch {
    return { scheme, host: null, openable: false, href: null }
  }
  if (!url.hostname) return { scheme, host: null, openable: false, href: null }
  return { scheme, host: url.hostname, openable: true, href: url.href }
}

export type ParsedScanPayload = {
  /** `data` 是 null：認得出類型，但不能原樣放回本站的表單 */
  [K in QrType]: { kind: K; data: PayloadInputMap[K] | null; uri: UriInfo }
}[QrType]

/* ---------------- WIFI:T:…;S:…;P:…;H:…;; 與 MATMSG:TO:…;SUB:…;BODY:…;; ---------------- */

/**
 * 兩種格式共用：欄位以 `;` 分隔、整串以 `;;` 結束，值用反斜線跳脫 `\ ; , : "`。
 * 要一個字元一個字元走，用 split(';') 會把跳脫過的分號也切開。
 *
 * 欄位重複、沒有冒號、多出規格沒有的跳脫、沒有好好結束，都代表「讀得懂一部分，但不確定」：
 * `clean` 是 false，呼叫端只能拿 `fields` 判斷類型，不能拿去重新產生。
 */
const WIFI_MARK = /(?:[TSPHEAIRK]|PH2)$/
const MATMSG_MARK = /(?:TO|SUB|BODY)$/

function readFields(body: string, mark: RegExp): { fields: Map<string, string>; clean: boolean } {
  const fields = new Map<string, string>()
  let clean = true
  let raw = ''
  let value = ''
  let key: string | null = null
  let ended = false
  const text = body.trimEnd()
  for (let i = 0; i < text.length; i++) {
    let ch = text[i]
    if (ended) { clean = false; break }
    if (ch === ';') {
      if (raw === '') { ended = true; continue }
      if (key === null || fields.has(key)) clean = false
      else fields.set(key, value)
      raw = value = ''
      key = null
      continue
    }
    if (ch === ':' && key === null) { key = value; value = ''; raw += ch; continue }
    // 有些手機是直接找 `H:`、`P:` 這種標記，值裡沒跳脫的會被當成另一欄
    if (ch === ':' && mark.test(value)) clean = false
    if (ch === '\\') {
      ch = text[++i] ?? ''
      if (!/[\\;,:"]/.test(ch)) clean = false
    } else if (ch === '"') clean = false // 沒跳脫的引號：有些工具拿來包住整個值，不確定算不算內容
    raw += ch
    value += ch
  }
  if (!ended) {
    clean = false
    if (key !== null && !fields.has(key)) fields.set(key, value)
  }
  return { fields, clean }
}

const hasOnly = (fields: Map<string, string>, keys: string[]) => [...fields.keys()].every(k => keys.includes(k))

type Recognized<T> = { data: T | null } | null

/** null：連網路名稱都沒有，不算認得出來 */
function parseWifi(text: string): Recognized<WifiInputData> {
  const { fields, clean } = readFields(text.slice('WIFI:'.length), WIFI_MARK)
  const ssid = fields.get('S')
  if (!ssid) return null
  const encryption = fields.get('T') || 'nopass'
  const password = fields.get('P') ?? ''
  const hidden = fields.get('H') ?? 'false'
  const fits = clean && hasOnly(fields, ['T', 'S', 'P', 'H'])
    && ['WPA', 'WEP', 'nopass'].includes(encryption)
    && ['true', 'false'].includes(hidden)
    && !(encryption === 'nopass' && password)
  return { data: fits ? { ssid, password, encryption: encryption as WifiEncryption, hidden: hidden === 'true' } : null }
}

function parseMatmsg(text: string): Recognized<EmailInputData> {
  const { fields, clean } = readFields(text.slice('MATMSG:'.length), MATMSG_MARK)
  const to = fields.get('TO')?.trim()
  if (!to) return null
  const fits = clean && hasOnly(fields, ['TO', 'SUB', 'BODY'])
  return { data: fits ? { to, subject: fields.get('SUB') ?? '', body: (fields.get('BODY') ?? '').replace(/\r\n|\r/g, '\n') } : null }
}

/* ---------------- tel: / SMSTO: ---------------- */

/** 掃到的號碼只收半形的一般寫法：產生器會幫忙轉的全形數字，在別人的 QR Code 裡代表它本來就有問題 */
const isPlainNumber = (value: string) => /^[+\d\s().-]+$/.test(value)

function parseSmsto(rest: string): SmsInputData | null {
  const sep = rest.indexOf(':')
  const number = (sep === -1 ? rest : rest.slice(0, sep)).trim()
  return isPlainNumber(number) ? { number, message: sep === -1 ? '' : rest.slice(sep + 1) } : null
}

/* ---------------- 入口 ---------------- */

/** 表單裡只有這幾欄放得下換行；其他欄是單行輸入框，瀏覽器會把換行吃掉 */
const MULTILINE_FIELDS = new Set(['text', 'message', 'body'])

/** 最後一關：表單放得下，而且本站真的做得出來，才交棒 */
function handoffSafe<K extends QrType>(kind: K, data: PayloadInputMap[K] | null): PayloadInputMap[K] | null {
  if (!data) return null
  const lostNewline = Object.entries(data).some(([k, v]) => typeof v === 'string' && !MULTILINE_FIELDS.has(k) && /[\r\n]/.test(v))
  return !lostNewline && buildPayload(kind, data) ? data : null
}

export function parseScanPayload(raw: string): ParsedScanPayload {
  const uri = classifyUri(raw)
  const as = <K extends QrType>(kind: K, data: PayloadInputMap[K] | null) =>
    ({ kind, data: handoffSafe(kind, data), uri }) as ParsedScanPayload
  const incomplete: ParsedScanPayload = { kind: 'text', data: null, uri }

  const text = raw.trimStart()
  const rest = text.slice(text.indexOf(':') + 1)
  const upper = text.slice(0, 8).toUpperCase()

  if (upper.startsWith('WIFI:')) {
    const wifi = parseWifi(text)
    return wifi ? as('wifi', wifi.data) : incomplete
  }
  if (upper.startsWith('MATMSG:')) {
    const mail = parseMatmsg(text)
    return mail ? as('email', mail.data) : incomplete
  }
  if (upper.startsWith('SMSTO:')) {
    return /^\s*(?::|$)/.test(rest) ? incomplete : as('sms', parseSmsto(rest))
  }
  // sms: 認得出來，但本站做的是 SMSTO:，兩種在不同手機上的反應沒有保證一樣，不替使用者改格式
  if (uri.scheme === 'sms') return rest.trim() ? as('sms', null) : incomplete
  if (/^BEGIN:VCARD/i.test(text)) return as('vcard', decodeVCard(text))
  if (uri.scheme === 'mailto') {
    return /^\s*(?:\?|$)/.test(rest) ? incomplete : as('email', decodeMailto(text))
  }
  if (uri.scheme === 'tel') {
    const number = rest.trim()
    return number ? as('phone', isPlainNumber(number) ? { number } : null) : incomplete
  }
  // 寫壞的網址（http://、連接埠超出範圍）也標成網址，過不了 buildUrl 就不交棒
  if (uri.scheme && WEB_SCHEMES.has(uri.scheme)) return as('url', { url: raw.trim() })
  return { kind: 'text', data: { text: raw }, uri }
}
