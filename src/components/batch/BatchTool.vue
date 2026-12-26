<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { ErrorCorrectionLevel } from '@/types'
import { useBatch, PREVIEW_COUNT, ISSUE_LIST_LIMIT, type OutputMode } from '@/composables/useBatch'
import { useBatchLabels } from '@/composables/useBatchLabels'
import { pngPresetsFor, symbologiesFor, symbologyMapFor } from '@/config/symbologies'
import { applyTemplate, templateToken } from '@/pure/batch/template'
import { BATCH_MAX_ROWS, type BatchSymbology } from '@/pure/batch/rows'
import { batchCopy } from '@/pure/batch/copy'
import { useLocale } from '@/i18n/locale'
import HelpTip from '../HelpTip.vue'
import PrivacyNote from '../PrivacyNote.vue'
import PillGroup from './PillGroup.vue'
import BatchPreviewGrid from './BatchPreviewGrid.vue'
import LabelPrint from './LabelPrint.vue'

const uid = useId()
const id = (name: string) => `${uid}-${name}`
const locale = useLocale().value
const t = batchCopy[locale]
const symbologies = symbologiesFor(locale)
const symbologyById = symbologyMapFor(locale)
const pngPresets = pngPresetsFor(locale)
const TEMPLATE_TOKEN = templateToken(locale)

const {
  mode, lineUnit, pasteText, linesText, seq, hasHeader, contentCol, nameCol, linesName, seqName,
  template, symbology, ec, onError, output, format, qrSize, barcodeScale,
  table, headerCells, columns, sequence, sequenceShown, sourceRows, linesLookTabular,
  templateCheck, checked, ready, failed, duplicates, appendedCount, hasStoreCodes, fileNames, blocker: blockReason,
  noteInput, askColumn, usedColumn, reused, firstItems, rowCount, skippedHeader, maybeHeader, keepFirstRow, skipFirstRow, contentReview,
  previewTiles, busy, progress, status, exportError, download, cancel,
} = useBatch(locale)

/**
 * 輸出方式換了就通知頁面：批次頁的說明文章把「印成標籤紙」的型號與對位說明收在 <details> 裡，
 * 選了「印成 A4 標籤紙」就把它打開（輸出方式是 v-model 的狀態，不讀瀏覽器狀態，hydrate 規則不受影響）。
 */
/** 這次改動是在框裡改字、復原，還是整份換掉（框是空的，或選取範圍蓋住全部的字） */
let composing = false
function onBeforeInput(e: Event) {
  const { inputType } = e as InputEvent
  // 輸入法組字時會連續送好幾次，第一次的選取範圍才是使用者選的
  if (inputType === 'insertCompositionText' && composing) return
  composing = inputType === 'insertCompositionText'
  const { value, selectionStart, selectionEnd } = e.target as HTMLTextAreaElement
  const outside = value.slice(0, selectionStart) + value.slice(selectionEnd)
  if (inputType?.startsWith('history')) noteInput('history')
  else noteInput(inputType && (outside.trim() || inputType.startsWith('delete')) ? 'edit' : 'replace')
}

const emit = defineEmits<{ 'output-change': [mode: OutputMode] }>()
watch(output, (mode) => emit('output-change', mode))

/** 「第 1 列「商品」當成欄名，沒有做成碼」：勾選框下面和檢查結果都寫，字只從這裡來 */
const skippedText = computed(() => (skippedHeader.value ? t.check.headerUnsure(skippedHeader.value.line, skippedHeader.value.text) : ''))
/** 貼上的只有欄名那一列：這時寫「請先貼上清單」會看不懂，明明已經貼了 */
const onlyHeader = computed(() => mode.value === 'paste' && !!headerCells.value && blockReason.value === t.state.emptyList)
const blocker = computed(() => (onlyHeader.value ? t.state.onlyHeader : blockReason.value))

/**
 * 勾了之後多出來的那句可能在畫面外（勾選框剛好在最底下）：捲到看得到。下面不到 80px（scroll-mb-20）也往上捲一點，
 * 之後第一列換成比較長的字、多折幾行，才不會又掉到畫面外。空間夠就不動
 */
const headerNote = ref<HTMLElement | null>(null)
async function onHeaderToggle() {
  await nextTick()
  headerNote.value?.scrollIntoView({ block: 'nearest' })
}

/** 按了「這一列也要做」，整句連按鈕都會不見：把焦點放回勾選框，鍵盤才接得下去。等畫面換成沒勾再移，螢幕閱讀器才不會念成已勾選 */
const headerBox = ref<HTMLInputElement | null>(null)
async function keepSkippedRow() {
  keepFirstRow()
  await nextTick()
  headerBox.value?.focus({ preventScroll: true })
}

// 標籤紙的設定跟著工具卡：切回「下載 ZIP」再切回來，型號、起始格、位移都還在
const labels = useBatchLabels({ ready, mode, table, headerCells, columns, contentCol, symbology, ec, blocker, lineUnit }, { locale })

const modeOptions = [
  { value: 'paste', label: t.modeOptions.paste },
  { value: 'lines', label: t.modeOptions.lines },
  { value: 'sequence', label: t.modeOptions.sequence },
] as const

const symbologyOptions: { value: BatchSymbology; label: string }[] = [
  { value: 'qr', label: 'QR Code' },
  ...symbologies.map(s => ({ value: s.id, label: s.label })),
]

const outputOptions: { value: OutputMode; label: string }[] = [
  { value: 'zip', label: t.outputZip },
  { value: 'label', label: t.outputLabel },
]

const formatOptions = [
  { value: 'png', label: 'PNG' },
  { value: 'svg', label: 'SVG' },
] as const

const ecLevels: ErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H']
const ecLabel = t.ecLabel
// 不給 2000：2,000 張 2000 像素的 PNG 在 WebKit 要將近一分鐘、ZIP 超過 150 MB，手機容易記憶體不足
const qrSizes = [300, 600, 1000, 1500]

const clip = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s)
/** 太長時省略中間：網址常常只有最後幾個字不一樣，要看得到結尾 */
const clipMiddle = (s: string) => (s.length > 160 ? `${s.slice(0, 90)}…${s.slice(-60)}` : s)

const countText = computed(() => {
  const c = rowCount.value
  if (!c) return ''
  const why = [
    c.titles ? t.check.countTitle(c.titles) : '',
    c.header ? t.check.countHeader(c.header.line, c.header.text) : '',
    c.blank ? t.check.countBlank(c.blank, lineUnit.value) : '',
    c.failed ? t.check.countFailed(c.failed, lineUnit.value) : '',
  ].filter(Boolean)
  const head = t.check.count(c.total, c.made, lineUnit.value, c.waiting)
  return `${head}${why.length ? `${t.check.issueSep}${why.join(t.check.countSep)}` : ''}${t.check.countEnd}`
})


const isBarcode = computed(() => symbology.value !== 'qr')
/** 有檢查碼的三種，以及不含檢查碼時要幾位 */
const GTIN_DATA_LEN: Partial<Record<BatchSymbology, number>> = { ean13: 12, ean8: 7, itf14: 13 }
const gtinDataLen = computed(() => GTIN_DATA_LEN[symbology.value] ?? 0)
const isGtin = computed(() => gtinDataLen.value > 0)
const symLabel = computed(() => symbologyOptions.find(o => o.value === symbology.value)!.label)
const rule = computed(() => (symbology.value === 'qr'
  ? t.qrRule
  : symbologyById[symbology.value as Exclude<BatchSymbology, 'qr'>].rule))

const templateExample = computed(() => {
  if (!templateCheck.value.ok || templateCheck.value.empty) return null
  const first = sourceRows.value.find(r => r.value)
  return applyTemplate(template.value, first?.value ?? 'TP-0001', locale)
})

function insertToken() {
  template.value = `${template.value}${TEMPLATE_TOKEN}`
}

const shownIssues = computed(() => failed.value.slice(0, ISSUE_LIST_LIMIT))

const downloadLabel = computed(() => t.download.button(ready.value.length, format.value))
const percent = computed(() => (progress.value.total ? Math.round((progress.value.done / progress.value.total) * 100) : 0))

const downloadBtn = ref<HTMLButtonElement | null>(null)
const cancelBtn = ref<HTMLButtonElement | null>(null)
/**
 * 按下去之後下載鈕在產生途中不能按，焦點會掉到頁面最上面，鍵盤使用者得從頭找回來：
 * 產生途中把焦點放在「取消」，結束（完成、取消或失敗）後焦點沒有被移到別處的話，再放回下載鈕。
 */
async function startDownload() {
  const run = download()
  await nextTick()
  if (busy.value) cancelBtn.value?.focus()
  await run
  await nextTick()
  const active = document.activeElement
  if (!active || active === document.body) downloadBtn.value?.focus()
}
</script>


<template>
  <div class="card p-4 pt-5 md:p-7" data-test="batch-tool">
    <PrivacyNote mode="batch" class="mb-5" />

    <div class="grid gap-6 md:grid-cols-2 md:gap-8">
      <!-- ① 輸入清單 -->
      <section class="min-w-0" :aria-labelledby="id('input-title')">
        <p :id="id('input-title')" class="zone-label"><span class="icon-badge-sm bg-pop-sun"><span class="i-lucide-clipboard-list" aria-hidden="true" /></span>{{ t.input.title }}</p>
        <HelpTip :name="t.input.modeName" :id="id('mode-help')">
          <template #head><span class="text-sm text-muted" aria-hidden="true">{{ t.input.mode }}</span></template>
          <ul>
            <li v-for="m in t.input.modeHelp" :key="m.strong"><strong>{{ m.strong }}</strong>{{ m.text }}</li>
          </ul>
        </HelpTip>
        <PillGroup v-model="mode" :options="modeOptions" name="batch-mode" :legend="t.input.mode" :describedby="id('mode-help')" test-id="batch-mode" />

        <!-- 從 Excel 貼上 -->
        <div v-if="mode === 'paste'" class="mt-4">
          <label :for="id('paste')" class="text-sm font-700 text-ink">{{ t.input.pasteLabel }}</label>
          <textarea
            :id="id('paste')" v-model="pasteText" data-test="batch-paste" rows="8" wrap="off" spellcheck="false"
            autocomplete="off" autocapitalize="off" :aria-describedby="id('paste-hint')"
            class="input-base mt-1 font-mono text-sm leading-relaxed"
            :placeholder="t.input.pastePlaceholder" @beforeinput="onBeforeInput" @compositionend="composing = false" />
          <p :id="id('paste-hint')" class="text-xs text-muted font-600 mt-1">{{ t.input.pasteHint }}</p>

          <label v-if="table.columnCount" class="flex items-center gap-2 mt-3 text-sm font-600 text-ink cursor-pointer">
            <input ref="headerBox" v-model="hasHeader" data-test="batch-has-header" type="checkbox" class="accent-brand w-4 h-4" @change="onHeaderToggle" />{{ t.input.hasHeader }}
          </label>
          <!-- 第一列當成欄名、沒有做成碼：勾著就一直寫，那一列換了，字也跟著換。放在勾選框下面，勾完不用捲就看得到。
               外層貼上之前就在，螢幕閱讀器才收得到第一次出現的字 -->
          <div aria-live="polite" data-test="batch-header-live">
            <p v-if="skippedHeader" ref="headerNote" class="text-sm text-ink font-700 mt-2 scroll-mt-4 scroll-mb-20 flex flex-wrap items-center gap-x-2 gap-y-1" data-test="batch-header-unsure">
              <span class="break-words min-w-0"><span :class="skippedHeader.guessed ? 'i-lucide-triangle-alert text-amber-700' : 'i-lucide-info'" class="mr-1" aria-hidden="true" />{{ skippedText }}</span>
              <button type="button" class="chip bg-white !text-sm !px-3 !py-1.5 hover:bg-pop-sun transition" data-test="batch-keep-first-row" @click="keepSkippedRow">{{ t.check.keepFirstRow }}</button>
            </p>
          </div>
          <div v-if="table.columnCount" class="grid gap-3 sm:grid-cols-2 mt-3" data-test="batch-columns">
            <div class="min-w-0">
              <label :for="id('content-col')" class="text-sm font-700 text-ink">{{ t.input.contentCol }}</label>
              <select :id="id('content-col')" v-model.number="contentCol" data-test="batch-content-col" class="input-base mt-1"
                :aria-invalid="!!askColumn" :aria-describedby="askColumn ? id('content-ask') : undefined">
                <option v-if="contentCol < 0" :value="-1" disabled>{{ t.input.contentColAsk }}</option>
                <option v-for="c in columns" :key="c.index" :value="c.index">{{ c.label }}</option>
              </select>
            </div>
            <div class="min-w-0">
              <label :for="id('name-col')" class="text-sm font-700 text-ink">{{ t.input.nameCol }}</label>
              <select :id="id('name-col')" v-model.number="nameCol" data-test="batch-name-col" class="input-base mt-1">
                <option :value="-1">{{ t.input.serial }}</option>
                <option v-for="c in columns" :key="c.index" :value="c.index">{{ c.label }}</option>
              </select>
            </div>
            <!-- 分不出來就請使用者選，不默默用第一欄 -->
            <p v-if="askColumn" :id="id('content-ask')" class="sm:col-span-2 text-sm text-rose-600 font-700 break-words" data-test="batch-ask-column">
              <span class="i-lucide-circle-alert mr-1" aria-hidden="true" />{{ askColumn }}
            </p>
          </div>
        </div>

        <!-- 每行一筆 -->
        <div v-else-if="mode === 'lines'" class="mt-4">
          <label :for="id('lines')" class="text-sm font-700 text-ink">{{ t.input.linesLabel }}</label>
          <textarea
            :id="id('lines')" v-model="linesText" data-test="batch-lines" rows="8" wrap="off" spellcheck="false"
            autocomplete="off" autocapitalize="off" :aria-describedby="id('lines-hint')"
            class="input-base mt-1 font-mono text-sm leading-relaxed"
            :placeholder="t.input.linesPlaceholder" />
          <p :id="id('lines-hint')" class="text-xs text-muted font-600 mt-1">{{ t.input.linesHint }}</p>
          <p v-if="linesLookTabular" data-test="batch-lines-tab" class="text-sm text-ink font-700 mt-1">
            <span class="i-lucide-info mr-1" aria-hidden="true" />{{ t.input.linesTab }}
          </p>
          <label :for="id('lines-name')" class="block text-sm font-700 text-ink mt-3">{{ t.input.fileName }}</label>
          <select :id="id('lines-name')" v-model="linesName" data-test="batch-lines-name" class="input-base mt-1">
            <option value="value">{{ t.input.useLine }}</option>
            <option value="serial">{{ t.input.serial }}</option>
          </select>
        </div>

        <!-- 連號 -->
        <div v-else class="mt-4" data-test="batch-sequence">
          <div class="grid grid-cols-2 gap-3">
            <label class="min-w-0 text-sm font-700 text-ink">{{ t.input.prefix }}
              <input v-model="seq.prefix" data-test="seq-prefix" type="text" class="input-base mt-1 font-mono" placeholder="TP-" autocomplete="off" spellcheck="false" />
            </label>
            <label class="min-w-0 text-sm font-700 text-ink">{{ t.input.suffix }}
              <input v-model="seq.suffix" data-test="seq-suffix" type="text" class="input-base mt-1 font-mono" :placeholder="t.input.suffixPlaceholder" autocomplete="off" spellcheck="false" />
            </label>
            <label class="min-w-0 text-sm font-700 text-ink">{{ t.input.start }}
              <input v-model="seq.start" data-test="seq-start" type="text" inputmode="numeric" class="input-base mt-1 font-mono" :aria-invalid="!sequence.ok && sequence.field === 'start'" autocomplete="off" />
            </label>
            <label class="min-w-0 text-sm font-700 text-ink">{{ t.input.step }}
              <input v-model="seq.step" data-test="seq-step" type="text" inputmode="numeric" class="input-base mt-1 font-mono" :aria-invalid="!sequence.ok && sequence.field === 'step'" autocomplete="off" />
            </label>
          </div>
          <fieldset class="border-0 p-0 m-0 mt-3 min-w-0">
            <legend class="text-sm font-700 text-ink">{{ t.input.until }}</legend>
            <div class="grid grid-cols-2 gap-3 mt-1">
              <div class="min-w-0">
                <label class="flex items-center gap-1.5 text-sm font-600 text-ink cursor-pointer">
                  <input v-model="seq.until" type="radio" :name="id('until')" value="count" class="accent-brand w-4 h-4" data-test="seq-until-count" />{{ t.input.count }}
                </label>
                <input v-model="seq.count" data-test="seq-count" type="text" inputmode="numeric" :aria-label="t.input.count" class="input-base mt-1 font-mono" :disabled="seq.until !== 'count'" :aria-invalid="!sequence.ok && sequence.field === 'count'" autocomplete="off" />
              </div>
              <div class="min-w-0">
                <label class="flex items-center gap-1.5 text-sm font-600 text-ink cursor-pointer">
                  <input v-model="seq.until" type="radio" :name="id('until')" value="end" class="accent-brand w-4 h-4" data-test="seq-until-end" />{{ t.input.end }}
                </label>
                <input v-model="seq.end" data-test="seq-end" type="text" inputmode="numeric" :aria-label="t.input.end" class="input-base mt-1 font-mono" :disabled="seq.until !== 'end'" :aria-invalid="!sequence.ok && sequence.field === 'end'" autocomplete="off" />
              </div>
            </div>
          </fieldset>
          <div class="grid grid-cols-2 gap-3 mt-3">
            <label class="min-w-0 text-sm font-700 text-ink">{{ t.input.pad }}
              <input v-model="seq.pad" data-test="seq-pad" type="text" inputmode="numeric" class="input-base mt-1 font-mono" :aria-invalid="!sequence.ok && sequence.field === 'pad'" autocomplete="off" />
            </label>
            <label class="min-w-0 text-sm font-700 text-ink">{{ t.input.fileName }}
              <select v-model="seqName" data-test="seq-name" class="input-base mt-1">
                <option value="value">{{ t.input.useSequence }}</option>
                <option value="serial">{{ t.input.serial }}</option>
              </select>
            </label>
          </div>
          <p class="text-xs text-muted font-600 mt-1">{{ t.input.padHint }}</p>
          <!-- 即時顯示前三筆與最後一筆；錯誤一律看得到 -->
          <div class="mt-2 text-sm font-700 min-h-[1.5rem]" aria-live="polite" data-test="seq-preview">
            <p v-if="!sequence.ok" class="text-rose-600 break-all"><span class="i-lucide-circle-alert mr-1" aria-hidden="true" />{{ sequence.error }}</p>
            <p v-else-if="sequenceShown" class="text-ink break-words">
              <template v-for="(v, i) in sequenceShown.head" :key="i"><template v-if="i">{{ t.input.listSep }}</template><span class="font-mono">{{ v }}</span></template><template v-if="sequenceShown.last"> … <span class="font-mono">{{ sequenceShown.last }}</span></template>
              <span class="text-muted font-600">{{ t.input.sequenceTotal(sequence.values.length) }}</span>
            </p>
          </div>
          <p v-if="isGtin" class="text-xs text-ink font-700 mt-1" data-test="seq-gtin-hint">
            <span class="i-lucide-info mr-1" aria-hidden="true" />{{ t.input.gtinHint(symLabel, gtinDataLen) }}<template v-if="symbology === 'ean13'">{{ t.input.gtinStoreHint }}</template>
          </p>
        </div>

        <!-- 內容範本 -->
        <div class="mt-5">
          <HelpTip :name="t.input.templateName" :id="id('tpl-help')">
            <template #head><label :for="id('tpl')" class="text-sm font-700 text-ink">{{ t.input.templateLabel }}</label></template>
            <p v-for="(h, i) in t.input.templateHelp" :key="i">{{ h }}</p>
          </HelpTip>
          <div class="flex gap-2 mt-1">
            <input
              :id="id('tpl')" v-model="template" data-test="batch-template" type="text" inputmode="url"
              class="input-base font-mono text-sm min-w-0" :placeholder="t.input.templatePlaceholder"
              autocomplete="off" autocapitalize="off" spellcheck="false"
              :aria-invalid="!templateCheck.ok" :aria-describedby="`${id('tpl-help')} ${id('tpl-status')}`" />
            <button type="button" class="chip bg-white shrink-0 hover:bg-pop-sun transition" data-test="batch-insert-token" @click="insertToken">
              <span class="i-lucide-plus" aria-hidden="true" /><span class="sr-only">{{ t.input.insert }}</span>{{ TEMPLATE_TOKEN }}
            </button>
          </div>
          <div :id="id('tpl-status')" class="text-xs font-700 mt-1 min-h-[1.25rem]">
            <p v-if="!templateCheck.ok" class="text-rose-600 text-sm" data-test="batch-template-error"><span class="i-lucide-circle-alert mr-1" aria-hidden="true" />{{ templateCheck.error }}</p>
            <p v-else-if="templateExample" class="text-muted break-all" data-test="batch-template-example">{{ t.input.templateExample }}<span class="font-mono text-ink">{{ templateExample }}</span></p>
          </div>
        </div>
      </section>

      <!-- ② 碼的種類與輸出 -->
      <section class="min-w-0" :aria-labelledby="id('code-title')">
        <p :id="id('code-title')" class="zone-label"><span class="icon-badge-sm bg-pop-sky"><span class="i-lucide-qr-code" aria-hidden="true" /></span>{{ t.code.title }}</p>
        <HelpTip :name="t.code.helpName" :id="id('sym-help')">
          <template #head><span class="text-sm text-muted" aria-hidden="true">{{ t.code.helpHead }}</span></template>
          <ul>
            <li><strong>QR Code</strong>{{ t.qrAbout }}</li>
            <li v-for="s in symbologies" :key="s.id"><strong>{{ s.label }}</strong>{{ locale === 'en' ? ': ' : '：' }}{{ s.about }}</li>
          </ul>
          <p>{{ t.code.helpEnd }}</p>
        </HelpTip>
        <PillGroup v-model="symbology" :options="symbologyOptions" name="batch-symbology" :legend="t.code.legend" :describedby="id('sym-help')" test-id="batch-sym" />
        <p class="text-xs text-muted font-600 mt-2" data-test="batch-rule">{{ rule }}</p>

        <div v-if="!isBarcode" class="mt-4">
          <HelpTip :name="t.code.ecName" :id="id('ec-help')">
            <template #head><label :for="id('ec')" class="text-sm font-700 text-ink">{{ t.code.ec }}</label></template>
            <p>{{ t.code.ecHelp }}</p>
          </HelpTip>
          <select :id="id('ec')" v-model="ec" data-test="batch-ec" :aria-describedby="id('ec-help')" class="input-base mt-1">
            <option v-for="lv in ecLevels" :key="lv" :value="lv">{{ ecLabel[lv] }}</option>
          </select>
        </div>

        <!-- .zone-label 在 main.css 有 margin，要用 ! 才蓋得過 -->
        <p class="zone-label !mt-7"><span class="icon-badge-sm bg-pop-mint"><span class="i-lucide-folder-archive" aria-hidden="true" /></span>{{ t.output.title }}</p>
        <HelpTip :name="t.output.helpName" :id="id('output-help')">
          <template #head><span class="text-sm text-muted" aria-hidden="true">{{ t.output.helpHead }}</span></template>
          <p v-for="(h, i) in t.output.help" :key="i">{{ h }}</p>
        </HelpTip>
        <PillGroup v-model="output" :options="outputOptions" name="batch-output" :legend="t.output.legend" :describedby="id('output-help')" test-id="batch-output" />

        <template v-if="output === 'zip'">
          <div class="mt-4">
            <HelpTip :name="t.output.formatName" :id="id('fmt-help')">
              <template #head><span class="text-sm font-700 text-ink" aria-hidden="true">{{ t.output.formatHead }}</span></template>
              <p v-for="(h, i) in t.output.formatHelp" :key="i">{{ h }}</p>
            </HelpTip>
            <PillGroup v-model="format" :options="formatOptions" name="batch-format" :legend="t.output.formatLegend" :describedby="id('fmt-help')" test-id="batch-format" />
          </div>

          <div v-if="!isBarcode" class="mt-3">
            <HelpTip :name="t.output.sizeName" :id="id('size-help')">
              <template #head><label :for="id('size')" class="text-sm font-700 text-ink">{{ t.output.size }}</label></template>
              <p>{{ t.output.sizeHelp }}</p>
            </HelpTip>
            <select :id="id('size')" v-model.number="qrSize" data-test="batch-qr-size" :aria-describedby="id('size-help')" class="input-base mt-1">
              <option v-for="s in qrSizes" :key="s" :value="s">{{ t.output.sizeOption(s) }}</option>
            </select>
          </div>
          <div v-else-if="format === 'png'" class="mt-3">
            <HelpTip :name="t.output.scaleName" :id="id('scale-help')">
              <template #head><label :for="id('scale')" class="text-sm font-700 text-ink">{{ t.output.scale }}</label></template>
              <p>{{ t.output.scaleHelp }}</p>
            </HelpTip>
            <select :id="id('scale')" v-model.number="barcodeScale" data-test="batch-scale" :aria-describedby="id('scale-help')" class="input-base mt-1">
              <option v-for="p in pngPresets" :key="p.id" :value="p.scale">{{ p.label }}</option>
            </select>
          </div>
        </template>
        <p v-else class="text-sm text-ink font-600 mt-3" data-test="batch-label-hint">
          <span class="i-lucide-arrow-down mr-1" aria-hidden="true" />{{ t.output.labelHint }}
        </p>
      </section>
    </div>

    <hr class="border-t border-dashed border-line my-6" />

    <!-- ③ 檢查結果 -->
    <section :aria-labelledby="id('check-title')" data-test="batch-check">
      <p :id="id('check-title')" class="zone-label"><span class="icon-badge-sm bg-pop-pink"><span class="i-lucide-list-checks" aria-hidden="true" /></span>{{ t.check.title }}</p>
      <!-- 跟勾選框下面同一句，下載前再看到一次；按鈕只放那邊，也只有那邊會通知螢幕閱讀器，這裡不念。跟下面那句都放在最前面，超過上限、還沒有張數時也看得到 -->
      <p v-if="skippedHeader" class="text-sm text-ink font-700 mb-2 break-words" aria-hidden="true" data-test="batch-header-unsure-check">
        <span :class="skippedHeader.guessed ? 'i-lucide-triangle-alert text-amber-700' : 'i-lucide-info'" class="mr-1" aria-hidden="true" />{{ skippedText }}
      </p>
      <!-- 「學號 Student ID」可能是欄名，也可能是第一筆：照樣做，但要問 -->
      <p v-if="maybeHeader" class="text-sm text-ink font-700 mb-2 flex flex-wrap items-center gap-x-2 gap-y-1" data-test="batch-header-ask">
        <span class="break-words min-w-0"><span class="i-lucide-triangle-alert mr-1 text-amber-700" aria-hidden="true" />{{ t.check.headerAsk(maybeHeader.line, maybeHeader.text) }}</span>
        <button type="button" class="chip bg-white !text-sm !px-3 !py-1.5 hover:bg-pop-sun transition" data-test="batch-skip-first-row" @click="skipFirstRow">{{ t.check.headerYes }}</button>
        <button type="button" class="chip bg-white !text-sm !px-3 !py-1.5 hover:bg-pop-sun transition" data-test="batch-first-row-is-data" @click="keepFirstRow">{{ t.check.headerNo }}</button>
      </p>
      <p v-if="askColumn" class="text-sm text-ink font-700">{{ askColumn }}</p>
      <p v-else-if="!checked.length" class="text-sm text-muted font-600">{{ onlyHeader ? t.state.onlyHeader : t.check.empty }}</p>
      <template v-else>
        <p class="text-sm font-700 text-ink" data-test="batch-summary">
          {{ t.check.total(checked.length, lineUnit) }}<span class="text-emerald-700">{{ t.check.ready(ready.length) }}</span><template v-if="failed.length">{{ t.check.sep }}<span class="text-rose-600">{{ t.check.failed(failed.length, lineUnit) }}</span></template><template v-if="duplicates.length">{{ t.check.sep }}{{ t.check.duplicates(duplicates.length) }}</template>
        </p>
        <!-- 貼了幾列、會做幾張：第一列被當成欄名、空白列、有問題的列，少做的都要說得出來 -->
        <p v-if="rowCount" class="text-sm text-ink font-600 mt-1 break-words" data-test="batch-count">
          {{ countText }}
        </p>
        <p v-if="usedColumn" class="text-sm text-ink mt-1 break-words" :class="reused ? 'font-700' : 'font-600'" data-test="batch-used-column">
          <span v-if="reused" class="i-lucide-info mr-1" aria-hidden="true" />{{ usedColumn }}
        </p>

        <!-- 前 3 筆直接列出「檔名 → 碼的內容」：選錯欄時檔名看起來是對的，要看內容才知道 -->
        <div v-if="firstItems.length" class="mt-3" data-test="batch-first">
          <p class="text-sm font-700 text-ink">{{ output === 'zip' ? t.check.firstItems(firstItems.length) : t.check.firstItemsLabel(firstItems.length) }}</p>
          <ol class="list-none p-0 m-0 mt-1 rounded-xl border border-line bg-white divide-y divide-line">
            <li v-for="item in firstItems" :key="item.key" class="px-3 py-2 text-sm flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2" data-test="batch-first-item">
              <span class="text-muted font-600 break-all sm:w-2/5 shrink-0">{{ output === 'zip' ? item.name : t.check.issueLine(item.line, lineUnit) }}</span>
              <span class="min-w-0 text-ink font-700 break-all"><span class="i-lucide-arrow-right mr-1 text-muted" aria-hidden="true" /><span class="sr-only">{{ t.check.firstContent }}</span><span class="font-mono" data-test="batch-first-content">{{ clipMiddle(item.content) }}</span></span>
            </li>
          </ol>
        </div>
        <p v-if="contentReview" class="text-sm text-ink font-700 mt-2 break-words" :data-test="`batch-${contentReview.level}`">
          <span class="i-lucide-triangle-alert mr-1 text-amber-700" aria-hidden="true" />{{ contentReview.level === 'words'
            ? t.check.words(contentReview.sample)
            : t.check.mixed(contentReview.main, contentReview.lines.slice(0, 8), Math.max(0, contentReview.lines.length - 8), lineUnit) }}
        </p>

        <p v-if="appendedCount" class="text-sm text-ink font-600 mt-1" data-test="batch-appended">
          <span class="i-lucide-circle-check mr-1 text-emerald-700" aria-hidden="true" />{{ t.check.appended(appendedCount, gtinDataLen) }}
        </p>
        <p v-if="hasStoreCodes" class="text-sm text-ink font-600 mt-1" data-test="batch-store-code">
          <span class="i-lucide-info mr-1" aria-hidden="true" />{{ t.check.storeCode }}
        </p>
        <div v-if="failed.length" class="mt-3">
          <ul class="list-none p-0 m-0 space-y-1 max-h-64 overflow-y-auto rounded-xl border-2 border-rose-300 bg-rose-50 p-3" data-test="batch-issues">
            <li v-for="r in shownIssues" :key="r.index" class="text-sm text-rose-700 font-600 break-all">
              <span class="font-800">{{ t.check.issueLine(r.line, lineUnit) }}</span><template v-if="r.value">{{ t.check.quote[0] }}<span class="font-mono">{{ clip(r.value) }}</span>{{ t.check.quote[1] }}</template>{{ t.check.issueSep }}{{ r.error }}
            </li>
            <li v-if="failed.length > shownIssues.length" class="text-sm text-rose-700 font-700">{{ t.check.moreIssues(failed.length - shownIssues.length, lineUnit) }}</li>
          </ul>
          <fieldset class="border-0 p-0 m-0 mt-3 min-w-0">
            <legend class="text-sm font-700 text-ink">{{ t.check.onErrorLegend(lineUnit) }}</legend>
            <div class="flex flex-wrap gap-x-5 gap-y-1 mt-1">
              <label class="flex items-center gap-1.5 text-sm font-600 text-ink cursor-pointer">
                <input v-model="onError" type="radio" :name="id('on-error')" value="block" class="accent-brand w-4 h-4" data-test="batch-on-error-block" />{{ t.check.onErrorBlock }}
              </label>
              <label class="flex items-center gap-1.5 text-sm font-600 text-ink cursor-pointer">
                <input v-model="onError" type="radio" :name="id('on-error')" value="skip" class="accent-brand w-4 h-4" data-test="batch-on-error-skip" />{{ t.check.onErrorSkip(lineUnit) }}
              </label>
            </div>
          </fieldset>
        </div>

        <div v-if="duplicates.length" class="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3" data-test="batch-duplicates">
          <p class="text-sm text-ink font-700"><span class="i-lucide-triangle-alert mr-1 text-amber-700" aria-hidden="true" />{{ t.check.duplicateTitle }}</p>
          <ul class="list-disc pl-5 mt-1 space-y-0.5 text-sm text-ink font-600">
            <li v-for="d in duplicates.slice(0, 10)" :key="d.value" class="break-all">
              {{ t.check.duplicateLine(d.lines.slice(0, 8), d.lines.length > 8, lineUnit) }}{{ t.check.quote[0] }}<span class="font-mono">{{ clip(d.value) }}</span>{{ t.check.quote[1] }}
            </li>
            <li v-if="duplicates.length > 10">{{ t.check.duplicateMore(duplicates.length - 10) }}</li>
          </ul>
        </div>
      </template>
    </section>

    <hr class="border-t border-dashed border-line my-6" />

    <!-- ④ 預覽與下載（ZIP），或印成標籤紙 -->
    <LabelPrint v-if="output === 'label'" :labels="labels" :line-unit="lineUnit" :used-column="usedColumn" />
    <section v-else :aria-labelledby="id('dl-title')">
      <p :id="id('dl-title')" class="zone-label"><span class="icon-badge-sm bg-pop-mint"><span class="i-lucide-download" aria-hidden="true" /></span>{{ t.download.title }}</p>
      <BatchPreviewGrid v-if="previewTiles.length" :tiles="previewTiles" :total="ready.length" :wide="isBarcode" />
      <p v-else class="text-sm text-muted font-600">{{ t.download.previewEmpty(PREVIEW_COUNT) }}</p>

      <p v-if="usedColumn" :id="id('dl-column')" class="text-sm text-ink font-700 mt-4 break-words" data-test="batch-download-column">{{ usedColumn }}</p>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <button
          ref="downloadBtn" type="button" data-test="batch-download" class="btn-primary"
          :disabled="!!blocker || busy" :aria-describedby="usedColumn ? `${id('dl-column')} ${id('dl-status')}` : id('dl-status')" @click="startDownload">
          <span class="i-lucide-download" aria-hidden="true" />{{ downloadLabel }}
        </button>
        <button v-if="busy" ref="cancelBtn" type="button" data-test="batch-cancel" class="chip bg-white !text-sm !px-3 !py-1.5 hover:bg-pop-pink transition" @click="cancel">
          <span class="i-lucide-x" aria-hidden="true" />{{ t.download.cancel }}
        </button>
      </div>

      <div v-if="busy" class="mt-3 max-w-md" data-test="batch-progress">
        <progress class="w-full h-3 accent-brand" :value="progress.done" :max="progress.total || 1" :aria-label="t.download.progressLabel(percent)" />
        <p class="text-xs text-muted font-700 mt-1">{{ t.download.progress(progress.done, progress.total) }}</p>
      </div>

      <!-- 不能下載的原因、下載結果：一律看得到，螢幕閱讀器也會念 -->
      <div :id="id('dl-status')" aria-live="polite" class="mt-2 text-sm font-700 min-h-[1.5rem]" data-test="batch-status">
        <p v-if="exportError" class="text-rose-600"><span class="i-lucide-circle-alert mr-1" aria-hidden="true" />{{ exportError }}</p>
        <p v-else-if="status" class="text-ink"><span class="i-lucide-circle-check mr-1 text-emerald-700" aria-hidden="true" />{{ status }}</p>
        <p v-else-if="blocker && !busy" class="text-muted" data-test="batch-blocker">{{ blocker }}</p>
      </div>
      <p class="text-xs text-muted font-600 mt-1">{{ t.download.footer(BATCH_MAX_ROWS, fileNames[0]) }}</p>
    </section>
  </div>
</template>
