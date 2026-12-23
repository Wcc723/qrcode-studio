/**
 * `mailto:` 的編碼與解碼（RFC 6068），Email 產生器與掃描器共用。零依賴純函式。
 *
 * 只處理本站表單的三個欄位：一位收件者、主旨、內文。`+` 在 mailto 裡就是 `+`，空白是 `%20`；
 * 內文換行一律輸出 `%0D%0A`。
 */
export interface EmailInputData { to: string; subject: string; body: string }

const ATEXT = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?'
const ADDRESS = new RegExp(`^${ATEXT}(?:\\.${ATEXT})*@${LABEL}(?:\\.${LABEL})+$`)

/** 一個完整的一般 Email 地址（英數；不收顯示名稱、多位收件者、中文信箱） */
export function isEmailAddress(address: string): boolean {
  return ADDRESS.test(address)
}

function encode(value: string): string | null {
  try {
    return encodeURIComponent(value)
  } catch {
    return null // 半個 emoji 之類的壞字元
  }
}

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

/** 資料放不進 mailto 就回 null */
export function encodeMailto({ to, subject, body }: EmailInputData): string | null {
  const address = to.trim()
  if (!isEmailAddress(address) || /[\r\n]/.test(subject)) return null
  const at = address.lastIndexOf('@')
  const local = encodeURIComponent(address.slice(0, at)).replace(/%2B/g, '+').replace(/%24/g, '$')
  const s = encode(subject)
  const b = encode(body.replace(/\r\n|\r|\n/g, '\r\n'))
  if (s === null || b === null) return null
  const params = [s && `subject=${s}`, b && `body=${b}`].filter(Boolean)
  return `mailto:${local}${address.slice(at)}${params.length ? `?${params.join('&')}` : ''}`
}

/** 有任何放不進表單、或沒辦法確定意思的內容就回 null */
export function decodeMailto(text: string): EmailInputData | null {
  const rest = text.slice(text.indexOf(':') + 1)
  // # 後面是片段，不屬於任何欄位；沒編碼的空白，各家郵件 App 會留會丟不一定
  if (/[#\s]/.test(rest)) return null
  const q = rest.indexOf('?')
  const to = decode(q === -1 ? rest : rest.slice(0, q))
  if (to === null || !isEmailAddress(to)) return null
  const fields = new Map<string, string>()
  for (const pair of q === -1 ? [] : rest.slice(q + 1).split('&')) {
    const eq = pair.indexOf('=')
    const key = pair.slice(0, eq).toLowerCase()
    const value = decode(pair.slice(eq + 1))
    if (eq <= 0 || value === null || (key !== 'subject' && key !== 'body') || fields.has(key)) return null
    fields.set(key, value)
  }
  return { to, subject: fields.get('subject') ?? '', body: (fields.get('body') ?? '').replace(/\r\n|\r/g, '\n') }
}
