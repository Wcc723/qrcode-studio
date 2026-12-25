/**
 * 批次產生頁的狀態與推導：三種輸入、範本、碼制、逐列檢查、檔名、預覽、匯出 ZIP。
 *
 * 清單只放在這裡的 ref 裡（記憶體），不寫進網址、Cookie、localStorage、sessionStorage、IndexedDB，
 * 也不進 GA；GA 只在下載成功後送筆數級距、碼制、輸出格式（src/utils/batch-analytics.ts）。
 * src/batch-gates.test.ts 會掃原始碼擋下這些出口。
 */
import { computed, reactive, ref, watch, onBeforeUnmount } from 'vue'
import type { ErrorCorrectionLevel } from '@/types'
import { columnLetter, isBlankRow, parseClipboardTable } from '@/pure/batch/table'
import {
  detectHeaderRow, filledColumnCount, rowKey, guessColumns, guessNameColumn, isSmallEdit, reviewContent,
} from '@/pure/batch/columns'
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
   * 換一份資料就重新判斷：沿用上一份的欄，做出來的碼內容會是錯的，畫面上又看不出來。
   */
  const picked = reactive<{ hasHeader: boolean | null; content: number | null; name: number | null }>({ hasHeader: null, content: null, name: null })
  const detected = computed(() => detectHeaderRow(table.value.rows))
  const hasHeader = computed<boolean>({
    get: () => picked.hasHeader ?? detected.value.index >= 0,
    set: (value) => { picked.hasHeader = value },
  })
  const firstRow = computed(() => table.value.rows.findIndex(cells => !isBlankRow(cells)))
  /** 上面有大標題時，欄名列在大標題底下 */
  const headerIndex = computed(() => (hasHeader.value ? Math.max(firstRow.value, detected.value.index) : -1))
  const headerCells = computed(() => (headerIndex.value >= 0 ? table.value.rows[headerIndex.value]! : null))
  /** 第一列當成欄名是從底下的值推的，不是認得的欄名，使用者也還沒確認 */
  const headerUnsure = computed(() => picked.hasHeader === null && headerIndex.value >= 0 && !detected.value.sure)

  const guess = computed(() => guessColumns(table.value.rows, headerIndex.value))
  const inTable = (column: number | null): column is number => column !== null && column < table.value.columnCount
  /** 內容欄；-1 是分不出來，等使用者選 */
  const contentCol = computed<number>({
    get: () => (inTable(picked.content) ? picked.content : guess.value.content),
    set: (value) => { picked.content = value },
  })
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

  // 貼上的內容變了，使用者選過的還算不算：
  // - 有欄名列：欄名一樣就照舊，不一樣就重新判斷（自己勾「第一列是欄名」、第一列後來換成資料，也算不一樣）
  // - 沒有欄名列：只改了幾個字才照舊
  // 清空的那一下（只剩換行也算）先留著：很多人是先清掉再貼同一種表。
  let lastText = ''
  let lastFirst = ''
  let lastHeader = ''
  watch(pasteText, (next, prev) => {
    if (prev.trim()) lastText = prev
    if (!next.trim() || (picked.hasHeader === null && picked.content === null && picked.name === null)) return
    // 自己取消勾選、第一列後來換成認得的欄名
    if (picked.hasHeader === false && detected.value.index >= 0 && rowKey(table.value.rows[firstRow.value]) !== lastFirst) picked.hasHeader = null
    const header = rowKey(headerCells.value)
    if (header || lastHeader ? header === lastHeader : isSmallEdit(lastText, next)) return
    Object.assign(picked, { hasHeader: null, content: null, name: null })
  }, { flush: 'sync' })
  watch([table, hasHeader], () => {
    if (firstRow.value < 0) return
    lastFirst = rowKey(table.value.rows[firstRow.value])
    lastHeader = rowKey(headerCells.value)
  })

  /** 下拉選單裡的欄名：有欄名列就寫欄名，沒有就寫第一個值當例子（內容欄、檔名欄、標籤上的字共用） */
  const columns = computed<ColumnOption[]>(() => Array.from({ length: table.value.columnCount }, (_, i) => {
    const head = headerCells.value?.[i]?.trim()
    if (head) return { index: i, label: t.columnHead(columnLetter(i), clip(head, 18)) }
    const first = table.value.rows.find((cells, r) => r > headerIndex.value && (cells[i] ?? '').trim())?.[i]?.trim() ?? ''
    return { index: i, label: t.columnSample(columnLetter(i), first ? clip(first, 18) : '') }
  }))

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

  /** 貼了幾列、會做幾張；兩個數字不一樣時列出原因 */
  const rowCount = computed(() => {
    if (mode.value === 'sequence' || !checked.value.length) return null
    const paste = mode.value === 'paste'
    const total = paste ? table.value.totalRows : linesText.value.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').length
    const header = paste && headerCells.value
      ? { line: headerIndex.value + 1, text: clip(headerCells.value.map(c => c.replace(/\s+/g, ' ').trim()).filter(Boolean).join(t.headerSep), 40) }
      : null
    const titles = header ? headerIndex.value - table.value.rows.slice(0, headerIndex.value).filter(isBlankRow).length : 0
    return {
      total, made: ready.value.length, waiting: failed.value.length > 0 && onError.value === 'block', header, titles, headerUnsure: paste && headerUnsure.value,
      blank: total - checked.value.length - titles - (header ? 1 : 0), failed: failed.value.length,
    }
  })
  /** 第一列不是欄名，也要做成碼 */
  function keepFirstRow() { hasHeader.value = false }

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
        const g = barcodeGeometry(encodeBarcode(symbology.value, r.normalized), { moduleWidth: 2, height: 80, fontSize: 16 })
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
    controller = new AbortController()
    busy.value = true
    status.value = ''
    exportError.value = ''
    progress.value = { done: 0, total: items.length }
    try {
      const blob = await exportZip(items, {
        format: fmt, symbology: sym, ec: ec.value, qrSize: qrSize.value, barcodeScale: barcodeScale.value,
        signal: controller.signal,
        onProgress: (done, total) => { progress.value = { done, total } },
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
    askColumn, firstItems, rowCount, keepFirstRow, contentReview,
    previewTiles, busy, progress, status, exportError, download, cancel,
  }
}
