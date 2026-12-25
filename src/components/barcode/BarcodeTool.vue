<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import type { BarcodeSymbology } from '@/pure/validateBarcode'
import { takeScanHandoff } from '@/utils/scan-handoff'
import { pngPresetsFor } from '@/config/symbologies'
import { useBarcode } from '@/composables/useBarcode'
import { useLocale } from '@/i18n/locale'
import { barcodeCopy } from '@/locales/barcode'
import SymbologyPicker from './SymbologyPicker.vue'
import BarcodeValueInput from './BarcodeValueInput.vue'
import BarcodePreview from './BarcodePreview.vue'
import HelpTip from '../HelpTip.vue'
import PrivacyNote from '../PrivacyNote.vue'

const sym = ref<BarcodeSymbology>('code128')
const raw = ref('')
const scale = ref(4)
const locale = useLocale().value
const t = barcodeCopy[locale]
const pngPresets = pngPresetsFor(locale)

const {
  error, notice, pattern, previewSvg, printInfo, pngSize,
  downloadSvg, downloadPng, downloadFailed, liveMessage, flushMessage, meta, canDownload,
} = useBarcode(raw, sym, locale)

// /scan/ 交棒過來的一維碼。只在瀏覽器端取、取一次就清掉；
// QR 的交棒不歸這裡管，直接丟掉而不是硬塞進條碼輸入框。
onMounted(() => {
  const handoff = takeScanHandoff()
  if (handoff?.kind !== 'barcode') return
  sym.value = handoff.symbology
  raw.value = handoff.value
})

const png = computed(() => pngSize(scale.value))
</script>

<template>
  <div class="card p-4 pt-5 md:p-7">
    <PrivacyNote mode="barcode" class="mb-5" />
    <p class="zone-label"><span class="icon-badge-sm bg-pop-sun"><span class="i-lucide-pencil" aria-hidden="true" /></span>{{ t.input }}</p>
    <SymbologyPicker v-model="sym" />

    <div class="mt-5 min-w-0">
      <BarcodeValueInput
        v-model="raw" :meta="meta" :error="error" :notice="notice"
        :live-message="liveMessage" @flush="flushMessage" />
    </div>

    <hr class="border-t border-dashed border-line my-5" />

    <p class="zone-label"><span class="icon-badge-sm bg-pop-mint"><span class="i-lucide-barcode" aria-hidden="true" /></span>{{ t.preview }}</p>

    <BarcodePreview
      :svg="previewSvg" :pattern="pattern" :error="error"
      :label="meta.label" :print-info="printInfo" />

    <div class="mt-4">
      <HelpTip :name="t.pngName" id="bc-scale-help">
        <template #head><label for="bc-scale" class="text-sm text-muted">{{ t.png }}</label></template>
        <p>{{ t.pngHelp[0] }}</p>
        <p>{{ t.pngHelp[1] }}</p>
      </HelpTip>
      <select id="bc-scale" v-model.number="scale" data-test="bc-scale" aria-describedby="bc-scale-help" class="input-base mt-1">
        <option v-for="p in pngPresets" :key="p.id" :value="p.scale">{{ p.label }}</option>
      </select>
    </div>
    <p v-if="png" data-test="bc-png-info" class="text-xs text-muted font-600 mt-1">
      {{ t.pngInfo(png.w, png.h, png.dpi) }}
    </p>

    <div class="grid grid-cols-2 gap-2 mt-4">
      <button data-test="dl-png" class="btn-primary" :disabled="!canDownload"
        @click="downloadPng(scale)"><span class="i-lucide-download" aria-hidden="true" /><span class="sr-only">{{ t.download }}</span>PNG</button>
      <button data-test="dl-svg" class="btn-secondary" :disabled="!canDownload"
        @click="downloadSvg()"><span class="i-lucide-download" aria-hidden="true" /><span class="sr-only">{{ t.download }}</span>SVG</button>
    </div>
    <p role="status" data-test="bc-download-status" class="text-sm">
      <span v-if="downloadFailed" class="block mt-2 font-700 text-rose-600">{{ t.downloadFailed }}</span>
    </p>
  </div>
</template>
