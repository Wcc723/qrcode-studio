<script setup lang="ts">
/**
 * 解碼結果的呈現。三個不可妥協的點：
 *
 * 1. **全部走文字節點**（`{{ }}` 與 `v-text`），完全不用 `v-html`／`innerHTML`。
 *    解碼內容是別人做的 QR，內容完全不可信；一旦走 HTML 就是把別人的字串
 *    當程式碼跑。原樣顯示反而是這裡的功能：使用者要看到的就是真正的原文。
 * 2. **只有 http/https 給得出 href**。javascript:／data:／file: 這些只顯示 scheme，
 *    連可點的元素都不產生，使用者不可能「不小心按到」。
 *    認得出類型的非網址內容（WiFi、電子名片、Email、電話、簡訊）也不給 href，
 *    但不寫「網址開頭」、不出警告，改成一句中性說明；認不出類型的照舊警告。
 * 3. **多碼時不提供任何單一結果的動作**，型別上就拿不到 result。
 *
 * 用掃到的內容做成的連結一律標 `data-private-link`：GA 會自己記外連點擊，標了它才看不到
 * （`src/utils/private-links.ts`）。
 */
import { computed } from 'vue'
import type { ScanOutcome } from '@/pure/scanResult'
import type { ParsedScanPayload } from '@/pure/parseScanPayload'
import { WEB_SCHEMES } from '@/pure/webUrl'
import { useCopyText } from '@/composables/useCopyText'

const props = defineProps<{ outcome: ScanOutcome }>()
const emit = defineEmits<{ regenerate: [] }>()

const { copied, error: copyError, copy } = useCopyText()

const single = computed(() => (props.outcome.status === 'single' ? props.outcome.result : null))
const parsedKindLabel: Record<string, string> = {
  url: '網址', wifi: 'WiFi', vcard: '電子名片', text: '純文字',
  email: 'Email', phone: '電話', sms: '簡訊',
}

/**
 * 認得出類型、又不是網址的內容：說清楚它是什麼、本站不會替你做什麼。
 * 這幾種開頭（WIFI:、BEGIN:VCARD、mailto: 等）本站自己也會產生，掃一張正常的 WiFi QR
 * 不該看起來像被警告。只有 QR 才有 parsed，一維碼與認不出類型的內容不在這裡，照舊走警告。
 */
const kindNotes: Partial<Record<ParsedScanPayload['kind'], string>> = {
  wifi: '這是 WiFi 設定，不是網址，本站不會自動連線。',
  vcard: '這是電子名片，不是網址，本站不會自動存進聯絡人。',
  email: '這是寄 Email 用的資料，不是網址，本站不會自動寄信。',
  phone: '這是電話號碼，不是網址，本站不會自動撥號。',
  sms: '這是傳簡訊用的資料，不是網址，本站不會自動傳出簡訊。',
}
const kindNote = computed(() => (single.value?.parsed ? kindNotes[single.value.parsed.kind] ?? null : null))

/** 一維碼一定交棒到條碼產生器；QR 只有本站表單放得進全部內容時才給「重新產生」。 */
const canRegenerate = computed(() => !!single.value && (single.value.isLinear || !!single.value.parsed?.data))

/** 開頭是 http／https，卻少了網站名稱或寫法不對 */
const brokenUrl = computed(() => !!single.value?.uri.scheme && WEB_SCHEMES.has(single.value.uri.scheme) && !single.value.uri.openable)

/** 放不進表單時說一句為什麼沒有那顆按鈕；括號裡是這種類型常見的原因，不是診斷結果 */
const keepReasons: Record<Exclude<ParsedScanPayload['kind'], 'text'>, string> = {
  wifi: '例如加密方式寫的是 WPA2，本站的表單只會寫成 WPA；也可能是 WPA3、要登入帳號的公司 WiFi，或少了密碼',
  vcard: '例如第二支電話、電話的分類、部門或備註；也可能是姓名連在一起寫成「王小明」，本站會寫成「小明 王」',
  email: '例如多位收件者或副本',
  phone: '例如分機，或 +886 後面多了一個 0',
  sms: '例如多位收件者，或 sms: 開頭的寫法',
  url: '例如網址裡有帳號密碼，或寫法不完整',
}
const keepNote = computed(() => {
  const parsed = single.value?.parsed
  if (!parsed || parsed.data) return null
  if (parsed.kind === 'text') return '這個 QR Code 少了必要的資料，再做一張也不能用，所以沒有提供。上面是完整的原文，可以複製。'
  return `這個 QR Code 有本站表單放不進去的內容（${keepReasons[parsed.kind]}），再做一張會跟原本不一樣，所以沒有提供。上面是完整的原文，可以複製。`
})
</script>

<template>
  <div class="mt-5">
    <!-- 單一結果 -->
    <div v-if="single" data-test="scan-single" class="card p-4">
      <div class="flex flex-wrap items-center gap-2">
        <span class="chip bg-pop-mint" data-test="scan-format">{{ single.formatLabel }}</span>
        <span v-if="single.parsed" class="chip bg-pop-sky" data-test="scan-kind">
          {{ parsedKindLabel[single.parsed.kind] }}
        </span>
      </div>

      <p class="text-sm text-muted font-600 mt-3">內容</p>
      <p data-test="scan-result-text"
        class="mt-1 p-3 rounded-xl bg-white border border-line font-mono text-sm text-ink break-all whitespace-pre-wrap">{{ single.text }}</p>

      <!-- Code 39 的兩種讀法：條碼本身看不出是哪一種，兩個都寫出來 -->
      <p v-if="single.fullAscii" data-test="scan-full-ascii" class="mt-3 text-sm font-600 text-ink leading-relaxed break-all">
        上面是條碼上實際的字。如果這張是用擴充模式（Full ASCII）做的，內容也可能是「<span class="font-mono whitespace-pre-wrap">{{ single.fullAscii }}</span>」。
      </p>

      <!-- 認得出類型的非網址內容：一句中性說明，不寫網址開頭、不出警告 -->
      <p v-if="kindNote" data-test="scan-kind-note" class="mt-3 text-sm font-600 text-muted leading-relaxed">{{ kindNote }}</p>

      <!-- 網址：先講清楚會去哪，再決定給不給點 -->
      <div v-else-if="single.uri.scheme" class="mt-3 text-sm font-600">
        <p class="text-muted">
          網址開頭：<span data-test="scan-uri-scheme" class="text-ink">{{ single.uri.scheme }}</span>
        </p>
        <p v-if="single.uri.host" class="text-muted mt-1">
          會開到的網站：<span data-test="scan-uri-host" class="text-ink break-all">{{ single.uri.host }}</span>
        </p>
        <p v-if="brokenUrl" data-test="scan-broken-url" class="mt-2 text-ink/80 leading-relaxed">這個網址寫得不完整，手機掃了打不開。</p>
        <p v-else-if="!single.uri.openable" data-test="scan-unsafe-scheme"
          class="mt-2 text-ink/80 bg-pop-sun/40 border border-line rounded-xl p-3 leading-relaxed">
          這不是一般網址（開頭是 {{ single.uri.scheme }}:），可能會在你的裝置上做別的事。
          只有 http、https 開頭的網址才有開啟按鈕，這一筆只顯示文字，請自己判斷能不能信任。
        </p>
      </div>

      <div class="flex flex-wrap gap-2 mt-4">
        <button type="button" data-test="scan-copy" class="btn-secondary"
          @click="copy(single.text)">
          <span :class="copied ? 'i-lucide-check' : 'i-lucide-copy'" aria-hidden="true" />{{ copied ? '已複製' : '複製內容' }}
        </button>
        <a v-if="single.uri.openable && single.uri.href" data-test="scan-open" data-private-link
          class="btn-secondary" :href="single.uri.href" target="_blank" rel="noopener noreferrer">
          在新分頁開啟
        </a>
        <button v-if="canRegenerate" type="button" data-test="scan-regenerate"
          class="btn-primary" @click="emit('regenerate')">
          用這個內容再做一張
        </button>
      </div>
      <p v-if="keepNote" data-test="scan-keep-note" class="text-sm text-muted font-600 mt-3 leading-relaxed">{{ keepNote }}</p>
      <p v-if="copyError" data-test="scan-copy-error" class="text-sm text-muted font-600 mt-2">{{ copyError }}</p>
    </div>

    <!-- 多碼 -->
    <div v-else-if="outcome.status === 'multiple'" data-test="scan-multiple" class="card p-4">
      <p class="font-700 text-ink">這張圖裡有 {{ outcome.count }} 個條碼</p>
      <p class="text-muted font-600 mt-2 leading-relaxed">
        為了避免挑錯，有多個條碼時不顯示結果。請把圖裁切成只剩一個條碼再試一次。
        <template v-if="outcome.formatLabels.length">
          （偵測到的格式：{{ outcome.formatLabels.join('、') }}）
        </template>
      </p>
    </div>

    <!-- 有碼但不支援 -->
    <div v-else-if="outcome.status === 'unsupported'" data-test="scan-unsupported" class="card p-4">
      <p class="font-700 text-ink">讀到條碼了，但格式不在支援範圍</p>
      <p class="text-muted font-600 mt-2 leading-relaxed">
        本工具支援 QR Code、Code 128、EAN-13、EAN-8、Code 39 與 ITF-14。
      </p>
    </div>

    <!-- 讀不到 -->
    <div v-else data-test="scan-none" class="card p-4">
      <p class="font-700 text-ink">沒有在這張圖裡讀到條碼</p>
      <p class="text-muted font-600 mt-2 leading-relaxed">
        可以試試：把條碼那一塊裁切出來、換一張更清楚的圖，或確認條碼沒有被裁掉邊緣的留白。
      </p>
    </div>
  </div>
</template>
