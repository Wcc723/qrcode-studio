/**
 * 電話、簡訊與電子名片共用的號碼檢查。零依賴純函式。
 *
 * 看結構，不查國碼、不管短號碼夠不夠長（110、1922、簡訊短碼都要能用）：去掉看得順眼用的分隔符號之後，
 * 只能剩下數字，最前面可以有一個 +。台灣的號碼另外看位數：分機用空白、括號或橫線接在後面時，去掉分隔符號會黏成
 * 一支更長、打不通的號碼（02-2345-6789 123 → 0223456789123），所以超過台灣號碼的長度就停下來。國碼後面多寫的 0（`+886 (0)2…`、`+886 02…`）會打到別的地方，停下來請人改，不替他刪。
 * 分機、暫停（,）、*、# 在 iPhone 與 Android 的行為不一致，一律不收。
 */

/** 看起來跟一般號碼一樣的字換成一般的寫法：全形數字、括號與 + 換半形，從通訊錄複製時夾帶的看不見的方向字元拿掉 */
export function plainPhoneText(text: string): string {
  return text.replace(/\p{Cf}/gu, '').replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
}

/** 從台灣（00x、01x）或其他國家往外打的國際冠碼 */
const DIAL_PREFIX = /^(?:0011|00\d|01[015679])/

/**
 * 去掉分隔符號之後最多幾位。更長的多半是兩支號碼黏在一起（最短的組合是兩支 7 位的市話）。
 * 國際號碼最長 15 位（E.164），不含前面的國際冠碼（00、002、009、010、011、016、019、0011）。
 */
function maxDigits(bare: string): number {
  if (bare.startsWith('+')) return 15
  const prefix = DIAL_PREFIX.exec(bare)?.[0]
  return prefix ? prefix.length + 15 : 13
}

/** 國際冠碼（或 +）加台灣的國碼 */
const TAIWAN_CODE = /^(?:\+|0011|00\d?|01[015679])886(?=[1-9])/
/** 國碼後面多寫了開頭的 0：會打到別的地方 */
const TAIWAN_CODE_ZERO = /^(?:\+|0011|00\d?|01[015679])8860/
/** +1（美國、加拿大）後面固定 10 位 */
const NORTH_AMERICA = /^(?:\+|0011|00\d?|01[015679])1(?=[2-9])/

/**
 * 台灣號碼去掉國碼、含開頭的 0 最多幾位（數位發展部「公眾電信網路號碼計畫」的總碼長）：
 * 070 網路電話 11 位；02、臺中（042、043）、南投（049）、0800、020 等 10 位；彰化（047、048）與其他縣市的市話 9 位。
 * 412、449 是全區統一的七位號碼，手機撥要加 02，連 02 是 9 位。
 */
const NINE_DIGITS = /^0(?:2412|2449|3[1-9]|4[78]|[56][1-9]|7[1-9]|8[2-4789])/
const taiwanMax = (local: string) => (local.startsWith('070') ? 11 : NINE_DIGITS.test(local) ? 9 : 10)

/** 換成台灣國內的寫法（0 開頭）；不是台灣的號碼、或沒寫區碼，回 null */
function taiwanLocal(bare: string): string | null {
  const international = TAIWAN_CODE.exec(bare)
  if (international) return `0${bare.slice(international[0].length)}`
  return !DIAL_PREFIX.test(bare) && bare.startsWith('0') ? bare : null
}

/** 位數不對：long 是太長（多打了，或分機黏在後面），mobile 是台灣 09 開頭卻不是 10 位；沒有問題回 null */
function lengthProblem(bare: string): 'long' | 'mobile' | null {
  const abroad = NORTH_AMERICA.exec(bare)
  if (abroad) return bare.length - abroad[0].length > 10 ? 'long' : null
  const local = taiwanLocal(bare)
  if (local === null) return null
  if (local.startsWith('09')) return local.length === 10 ? null : 'mobile'
  return local.length > taiwanMax(local) ? 'long' : null
}

/** 去掉國際冠碼之後有幾位（台灣的換成 0 開頭、+1 的不含 1） */
function nationalLength(bare: string): number {
  return taiwanLocal(bare)?.length ?? bare.replace(NORTH_AMERICA, '').replace(DIAL_PREFIX, '').replace('+', '').length
}

/**
 * 沒寫區碼的七、八位市話後面接分機：2345-6789 123、332-2101 6209、2345-6789（12345）。
 * 美國（3-3-4）、香港（4-4）的分段不會長這樣；大陸的 400-1234-567、忘了寫 + 的 852 2345 6789 會，所以排除
 */
const LOCAL_WITH_EXTENSION = /^(?![48]00|85[23])[2-9]\d{2,3}[\s\p{Pd}.]?\d{4}(?:[\s\p{Pd}.]+\d{1,5}|\s*\(\s*\d{1,5}\s*\))$/u

/** 還算得上是一支號碼加分機（最多 5 位）嗎？更長的是兩支號碼黏在一起 */
function fitsExtension(bare: string): boolean {
  const local = taiwanLocal(bare)
  return nationalLength(bare) <= (local === null ? 10 : taiwanMax(local)) + 5
}

/** 台灣的三、四碼服務電話：110、119、168、1922、1999 */
const SHORT_CODE = /^1(?:[016]\d|9\d\d)$/

export type PhoneProblem =
  /** 有數字以外的字、兩支號碼、國碼後面多了 0 */
  | 'format'
  /** 台灣的號碼太長，或分機黏在後面 */
  | 'long'
  /** 09 開頭卻不是 10 位 */
  | 'mobile'

/** 為什麼不能用；可以用回 null */
export function phoneProblem(raw: string): PhoneProblem | null {
  const text = plainPhoneText(raw.trim())
  const bare = bareNumber(raw)
  if (bare === null) return 'format'
  const digits = bare.replace('+', '').length
  // 先看是不是接了分機（最多 5 位），說得出要改哪裡；更長的是兩支號碼黏在一起
  const problem = LOCAL_WITH_EXTENSION.test(text) ? 'long' : lengthProblem(bare)
  if (problem && fitsExtension(bare)) return problem
  return digits > maxDigits(bare) ? 'format' : problem
}

/** 正規化成 `+886912345678` 這種寫法；不是一支號碼就回 null（空白也是 null，由呼叫端先判斷有沒有填） */
export function normalizePhoneNumber(raw: string): string | null {
  return phoneProblem(raw) ? null : bareNumber(raw)
}

/** 去掉分隔符號，只剩數字與最前面的 +；看得出不是一支號碼就回 null。長度由 phoneProblem 看 */
function bareNumber(raw: string): string | null {
  const text = raw.trim()
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(text)) return null
  const half = plainPhoneText(text)
  if (/\(\s*0\s*\)/.test(half)) return null
  const bare = half.replace(/[\s\p{Pd}.()]/gu, '')
  if (!/^\+?[0-9]+$/.test(bare) || TAIWAN_CODE_ZERO.test(bare)) return null
  if (twoShortCodes(half.split(SPACED))) return null
  // 空格兩邊都是六位以上：兩支沒寫區碼的市話（打國外的寫法不算，例如 009886 912345678）
  if (!bare.startsWith('+') && !DIAL_PREFIX.test(bare) && half.split(/\s+/).filter(part => part.replace(/\D/g, '').length >= 6).length > 1) return null
  return bare
}

const SPACED = /[\s\p{Pd}]+/u
/** 兩支服務電話寫在一起：110 119、110-119 */
const twoShortCodes = (parts: string[]) => parts.length > 1 && parts.every(part => SHORT_CODE.test(part.trim()))

/** 給使用者看的說明 */
export function phoneProblemText(raw: string, where: 'phone' | 'sms'): string | null {
  const problem = phoneProblem(raw)
  if (!problem) return null
  const bare = plainPhoneText(raw).replace(/[^\d+]/g, '')
  /** 寫了國碼時，只數國碼後面的數字 */
  const code = TAIWAN_CODE.test(bare)
  const digits = bare.replace(TAIWAN_CODE, '').length
  const extension = where === 'phone' ? '分機放不進去，請印在 QR Code 旁邊。' : '分機收不到簡訊，請拿掉。'
  const abroad = '國外的號碼請寫 + 和國碼。'
  if (problem === 'mobile') {
    return code
      ? `+886 後面的手機號碼是 9 個數字，這裡有 ${digits} 個，請檢查有沒有多打或少打。`
      : `09 開頭的手機號碼是 10 個數字，這裡有 ${digits} 個，請檢查有沒有多打或少打。${abroad}`
  }
  if (problem === 'long') {
    if (NORTH_AMERICA.test(bare)) return `號碼太長了，+1 後面是 10 個數字，這裡有 ${bare.replace(NORTH_AMERICA, '').length} 個。${extension}`
    const local = taiwanLocal(bare)
    if (local === null) return `號碼太長了，市話不含區碼最多 8 個數字，這裡有 ${digits} 個。${extension}${abroad}`
    const max = taiwanMax(local)
    return code
      ? `號碼太長了，這種號碼在 +886 後面最多 ${max - 1} 個數字，這裡有 ${digits} 個。${extension}`
      : `號碼太長了，這種號碼最多 ${max} 個數字，這裡有 ${digits} 個。${extension}${abroad}`
  }
  return `請填一支電話號碼，只收數字，最前面可以加 +。寫了 +886 就不用再加開頭的 0${where === 'phone' ? '；分機請印在 QR Code 旁邊。' : '。'}`
}

/* ---------- 電子名片的電話欄：可以帶分機、寫「張先生」，但只能有一支號碼 ---------- */

const EXT_MARK = String.raw`(?:#|ext(?:ension)?\.?|x(?=\s*\d)|轉|分機)\s*:?\s*`
const EXT_AND = String.raw`\s*(?:[/、,&]|或|及|和)\s*`
const EXT_TO = String.raw`\s*(?:~|\p{Pd}|至|到)\s*`
/**
 * 明寫的分機：#123、轉 123、分機 123、ext. 123、,123；後面可以再接別的（轉 12 或 13、分機 5271-5272、分機 123、分機 456）。
 * 「2345-6789, 2345-6780」「#123 / 2345-6789」是兩支號碼：逗號開頭的不收範圍，後面再接的範圍只收三位以內。
 * 四、五位的範圍只有一種照收：第一段就是範圍，後面那段的前兩碼跟它一樣（轉 5271-5272、5273-5274）
 */
const EXT_ITEM = `${EXT_MARK}\\d{1,6}(?:${EXT_TO}\\d{1,6})?`
const EXT_MORE = `${EXT_ITEM}|\\d{1,3}${EXT_TO}\\d{1,3}|\\d{1,6}`
const EXTENSION = new RegExp(`(?:${[
  `${EXT_MARK}(\\d\\d)\\d{2,3}${EXT_TO}\\1\\d{2,3}(?:${EXT_AND}(?:\\1\\d{2,3}${EXT_TO}\\1\\d{2,3}|${EXT_MORE}))*`,
  `${EXT_ITEM}(?:${EXT_AND}(?:${EXT_MORE}))*`,
  `[,;]\\s*\\d{1,6}(?:${EXT_AND}\\d{1,6})*`,
].join('|')})\\D*$`, 'iu')
/** 兩支號碼中間常見的寫法 */
const BETWEEN = /[/|、,;&\n]|或|及|和/

export type CardPhoneProblem =
  /** 不只一支號碼：通訊錄會存成一支，撥號時黏在一起 */
  | 'two'
  | Exclude<PhoneProblem, 'format'>

/**
 * 名片的電話欄會不會存成一支打不通的號碼；沒有問題（包括沒填）回 null。
 * 通訊錄把整欄存成一支電話，撥號只看數字：「0912-345-678 / 02-2345-6789」會變成 20 位，「02-2345-6789 123」會變成 13 位。
 */
export function cardPhoneProblem(raw: string): CardPhoneProblem | null {
  const text = plainPhoneText(raw).trim()
  const digitsOf = (part: string) => part.replace(/\D/g, '').length
  const split = (value: string, by: RegExp) => value.split(by).filter(part => digitsOf(part) > 0)
  // 110,119 的 ,119 不是分機
  if (twoShortCodes(split(text, BETWEEN)) || twoShortCodes(split(text, SPACED))) return 'two'
  const main = text.replace(EXTENSION, '')
  if (twoShortCodes(split(main, BETWEEN)) || twoShortCodes(split(main, SPACED))) return 'two'
  const bare = main.replace(/[^\d+]/g, '')
  if (!digitsOf(main)) return null
  const long = (parts: string[]) => parts.filter(part => digitsOf(part) >= 6).length > 1
  const tooLong = bare.replace('+', '').length > maxDigits(bare)
  const problem = lengthProblem(bare)
  const parts = split(main, BETWEEN)
  if (parts.length > 1) {
    // 前面幾段湊成一支完整的號碼，後面還有：兩支。區碼、0912/345/678、+886 2 2345/6789 這種分段湊不滿，不算
    const abroad = bare.startsWith('+') || DIAL_PREFIX.test(bare)
    const complete = parts.slice(1).some((_, i) => {
      const head = parts.slice(0, i + 1).join('').replace(/[^\d+]/g, '')
      return nationalLength(head) >= (taiwanLocal(head) ? 9 : abroad ? 10 : 7)
    })
    // 119 這種短碼後面接一支號碼
    if (complete || (!abroad && long(parts)) || (SHORT_CODE.test(parts[0]!.trim()) && digitsOf(parts[1]!) >= 7)) return 'two'
  }
  if (bare.lastIndexOf('+') > 0) return 'two'
  if (problem && fitsExtension(bare)) return problem
  if (tooLong) return 'two'
  // 空格隔開、兩邊都是六位以上；國際格式常寫成 +886912 345678，不算
  if (!bare.startsWith('+') && !DIAL_PREFIX.test(bare) && long(main.split(/\s+/))) return 'two'
  return problem ?? (LOCAL_WITH_EXTENSION.test(main) ? 'long' : null)
}

/** 名片電話欄的說明 */
export function cardPhoneProblemText(raw: string): string | null {
  switch (cardPhoneProblem(raw)) {
    case 'two': return '這一欄只能放一支電話，兩支會黏在一起、打不通。請留一支，另一支印在名片上。'
    case 'long': return '號碼太長了。後面是分機的話，會跟電話黏在一起，請只留電話，分機印在名片上。國外的號碼請寫 + 和國碼。'
    case 'mobile': return '手機號碼是 10 個數字（寫 +886 時是後面 9 個），請檢查有沒有多打或少打。國外的號碼請寫 + 和國碼。'
    default: return null
  }
}
