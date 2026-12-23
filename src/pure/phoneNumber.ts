/**
 * 電話與簡訊共用的號碼檢查。零依賴純函式。
 *
 * 只看結構，不查國碼、不管位數夠不夠（110、1922、簡訊短碼都要能用）：去掉看得順眼用的分隔符號之後，
 * 只能剩下數字，最前面可以有一個 +。國碼後面多寫的 0（`+886 (0)2…`、`+886 02…`）會打到別的地方，停下來請人改，不替他刪。
 * 分機、暫停（,）、*、# 在 iPhone 與 Android 的行為不一致，一律不收。
 */

/** 看起來跟一般號碼一樣的字換成一般的寫法：全形數字、括號與 + 換半形，從通訊錄複製時夾帶的看不見的方向字元拿掉 */
export function plainPhoneText(text: string): string {
  return text.replace(/\p{Cf}/gu, '').replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
}

/** 從台灣或其他國家往外打的國際冠碼 */
const DIAL_PREFIX = /^(?:0011|00\d|01[01])/

/**
 * 去掉分隔符號之後最多幾位。更長的多半是兩支號碼黏在一起（最短的組合是兩支 7 位的市話）。
 * 國際號碼最長 15 位（E.164），不含前面的國際冠碼（00、002、009、010、011、0011）。
 */
function maxDigits(bare: string): number {
  if (bare.startsWith('+')) return 15
  const prefix = DIAL_PREFIX.exec(bare)?.[0]
  return prefix ? prefix.length + 15 : 13
}

/** 正規化成 `+886912345678` 這種寫法；不是一支號碼就回 null（空白也是 null，由呼叫端先判斷有沒有填） */
export function normalizePhoneNumber(raw: string): string | null {
  const text = raw.trim()
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(text)) return null
  const half = plainPhoneText(text)
  if (/\(\s*0\s*\)/.test(half)) return null
  const bare = half.replace(/[\s\p{Pd}.()]/gu, '')
  if (!/^\+?[0-9]+$/.test(bare) || bare.startsWith('+8860')) return null
  // 空格兩邊都是六位以上：兩支沒寫區碼的市話（打國外的寫法不算，例如 009886 912345678）
  if (!bare.startsWith('+') && !DIAL_PREFIX.test(bare) && half.split(/\s+/).filter(part => part.replace(/\D/g, '').length >= 6).length > 1) return null
  return bare.replace('+', '').length <= maxDigits(bare) ? bare : null
}
