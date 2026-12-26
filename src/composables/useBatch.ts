/**
 * 批次產生頁的狀態與推導：三種輸入、範本、碼制、逐列檢查、檔名、預覽、匯出 ZIP。
 *
 * 清單只放在這裡的 ref 裡（記憶體），不寫進網址、Cookie、localStorage、sessionStorage、IndexedDB，
 * 也不進 GA；GA 只在下載成功後送筆數級距、碼制、輸出格式（src/utils/batch-analytics.ts）。
 * src/batch-gates.test.ts 會掃原始碼擋下這些出口。
 */
import { computed, reactive, ref, shallowRef, watch, onBeforeUnmount } from 'vue'
import type { ErrorCorrectionLevel } from '@/types'
import { columnLetter, isBlankRow, parseClipboardTable } from '@/pure/batch/table'
import {
  columnKinds, detectHeaderRow, filledColumnCount, rowKey, guessColumns, guessNameColumn, reviewContent, type CellKind,
} from '@/pure/batch/columns'
import { denyHeader, followHeader, keepHeader, mergeHeader, sayHeader, type SaidHeader } from '@/pure/batch/saidHeader'
import { buildSequence, formatCount, sequencePreview, type SequenceSpec } from '@/pure/batch/sequence'
import { checkTemplate } from '@/pure/batch/template'
import {
  BATCH_MAX_ROWS, assignFileNames, checkRows, findDuplicates, rowsFromLines, rowsFromSequence, rowsFromTable,
  type BatchSymbology, type FailedRow, type NameSource, type ReadyRow, type SourceRow,
} from '@/pure/batch/rows'
import { makeQrMatrix, qrPathData } from '@/pure/batch/qrMatrix'
import { QUIET_ZONE_MODULES } from '@/pure/qrGeometry'
import { barcodeGeometry, encodeBarcode, type BarcodeGeometry } from '@/pure/encodeBarcode'
import { exportZip } from '@/utils/batch-export'
import { saveBlob } from '@/utils/save-blob'
import { trackBatchDownload } from '@/utils/batch-analytics'
import type { Locale } from '@/i18n/locale'
import { batchCopy, LINE_UNITS, type LineUnit } from '@/pure/batch/copy'

export type InputMode = 'paste' | 'lines' | 'sequence'
export type OutputFormat = 'png' | 'svg'
/** 輸出方式：下載 ZIP，或排在 A4 標籤紙上用瀏覽器列印 */
export type OutputMode = 'zip' | 'label'

export interface ColumnOption { index: number; label: string }

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

/** 預覽只畫前幾格：清單再長，畫面上也只放這麼多個圖 */
export const PREVIEW_COUNT = 24
/** 產生前列出前幾筆「檔名 → 碼的內容」 */
export const FIRST_ITEMS = 3
/** 有問題的列最多列出幾列，其餘只說還有幾列 */
export const ISSUE_LIST_LIMIT = 100
/** ZIP 的物件網址多久之後回收：幾十 MB 的 Blob，Safari 與 iOS 要比較久才讀完（常見的下載函式庫也是等 40 秒） */
export const ZIP_REVOKE_AFTER_MS = 40_000

export type PreviewTile =
  | { key: string; line: number; name: string; content: string; kind: 'qr'; viewBox: string; d: string }
  | { key: string; line: number; name: string; content: string; kind: 'barcode'; g: BarcodeGeometry }

/** 一維條碼的矩形合成一段 path，預覽少一點 DOM 節點 */
export function rectsPath(rects: BarcodeGeometry['bars']): string {
  return rects.map(r => `M${r.x} ${r.y}h${r.w}v${r.h}h-${r.w}z`).join('')
}

/** 貼上框的一次改動：在框裡改字、復原或重做、整份換掉 */
export type BatchChange = 'edit' | 'history' | 'replace'

export function useBatch(locale: Locale = 'zh-TW') {
  const t = batchCopy[locale].state
  const mode = ref<InputMode>('paste')
  const pasteText = ref('')
  const linesText = ref('')
  const seq = reactive<SequenceSpec>({ prefix: '', start: '1', until: 'count', count: '100', end: '', step: '1', pad: '4', suffix: '' })

  const linesName = ref<'value' | 'serial'>('value')
  const seqName = ref<'value' | 'serial'>('value')

  const template = ref('')
  const symbology = ref<BatchSymbology>('qr')
  const ec = ref<ErrorCorrectionLevel>('M')
  const onError = ref<'block' | 'skip'>('block')
  const output = ref<OutputMode>('zip')
  const format = ref<OutputFormat>('png')
  const qrSize = ref(1000)
  const barcodeScale = ref(4)

  /* ---------- 從 Excel 貼上 ---------- */

  // 多解析一點：欄名列與空白列不算筆數，超過上限時還是要說得出「超過」
  const table = computed(() => parseClipboardTable(pasteText.value, BATCH_MAX_ROWS + 500))

  /**
   * 使用者自己改過的選擇；null 是沒改過，照貼上的內容判斷。
   * 換一份同一種的清單（下一班、下一批）照他選的，畫面寫「照你上次選的第幾欄」；不是同一種就重新判斷，見下面的 carryOver。
   */
  const picked = reactive<{ hasHeader: boolean | null; content: number | null; name: number | null }>({ hasHeader: null, content: null, name: null })
  /** 使用者說第一列是欄名，之後在框裡改字，第一列已經不是他說的那一列：只要當成欄名，就一定寫出來，不能默默少做 */
  const rowChanged = ref(false)
  /** 使用者說過是欄名的那一列。離開第一列又回來，照舊當欄名；換一份清單貼上就忘掉 */
  const said = shallowRef<SaidHeader | null>(null)
  const detected = computed(() => detectHeaderRow(table.value.rows))
  const hasHeader = computed<boolean>({
    get: () => picked.hasHeader ?? detected.value.index >= 0,
    set: (value) => {
      picked.hasHeader = value
      rowChanged.value = false
      said.value = value ? sayHeader(table.value.rows, topKey.value, said.value) : denyHeader(said.value, topKey.value)
    },
  })
  const firstRow = computed(() => table.value.rows.findIndex(cells => !isBlankRow(cells)))
  /** 欄名會在的那一列的字，不管現在有沒有當成欄名 */
  const topKey = computed(() => rowKey(table.value.rows[Math.max(firstRow.value, detected.value.index)]))
  /** 上面有大標題時，欄名列在大標題底下 */
  const headerIndex = computed(() => (hasHeader.value ? Math.max(firstRow.value, detected.value.index) : -1))
  const headerCells = computed(() => (headerIndex.value >= 0 ? table.value.rows[headerIndex.value]! : null))
  /** 第一列是不是欄名沒有把握，使用者也還沒確認。當成欄名的寫出來讓人改，照樣做成碼的（「講師 Speaker」）問一句 */
  const headerUnsure = computed(() =>
    (picked.hasHeader === null && (!detected.value.sure || !!said.value?.asking.includes(topKey.value))) || (rowChanged.value && hasHeader.value))

  const guess = computed(() => guessColumns(table.value.rows, headerIndex.value))
  const inTable = (column: number | null): column is number => column !== null && column < table.value.columnCount
  /** 內容欄；-1 是分不出來，等使用者選 */
  const contentCol = computed<number>({
    get: () => (inTable(picked.content) ? picked.content : guess.value.content),
    set: (value) => { picked.content = value; reused.value = false },
  })
  /** 內容欄是照上一份清單選的，畫面要寫出來 */
  const reused = ref(false)
  /** 檔名欄；-1 是流水號。使用者改了內容欄、沒動過檔名欄時，跟著重新判斷 */
  const nameCol = computed<number>({
    get: () => {
      if (inTable(picked.name)) return picked.name
      return contentCol.value === guess.value.content
        ? guess.value.name
        : guessNameColumn(table.value.rows, headerIndex.value, contentCol.value)
    },
    set: (value) => { picked.name = value },
  })

  // 貼上的內容變了，使用者選過的還算不算，看這次是哪一種改動（noteInput）：
  // - 在框裡改字：都不動，改到一半的網址暫時不像網址也一樣。欄數變了（刪掉一欄，右邊的往左移）就跟整份換掉一樣檢查
  // - 復原、重做：回到哪一份文字，就用那時候選的
  // - 整份換掉：欄名一樣、網址欄也沒變就照舊；不然「第一列是欄名」重新判斷，選過的欄看 carryOver
  let lastFirst = ''
  let lastHeader = ''
  let lastRows: string[][] = []
  let lastTop = ''
  interface Shape { heads: string[]; kinds: CellKind[] }
  let lastShape: Shape | null = null
  const shape = (): Shape => ({
    heads: (headerCells.value ?? []).map(c => c.trim()),
    kinds: columnKinds(table.value.rows, headerIndex.value),
  })
  /**
   * 下一次改動是哪一種，由輸入框在 beforeinput 時告訴這裡：edit 在框裡改字（打字、刪除、貼在中間）、history 復原或重做、replace 整份換掉。
   * 沒有收到就當成整份換掉。不要拿前後的文字去猜：只有一列的名單整份換掉，看起來跟改了一列一模一樣。
   */
  let change: BatchChange | null = null
  function noteInput(next: BatchChange | null) { change = next }
  /** 每一份文字當時選了哪一欄：復原回到那一份，選的欄也一起還原。只留最近 40 份 */
  interface Choice { hasHeader: boolean | null; content: number | null; name: number | null; reused: boolean; rowChanged: boolean; said: SaidHeader | null }
  const seen = new Map<string, Choice>()
  function remember(text: string) {
    const before = seen.get(text)
    // 同一份文字只要有一次要寫出來、要問，復原回來時就寫出來、就問
    const now: Choice = {
      ...picked, reused: reused.value, rowChanged: rowChanged.value || !!before?.rowChanged, said: before ? mergeHeader(before.said, said.value) : said.value,
    }
    seen.delete(text)
    // 同一份文字出現過兩次、選的不一樣：分不出復原到哪一次，就不還原，重新判斷；當成欄名的話要寫出來，照樣做成碼的話要問
    const unclear = !!before && before.hasHeader !== now.hasHeader
    if (unclear) {
      now.hasHeader = null
      now.said &&= { ...now.said, here: false, unsure: true, asking: [...new Set([...now.said.asking, lastTop])] }
    }
    if (before && (unclear || before.content !== now.content || before.name !== now.name)) {
      Object.assign(now, { content: null, name: null, reused: false, rowChanged: true })
    }
    seen.set(text, now)
    if (seen.size > 40) seen.delete(seen.keys().next().value!)
  }
  /** 網址欄多了、少了或換了位置：欄名一樣的看那一欄，沒有就看同一個位置。整欄還沒填的不算少了 */
  function linksChanged(now: Shape, last: Shape): boolean {
    const kindIn = (other: Shape, head: string | undefined, i: number) => {
      const same = head ? other.heads.indexOf(head) : -1
      return other.kinds[same >= 0 ? same : i]
    }
    return now.kinds.some((kind, i) => kind === 'link' && kindIn(last, now.heads[i], i) !== 'link')
      || last.kinds.some((kind, i) => kind === 'link' && !['link', 'blank', 'placeholder'].includes(kindIn(now, last.heads[i], i) ?? 'none'))
  }
  /**
   * 上一份選的欄在這一份是第幾欄：兩份都有欄名就找欄名一樣的；不然看欄數一樣、同一個位置放的還是同一種東西；都不是就回 null。
   * 網址欄多了、少了或換了位置（上一份是名單，這一份多了報名網址），就不是同一種清單。
   */
  function carryOver(column: number | null): number | null {
    if (column === null || !lastShape) return null
    const now = shape()
    if (linksChanged(now, lastShape)) return null
    // 兩份都有欄名：只照欄名找。找不到、或那一欄沒寫欄名，就是另一種表（學號、姓名、座位 → 財產編號、名稱、儲位），位置一樣也不能沿用
    if (column >= 0 && lastShape.heads.length && now.heads.length) {
      const head = lastShape.heads[column]
      return head && now.heads.filter(h => h === head).length === 1 ? now.heads.indexOf(head) : null
    }
    if (now.kinds.length !== lastShape.kinds.length) return null
    return column < 0 || now.kinds[column] === lastShape.kinds[column] ? column : null
  }
  function settle(next: string, prev: string) {
    const kind = change ?? 'replace'
    change = null
    remember(prev)
    if (!next.trim()) return
    const then = kind === 'history' ? seen.get(next) : undefined
    if (then) {
      Object.assign(picked, { hasHeader: then.hasHeader, content: then.content, name: then.name })
      reused.value = then.reused
      rowChanged.value = then.rowChanged
      // 復原到還沒說之前的那一份，第一列就是後來說的那一列：照當時的做，問一句
      said.value = then.said
        ?? (said.value?.text === topKey.value ? { ...said.value, here: false, unsure: true, asking: [topKey.value] } : null)
      return
    }
    // 自己取消勾選、第一列後來換成認得的欄名，或換成另一個要問的
    if (picked.hasHeader === false && (detected.value.index >= 0 || !detected.value.sure) && rowKey(table.value.rows[firstRow.value]) !== lastFirst) picked.hasHeader = null
    if (kind === 'replace') {
      const before = said.value
      if (before?.text === topKey.value && (before.here || !before.unsure)) {
        picked.hasHeader = true
        said.value = { ...sayHeader(table.value.rows, before.text, before), first: before.first }
        // 網址欄多了、少了或換了位置，就不是同一種清單
        if (lastShape && linksChanged(shape(), lastShape)) { picked.hasHeader = null; said.value = null }
      } else {
        if (picked.hasHeader) picked.hasHeader = null
        said.value = before && keepHeader(before, table.value.rows, topKey.value)
      }
      if (picked.hasHeader === null) rowChanged.value = false
    } else if (said.value) {
      const to = followHeader(said.value, { rows: lastRows, top: lastTop }, table.value.rows, topKey.value)
      said.value = to.said
      if (to.moved) rowChanged.value = true
      if (to.header !== undefined) picked.hasHeader = to.header
    }
    if (picked.hasHeader === null && picked.content === null && picked.name === null) return
    if (kind === 'edit' && lastShape && shape().kinds.length === lastShape.kinds.length) return
    const header = rowKey(headerCells.value)
    if (!header || header !== lastHeader || !lastShape || linksChanged(shape(), lastShape)) {
      if (!said.value?.here) picked.hasHeader = null
      picked.content = carryOver(picked.content)
      picked.name = picked.content === null ? null : carryOver(picked.name)
    }
    // 在框裡改字不算換了一份，不新加「照你上次選的」
    reused.value = picked.content !== null && (kind !== 'edit' || reused.value)
  }
  /** 記下現在這一份，下一次改動跟它比 */
  function snapshot() {
    lastRows = table.value.rows
    lastTop = topKey.value
    if (firstRow.value < 0) return
    lastFirst = rowKey(table.value.rows[firstRow.value])
    lastHeader = rowKey(headerCells.value)
    lastShape = shape()
  }
  watch(pasteText, (next, prev) => {
    settle(next, prev)
    snapshot()
  }, { flush: 'sync' })
  watch(hasHeader, snapshot)

  /** 下拉選單裡的欄名：有欄名列就寫欄名，沒有就寫第一個值當例子（內容欄、檔名欄、標籤上的字共用） */
  const columns = computed<ColumnOption[]>(() => Array.from({ length: table.value.columnCount }, (_, i) => {
    const head = headerCells.value?.[i]?.trim()
    if (head) return { index: i, label: t.columnHead(columnLetter(i), clip(head, 18)) }
    const first = table.value.rows.find((cells, r) => r > headerIndex.value && (cells[i] ?? '').trim())?.[i]?.trim() ?? ''
    return { index: i, label: t.columnSample(columnLetter(i), first ? clip(first, 18) : '') }
  }))

  /** 選過的那一欄被刪掉時，用的是自動判斷的欄，不能寫「照你上次選的」 */
  const reusing = computed(() => reused.value && inTable(picked.content))
  /** 用哪一欄做成碼、前 3 個值：寫在張數和下載、列印按鈕旁邊，選錯欄時看得到 */
  const usedColumn = computed<string | null>(() => {
    if (mode.value !== 'paste' || contentCol.value < 0 || !ready.value.length) return null
    const values = ready.value.map(r => r.value)
    return t.usedColumn(contentCol.value + 1, columnLetter(contentCol.value), clip(headerCells.value?.[contentCol.value]?.trim() ?? '', 18),
      values.slice(0, FIRST_ITEMS).map(v => clip(v, 40)), values.length > FIRST_ITEMS, reusing.value)
  })

  /** 「第幾列」的說法跟著輸入方式：貼上是列、每行一筆是行、連號是第幾筆（英文分單複數） */
  const lineUnit = computed<LineUnit>(() => LINE_UNITS[locale][mode.value])

  /* ---------- 三種輸入 → 一列一列的值 ---------- */

  const sequence = computed(() => buildSequence(seq, BATCH_MAX_ROWS, locale))
  const sequenceShown = computed(() => (sequence.value.ok ? sequencePreview(sequence.value.values) : null))

  const sourceRows = computed<SourceRow[]>(() => {
    if (mode.value === 'paste') {
      if (contentCol.value < 0) return []
      return rowsFromTable(table.value, { headerIndex: headerIndex.value, content: contentCol.value, name: nameCol.value })
    }
    if (mode.value === 'lines') return rowsFromLines(linesText.value)
    return sequence.value.ok ? rowsFromSequence(sequence.value.values) : []
  })
  /** 貼上的列數超過解析上限時，實際比 sourceRows 還多 */
  const tooMany = computed(() =>
    sourceRows.value.length > BATCH_MAX_ROWS || (mode.value === 'paste' && table.value.truncated))
  /** 貼了表格，但分不出哪一欄要做成碼：說明哪幾欄有可能，請使用者選 */
  const askColumn = computed<string | null>(() => {
    if (mode.value !== 'paste' || !table.value.columnCount || contentCol.value >= 0) return null
    return t.askColumn(guess.value.candidates.map(i => columns.value[i]!.label))
  })
  /** 每一行裡有 Tab：看起來是從 Excel 貼了好幾欄進「每行一筆」 */
  const linesLookTabular = computed(() => mode.value === 'lines' && linesText.value.includes('\t'))

  /* ---------- 範本與逐列檢查 ---------- */

  const templateCheck = computed(() => checkTemplate(template.value, locale))
  const checked = computed(() => {
    if (tooMany.value || !templateCheck.value.ok) return []
    return checkRows(sourceRows.value, { symbology: symbology.value, ec: ec.value, template: template.value, locale })
  })
  const ready = computed(() => checked.value.filter((r): r is ReadyRow => r.ok))
  const failed = computed(() => checked.value.filter((r): r is FailedRow => !r.ok))
  const duplicates = computed(() => findDuplicates(checked.value))
  const appendedCount = computed(() => ready.value.filter(r => r.appendedCheckDigit).length)
  /** EAN-13 的 20 到 29 開頭是店內碼 */
  const hasStoreCodes = computed(() =>
    symbology.value === 'ean13' && ready.value.some(r => /^2\d/.test(r.normalized)))
  const nameSource = computed<NameSource>(() => {
    if (mode.value === 'paste') return nameCol.value < 0 ? 'serial' : nameCol.value === contentCol.value ? 'value' : 'column'
    return mode.value === 'lines' ? linesName.value : seqName.value
  })
  const fileNames = computed(() =>
    assignFileNames(ready.value, sourceRows.value.length, nameSource.value, symbology.value, format.value))

  /* ---------- 產生前先看一眼：前 3 筆、列數對不對、內容像不像要做成碼的東西 ---------- */

  const firstItems = computed(() => ready.value.slice(0, FIRST_ITEMS).map((r, i) => ({
    key: r.index, line: r.line, name: fileNames.value[i]!, content: r.normalized,
  })))

  /** 「第 1 列「學號 Student ID、姓名 Name」」裡的列數和字 */
  const rowName = (row: number) => ({ line: row + 1, text: clip(table.value.rows[row]!.map(c => c.replace(/\s+/g, ' ').trim()).filter(Boolean).join(t.headerSep), 40) })
  /** 貼了幾列、會做幾張；兩個數字不一樣時列出原因 */
  const rowCount = computed(() => {
    if (mode.value === 'sequence' || !checked.value.length) return null
    const paste = mode.value === 'paste'
    const total = paste ? table.value.totalRows : linesText.value.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').length
    const header = paste && headerCells.value ? rowName(headerIndex.value) : null
    const titles = header ? headerIndex.value - table.value.rows.slice(0, headerIndex.value).filter(isBlankRow).length : 0
    return {
      total, made: ready.value.length, waiting: failed.value.length > 0 && onError.value === 'block', header, titles, headerUnsure: paste && headerUnsure.value,
      blank: total - checked.value.length - titles - (header ? 1 : 0), failed: failed.value.length,
    }
  })
  /** 第一列照樣做成碼，但可能是欄名，要問。跟張數分開看：2,000 筆加一列欄名會超量，那時更要問；還在請人選欄時先不問 */
  const maybeHeader = computed(() =>
    (mode.value === 'paste' && headerUnsure.value && headerIndex.value < 0 && contentCol.value >= 0 ? rowName(firstRow.value) : null))
  /** 第一列不是欄名，也要做成碼 */
  function keepFirstRow() { hasHeader.value = false }
  /** 第一列是欄名，不要做成碼 */
  function skipFirstRow() { hasHeader.value = true }

  /** 內容多半是名稱（選錯欄），或大多是網址、編號但有幾筆不是。只有一欄可以選的純文字清單不提醒 */
  const contentReview = computed(() => {
    if (mode.value === 'sequence' || !ready.value.length) return null
    const review = reviewContent(ready.value.map(r => r.value), mode.value === 'paste' ? headerCells.value?.[contentCol.value] ?? null : null)
    if (review.level === 'ok') return null
    if (review.level === 'words' && (mode.value !== 'paste' || filledColumnCount(table.value.rows, headerIndex.value) < 2)) return null
    return { level: review.level, main: review.main, lines: review.rows.map(i => ready.value[i]!.line), sample: clip(ready.value[review.rows[0]!]!.value, 20) }
  })

  /** 不能下載的原因（照優先順序第一個）；null 表示可以下載 */
  const blocker = computed<string | null>(() => {
    if (mode.value === 'sequence' && !sequence.value.ok) return sequence.value.error
    if (tooMany.value) {
      const n = mode.value === 'paste' && table.value.truncated ? t.tooManyTruncated(BATCH_MAX_ROWS) : formatCount(sourceRows.value.length)
      return t.tooMany(BATCH_MAX_ROWS, n)
    }
    if (askColumn.value) return askColumn.value
    if (!sourceRows.value.length) return mode.value === 'sequence' ? t.emptySequence : t.emptyList
    if (!templateCheck.value.ok) return templateCheck.value.error
    if (failed.value.length && onError.value === 'block') return t.fixFirst(failed.value.length, lineUnit.value)
    if (!ready.value.length) return t.nothingReady
    return null
  })

  /* ---------- 預覽：只畫前幾格 ---------- */

  const previewTiles = computed<PreviewTile[]>(() => {
    const tiles: PreviewTile[] = []
    const rows = ready.value.slice(0, PREVIEW_COUNT)
    rows.forEach((r, i) => {
      const base = { key: `${r.index}`, line: r.line, name: fileNames.value[i]!, content: r.normalized }
      if (symbology.value === 'qr') {
        const m = makeQrMatrix(r.normalized, ec.value)
        if (!m) return
        const full = m.size + QUIET_ZONE_MODULES * 2
        tiles.push({ ...base, kind: 'qr', viewBox: `0 0 ${full} ${full}`, d: qrPathData(m) })
        return
      }
      try {
        const g = barcodeGeometry(encodeBarcode(symbology.value, r.normalized))
        tiles.push({ ...base, kind: 'barcode', g })
      } catch { /* 檢查過的列不會走到這裡；真的發生就不畫，也不要畫出壞圖 */ }
    })
    return tiles
  })

  /* ---------- 匯出 ---------- */

  const busy = ref(false)
  const progress = ref({ done: 0, total: 0 })
  const status = ref('')
  const exportError = ref('')
  let controller: AbortController | null = null

  // 設定一改，上一次下載的結果訊息就不再適用
  watch([sourceRows, symbology, format, template], () => { if (!busy.value) { status.value = ''; exportError.value = '' } })

  async function download() {
    if (busy.value || blocker.value) return
    const rows = ready.value
    const names = fileNames.value
    const items = rows.map((r, i) => ({ normalized: r.normalized, name: names[i]! }))
    const fmt = format.value
    const sym = symbology.value
    // 完成訊息照按下去那一刻的清單寫：產生途中改了貼上的內容，ZIP 不受影響，訊息也不該跟著變
    const skipped = failed.value.length
    const unit = lineUnit.value
    const mine = controller = new AbortController()
    busy.value = true
    status.value = ''
    exportError.value = ''
    progress.value = { done: 0, total: items.length }
    try {
      const blob = await exportZip(items, {
        format: fmt, symbology: sym, ec: ec.value, qrSize: qrSize.value, barcodeScale: barcodeScale.value,
        signal: mine.signal,
        // 取消之後還在背景編碼的圖晚一點才回報，不能蓋掉下一次的進度
        onProgress: (done, total) => { if (controller === mine) progress.value = { done, total } },
        locale,
      })
      saveBlob(blob, `${sym === 'qr' ? 'qrcode' : sym}-batch-${items.length}.zip`, ZIP_REVOKE_AFTER_MS)
      status.value = t.downloaded(items.length, fmt, skipped, unit)
      trackBatchDownload(items.length, sym, fmt)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') status.value = t.cancelled
      else exportError.value = e instanceof Error && e.message ? e.message : t.failed
    } finally {
      busy.value = false
      controller = null
    }
  }

  function cancel() {
    controller?.abort()
  }
  onBeforeUnmount(cancel)

  return {
    mode, lineUnit, pasteText, linesText, seq, hasHeader, contentCol, nameCol, linesName, seqName,
    template, symbology, ec, onError, output, format, qrSize, barcodeScale,
    table, headerIndex, headerCells, columns, sequence, sequenceShown, sourceRows, tooMany, linesLookTabular,
    templateCheck, checked, ready, failed, duplicates, appendedCount, hasStoreCodes, fileNames, blocker,
    noteInput, askColumn, usedColumn, reused: reusing, firstItems, rowCount, maybeHeader, keepFirstRow, skipFirstRow, contentReview,
    previewTiles, busy, progress, status, exportError, download, cancel,
  }
}
