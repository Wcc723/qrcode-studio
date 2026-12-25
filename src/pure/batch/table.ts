/**
 * 從 Excel、Google 試算表或 LibreOffice 複製一塊儲存格，貼進文字框之後變成的純文字，解析回列與欄。
 * 純函式，不碰 DOM；清單只在瀏覽器記憶體裡。
 *
 * 剪貼簿的規則（Excel 的 text/plain；Google 試算表與 LibreOffice 相同）：
 * - 欄用 Tab 分開，列用換行分開。Windows 是 CRLF，Mac 與網頁是 LF，也照收單獨的 CR
 * - 儲存格內有換行（Alt+Enter）或 Tab 時，整格用雙引號包起來，格內的雙引號寫成兩個（`""`）
 * - 選取範圍的最後一列後面還有一個換行：複製三格得到 `a\r\nb\r\nc\r\n`，這是三列不是四列，
 *   所以結尾的換行只去掉一個；再多的就是使用者真的留下的空白列
 * - 開頭是雙引號、卻找不到「雙引號接著 Tab 或換行或結尾」的格子，照字面收（例如 `"5" 吋`）
 *
 * 空白列保留、位置不動：錯誤訊息的「第幾列」是列的索引加 1，跟試算表左邊的列號一致
 * （引號內換行的儲存格在文字框裡佔好幾行，但在試算表裡還是同一列）。
 */

export interface ParsedTable {
  /** 每一列的儲存格；空白列是 `['']` */
  rows: string[][]
  /** 實際的列數（含空白列、含超過上限沒解析的部分） */
  totalRows: number
  /** 有沒有因為 `maxRows` 被截掉 */
  truncated: boolean
  /** 最寬那一列的欄數 */
  columnCount: number
}

/**
 * 從 `start`（一個雙引號）開始讀一個加引號的儲存格。成功時回傳內容與結束位置（指向結尾引號之後，
 * 那裡一定是 Tab、換行或文字結尾）；不成立時回傳 null，呼叫端改成照字面讀。
 */
function readQuoted(text: string, start: number): { value: string; end: number } | null {
  let value = ''
  let i = start + 1
  while (i < text.length) {
    const char = text[i]
    if (char === '"') {
      if (text[i + 1] === '"') {
        value += '"'
        i += 2
        continue
      }
      const next = text[i + 1]
      if (next === undefined || next === '\t' || next === '\n') return { value, end: i + 1 }
      return null
    }
    value += char
    i += 1
  }
  return null
}

function nextDelimiter(text: string, from: number): number {
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === '\t' || text[i] === '\n') return i
  }
  return text.length
}

/** 解析貼上的表格。`maxRows` 以後的列只計數不解析（`truncated` 為 true）。 */
export function parseClipboardTable(input: string, maxRows = Number.POSITIVE_INFINITY): ParsedTable {
  const withoutBom = input.startsWith('﻿') ? input.slice(1) : input
  const normalized = withoutBom.replace(/\r\n?/g, '\n')
  if (normalized === '') return { rows: [], totalRows: 0, truncated: false, columnCount: 0 }
  // 複製範圍結尾的那一個換行不是一列
  const text = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized

  const rows: string[][] = []
  let totalRows = 0
  let row: string[] = []
  let i = 0
  const pushRow = () => {
    totalRows += 1
    if (rows.length < maxRows) rows.push(row)
    row = []
  }

  // 逐格讀：每一格在 Tab（下一格）、換行（下一列）或結尾停下
  for (;;) {
    let value: string
    const quoted = text[i] === '"' ? readQuoted(text, i) : null
    if (quoted) {
      value = quoted.value
      i = quoted.end
    } else {
      const stop = nextDelimiter(text, i)
      value = text.slice(i, stop)
      i = stop
    }
    row.push(value)
    if (i >= text.length) {
      pushRow()
      break
    }
    if (text[i] === '\t') {
      i += 1
      continue
    }
    // 換行：這一列結束
    i += 1
    pushRow()
  }

  const columnCount = rows.reduce((max, cells) => Math.max(max, cells.length), 0)
  return { rows, totalRows, truncated: totalRows > rows.length, columnCount }
}

/** 整列都是空白（含只有空白字元的格子） */
export function isBlankRow(cells: readonly string[]): boolean {
  return cells.every(cell => cell.trim() === '')
}

/** Excel 的欄名：0 → A、25 → Z、26 → AA */
export function columnLetter(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}
