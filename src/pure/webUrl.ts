/**
 * 「算不算一般網址」的唯一判定：網址產生器與掃描器共用。零依賴、零 DOM。
 *
 * 只看寫法，不查 DNS、不連線，也不替目的地背書。內網、localhost、IP 照樣放行。
 * 通過時回傳的就是使用者貼的那一串（頂多補上 https://），不重寫大小寫、編碼或追蹤參數。
 */

/** 只有這兩種開頭會被手機當成網頁開啟；掃描器的「在新分頁開啟」也只認它們 */
export const WEB_SCHEMES: ReadonlySet<string> = new Set(['http', 'https'])

export type WebUrlIssue = 'unsupported-scheme' | 'missing-host' | 'invalid-syntax' | 'credentials-not-supported'
/** 貼錯類型時，該用哪一個 */
export type OtherType = 'email' | 'phone' | 'sms'
export type WebUrlCheck =
  | { status: 'empty' }
  | { status: 'ok'; url: string }
  | { status: WebUrlIssue; belongsTo?: OtherType }

const OTHER_TYPES: ReadonlyMap<string, OtherType> = new Map([['mailto', 'email'], ['matmsg', 'email'], ['tel', 'phone'], ['sms', 'sms'], ['smsto', 'sms']])

/** 空白、控制字元，以及複製貼上時常夾帶、眼睛看不到的字元 */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\s\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/

/** 沒寫 https:// 但帶了連接埠（example.com:8080、localhost:5173）：冒號前面是主機，不是開頭 */
function isBareHostPort(text: string): boolean {
  const host = /^([^\s/?#:@]+):\d{1,5}(?=[/?#]|$)/.exec(text)?.[1]
  return !!host && (host.includes('.') || host.toLowerCase() === 'localhost')
}

export function checkWebUrl(raw: string): WebUrlCheck {
  const text = raw.trim()
  if (!text) return { status: 'empty' }

  const scheme = isBareHostPort(text) ? undefined : /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1].toLowerCase()
  if (scheme && !WEB_SCHEMES.has(scheme)) return { status: 'unsupported-scheme', belongsTo: OTHER_TYPES.get(scheme) }
  if (!scheme && /^[^\s/?#:@]+@[^\s/?#:@]+$/.test(text)) return { status: 'unsupported-scheme', belongsTo: 'email' }
  if (UNSEEN.test(text) || text.includes('\\') || /%(?![0-9a-f]{2})/i.test(text)) return { status: 'invalid-syntax' }

  const url = scheme ? text : `https://${text}`
  // 瀏覽器會自動修好 https:example.com 這種寫法，手機相機不一定會，所以 // 一定要在
  const authority = /^https?:\/\/([^/?#]*)/i.exec(url)?.[1]
  if (authority === undefined) return { status: 'invalid-syntax' }
  if (!authority) return { status: 'missing-host' }
  if (authority.includes('@')) return { status: 'credentials-not-supported' }
  if (/[。．｡]/.test(authority)) return { status: 'invalid-syntax' } // 中文輸入法的句點，不是每支手機都會幫忙換
  // 只打一個詞（hello）多半是貼錯；內網的主機名稱請自己寫上 http://
  if (!scheme && !/[.[]|^localhost(?::|$)/i.test(authority)) return { status: 'missing-host' }
  // 結尾是冒號：多半是貼了兩次的 https://https://…
  if (authority.endsWith(':')) return { status: 'invalid-syntax' }

  let hostname: string
  try {
    hostname = new URL(url).hostname
  } catch {
    return { status: 'invalid-syntax' }
  }
  if (!/[\p{L}\p{N}]/u.test(hostname)) return { status: 'missing-host' }
  if (/^\.|\.\./.test(hostname)) return { status: 'invalid-syntax' }
  // 3.14 會被解讀成 3.0.0.14：跟使用者打的不是同一個地方
  if (/^\d+(?:\.\d+){3}$/.test(hostname) && authority.replace(/:\d+$/, '') !== hostname) return { status: 'invalid-syntax' }
  return { status: 'ok', url }
}
