/**
 * 使用者說過「第一列是欄名」：記住他說的是哪一列，之後在框裡改字也認得。
 *
 * - 那一列離開第一列又回來（刪掉再打回去、上面插一列再刪掉）：照舊當欄名。
 * - 只改了幾個字：還是那一列，記的字跟著改。
 * - 第一列換成完全不同的字：分不出是新的欄名還是一筆資料，照樣做成碼，問一句。少做一張看不出來，不自己丟掉。
 */
import { HAS_LINK, cellKind, rowKey } from './columns'
import { isBlankRow } from './table'

type Rows = readonly (readonly string[])[]

export interface SaidHeader {
  /** 那一列現在的字 */
  text: string
  /** 他說的時候的字：改過幾次之後，還像不像同一個欄名，跟這個比 */
  first: string
  /** 那一列還在第一列 */
  here: boolean
  /** 有過另一列跟它同字，或後來對著別的第一列說過不是欄名：離開再回來時分不出來，要問 */
  unsure: boolean
  /** 分不出是欄名還是資料、使用者還沒回答的列。只有在第一列的時候才問 */
  asking: readonly string[]
}

const count = (rows: Rows, key: string) => rows.filter(cells => rowKey(cells) === key).length
const filled = (rows: Rows) => rows.filter(cells => !isBlankRow(cells)).length

/** 使用者說 top 這一列是欄名。before 是之前記的：上一次說的是另一列、那一列也還在，回到第一列時要問 */
export function sayHeader(rows: Rows, top: string, before: SaidHeader | null = null): SaidHeader {
  const asking = before ? [before.text, ...before.asking].filter(key => key !== top && count(rows, key) > 0) : []
  return { text: top, first: top, here: true, unsure: count(rows, top) > 1, asking }
}

/** 使用者說 top 這一列不是欄名：說的就是記住的那一列才忘掉，別列的話先留著，回來時再問 */
export function denyHeader(said: SaidHeader | null, top: string): SaidHeader | null {
  if (!said || said.text === top) return null
  return { ...said, here: false, unsure: true, asking: said.asking.filter(key => key !== top) }
}

/** 同一份文字出現過兩次、當時記的不一樣：復原時分不出是哪一次，有記的留著，回到第一列時用問的 */
export function mergeHeader(before: SaidHeader | null, now: SaidHeader | null): SaidHeader | null {
  const said = now ?? before
  if (!said) return null
  const other = before && before.text !== said.text ? [before.text] : []
  return {
    ...said,
    unsure: said.unsure || before?.text !== now?.text || !!before?.unsure,
    asking: [...new Set([...other, ...(before?.asking ?? []), ...(now?.asking ?? [])])],
  }
}

/**
 * 整份換掉、第一列不是他說的那一列（或分不出來）：新的一份裡還有那一列、或還沒回答的列，就繼續記著；都沒有就忘掉。
 * 只剩還沒回答的列，就不是同一份了：他說的那一列再出現，用問的。
 */
export function keepHeader(said: SaidHeader, rows: Rows, top: string): SaidHeader | null {
  const asking = said.asking.filter(key => count(rows, key) > 0)
  const gone = !count(rows, said.text)
  if (!asking.length && gone) return null
  return { ...said, here: false, unsure: said.unsure || gone, asking: top === said.text ? [...asking, top] : asking }
}

/** 兩列的字有沒有連續兩個字一樣，或其中一格只有一個字、另一列找得到它 */
export function sharesText(a: string, b: string): boolean {
  const cells = (key: string) => key.normalize('NFKC').toLowerCase().split('\t').map(c => c.replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean)
  const parts = (list: string[]) => list.flatMap(c => (c.length < 2 ? [c] : Array.from({ length: c.length - 1 }, (_, i) => c.slice(i, i + 2))))
  const [left, right] = [cells(a), cells(b)]
  return parts(left).some(p => right.some(c => c.includes(p))) || parts(right).some(p => left.some(c => c.includes(p)))
}

const hasLink = (key: string) => key.split('\t').some(cell => cellKind(cell) === 'link' || HAS_LINK.test(cell))

/**
 * 在框裡改了字，記住的那一列怎麼了。last 是改之前的列與第一列，rows、top 是改之後的。
 * header：true 當成欄名、null 重新判斷、沒有就照原本的；moved 是第一列已經不是他說的時候那樣，當成欄名的話要寫出來。
 */
export function followHeader(said: SaidHeader, last: { rows: Rows; top: string }, rows: Rows, top: string): { said: SaidHeader; header?: true | null; moved: boolean } {
  const next: SaidHeader = { ...said, unsure: said.unsure || count(rows, said.text) > 1 }
  const kept = filled(rows) >= filled(last.rows)
  const like = (key: string) => sharesText(key, said.first)
  /** 換成網址、又完全不像原本的欄名，就是一筆資料，不用問 */
  const ask = (...keys: string[]) => { next.asking = [...new Set([...next.asking, ...keys.filter(key => like(key) || !hasLink(key))])] }

  /** 第一列以外，這次才出現的字 */
  const before = new Set(last.rows.map(rowKey))
  const fresh = rows.map(rowKey).filter(key => key && key !== top && !before.has(key))
  /** 記住的那一列、還沒回答的列，在底下被改了字，或在它前面打字再換行：找出現在是哪一列，到第一列時才認得 */
  const trace = () => {
    const gone = [said.text, ...said.asking].filter(key => count(last.rows, key) > 0 && count(rows, key) === 0)
    if (!gone.length) return
    const moved = fresh.length === 1 ? fresh[0]! : ''
    // 還在第一列的時候，兩列要是原本那一列的前半和後半（分成兩列）才算；一次貼上兩列蓋掉的，用問的
    const mine = moved && like(moved) && !hasLink(moved) && (!said.here || (said.text.startsWith(top) && said.text.endsWith(moved)))
    if (gone.includes(said.text) && kept && mine) next.text = moved
    else ask(...fresh)
  }

  /** 改之前就在清單裡：原本的一筆資料頂上來 */
  const known = count(last.rows, top) > 0
  // 改過字之後，原本的字又打回第一列，也是他說的那一列
  if (top === said.text || (top === said.first && !known)) {
    next.text = top
    const lostTwin = count(last.rows, top) > Math.max(1, count(rows, top))
    if (said.here && !lostTwin) return { said: next, moved: false }
    next.unsure ||= lostTwin
    next.here = !next.unsure
    if (next.unsure) ask(top)
    return { said: next, header: next.here || null, moved: true }
  }

  if (said.here) {
    // 那一列還在底下，或在它前面打字再換行、分成兩列：是上面多插了一列，不是改了欄名的字
    const below = count(rows, said.text) > 0 || fresh.some(like)
    if (!known && !below && kept && like(top) && !hasLink(top)) return { said: { ...next, text: top }, header: true, moved: true }
    next.here = false
    trace()
    if (!known) ask(top)
    return { said: next, header: null, moved: true }
  }

  trace()
  if (known || top === last.top) return { said: next, moved: true }
  // 還沒回答的列改了字接著問。改第一筆資料的字不問；多了一列，或整個換成別的字，才可能是欄名打回來了
  const added = filled(rows) > filled(last.rows)
  if (!added && !next.asking.includes(last.top) && sharesText(top, last.top)) return { said: next, moved: true }
  if (!added) next.asking = next.asking.filter(key => key !== last.top)
  ask(top)
  return { said: next, header: null, moved: true }
}
