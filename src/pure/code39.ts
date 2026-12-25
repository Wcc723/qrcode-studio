/**
 * Code 39 的兩種讀法。零依賴純函式。
 *
 * 標準模式照條碼上的字讀。擴充模式（Full ASCII）用 $ / + % 加一個英文字母代表小寫與其他符號：+A 是 a、/A 是 !。
 * 條碼上沒有記號說是哪一種，所以本站一律顯示條碼上實際的字，看起來像擴充模式時另外寫出那種讀法，不自己換掉。
 */

/**
 * 擴充模式的兩個字 → 一個字（ANSI/AIM BC1 的對照表）。控制字元只列會有人用的定位、換行與歸位，寫成看得見的記號；
 * 其他控制字元與沒有定義的組合不列：NT$A1 不會是有人要放一個 SOH
 */
const PAIRS: Record<string, string> = { $I: '⟨TAB⟩', $J: '⟨LF⟩', $M: '⟨CR⟩' }
const add = (sign: string, letters: string, chars: string) => {
  ;[...letters].forEach((letter, i) => { PAIRS[sign + letter] = chars[i]! })
}
add('+', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')
add('/', 'ABCDEFGHIJKLOZ', '!"#$%&\'()*+,/:')
add('%', 'FGHIJKLMNOPQRSVW', ';<=>?[\\]^_{|}~@`')

/**
 * 電子發票的手機條碼：/ 加 7 碼，由數字、大寫英文與 + - . 組成。照字面讀就是正確的內容，
 * 不能提擴充模式的讀法：/E7E6888 會變成 %7E6888。
 */
const MOBILE_CARRIER = /^\/[0-9A-Z.+-]{7}$/
export const isMobileCarrier = (text: string) => MOBILE_CARRIER.test(text)

/** 用擴充模式讀的話是什麼；不像擴充模式（有一個符號後面不是定義過的字母）、或是手機條碼時回 null */
export function code39FullAscii(text: string): string | null {
  if (!/[$/+%]/.test(text) || isMobileCarrier(text)) return null
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    if (!'$/+%'.includes(ch)) {
      out += ch
      continue
    }
    const full = PAIRS[ch + (text[i + 1] ?? '')]
    if (!full) return null
    out += full
    i += 1
  }
  return out
}
