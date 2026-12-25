<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { qrTypes } from '@/config/qr-types'
import { site, publisher, FOOTER_SITE } from '@/config/site'
import { FOOTER_LOCALE, useLocale } from '@/i18n/locale'
import PocketoolFooter from '@/shared/pocketool-footer/PocketoolFooter.vue'
import type { PocketoolFooterBylineInput } from '@/shared/pocketool-footer/pocketool-footer-data.mjs'
import PocketoolHeader from '@/shared/pocketool-header/PocketoolHeader.vue'
import FootFold from '@/components/FootFold.vue'

/** tool：這一頁是工具（路由的 meta.tool），頁尾最上面多一行署名列。工具頁沒有可靠的內容更新日，所以只傳種類、不傳日期 */
const props = defineProps<{ tool?: boolean }>()
const byline = computed<PocketoolFooterBylineInput | undefined>(() => (props.tool ? { kind: 'tool' } : undefined))

const locale = useLocale()

// 站徽是 public/ 底下的點陣圖（scripts/brand/render.mjs 產生）。模板裡寫死 /logo-64.png 不會經過 Vite base，
// 在子路徑下會連到 hub 的 404，所以從 BASE_URL 組出網址。
const base = import.meta.env.BASE_URL

// 回報問題：點下去才補目前頁面的路徑（只取 pathname，產生器與掃描器的內容都不在網址上，也不帶 ? 與 #）。
// 中鍵、複製連結就只帶 site。
function addReportPath(event: MouseEvent) {
  ;(event.currentTarget as HTMLAnchorElement).href = `${publisher.reportUrl}&path=${encodeURIComponent(location.pathname)}`
}

// 頁首導覽：1024px 以上排在站名右邊，以下在標題列下方另起一排（可橫向捲動）。
// 2026-11 改版加上「批次」（站長裁示）：之前批次頁只能從文章連結與頁尾進去。
// 2026-12 網址整理：英文版、教學與常見問題拿掉了，頁首只剩四個工具，也沒有語言切換。
const nav = [
  { to: '/', label: '產生器' },
  { to: '/scan/', label: '掃描器' },
  { to: '/barcode/', label: '條碼' },
  { to: '/batch/', label: '批次' },
]

// 頁尾本站專屬區的連結：字跟著共用頁尾是 16px；跟共用部分一樣，任何寬度每個連結都至少 44px 高（好點）
const footList = 'mt-2 font-600 text-muted list-none p-0'
const footLink = 'flex items-center min-h-11 hover:text-link transition'

/*
 * 頁尾本站專屬區的欄（FootFold.vue）在手機（768px 以下）收合成可展開的標題，桌機一律展開（2026-11 站長裁示：手機頁尾太長）。
 * 預渲染一律展開，爬蟲與還沒跑 JS 的人看得到全部連結；掛載後才依寬度收起（hydrate 規則：瀏覽器狀態只在 onMounted 之後讀），
 * 寬度變了跟著變。「回報問題」與隱私那一行放在收合區外面，一直看得到。
 */
const footWide = ref(true)
let stopFootQuery: (() => void) | undefined
onMounted(() => {
  if (typeof window.matchMedia !== 'function') return
  const mq = window.matchMedia('(min-width: 768px)')
  const sync = () => { footWide.value = mq.matches }
  sync()
  mq.addEventListener?.('change', sync)
  stopFootQuery = () => mq.removeEventListener?.('change', sync)
})
onBeforeUnmount(() => stopFootQuery?.())
</script>
<template>
  <div class="min-h-screen flex flex-col">
    <!--
      最上面一條是口袋工具站群共用的頂列（src/shared/pocketool-header/，同步來的拷貝，不要在這裡改）：字標、所有工具、關於。
      連回口袋工具只在這一條，下面本站的頁首不再放。內容寬與左右留白的對應在 src/styles/pocketool-header.css。
    -->
    <PocketoolHeader :site="FOOTER_SITE" :locale="FOOTER_LOCALE[locale]" />
    <!-- 頁首：左邊站徽與站名，右邊是主選單。1024px 以下主選單改到標題列下方另起一排（可橫向捲動）。 -->
    <header class="bg-white border-b border-line">
      <div class="max-w-screen-lg mx-auto px-4 min-h-17 py-2 flex items-center justify-between gap-3">
        <div class="flex items-center gap-2.5 min-w-0">
          <!-- 站徽跟站名連到同一頁：站徽這個連結不進 Tab 順序、報讀器也略過，只留站名那一個 -->
          <RouterLink to="/" tabindex="-1" aria-hidden="true" class="shrink-0 flex">
            <img :src="`${base}logo-64.png`" :srcset="`${base}logo-64.png 2x, ${base}logo-96.png 3x`" width="38" height="38" alt="" class="w-9.5 h-9.5 max-[359px]:w-8 max-[359px]:h-8" data-test="site-logo">
          </RouterLink>
          <RouterLink to="/" class="inline-flex items-center min-h-11 leading-tight font-800 text-lg md:text-xl max-[359px]:text-base text-ink whitespace-nowrap" data-test="site-name">{{ site.name }}</RouterLink>
        </div>
        <nav aria-label="主選單" class="hidden lg:flex items-center gap-0.5 font-600">
          <RouterLink v-for="n in nav" :key="n.to" :to="n.to" exact-active-class="!bg-brand-50 !text-link-700"
            class="inline-flex items-center min-h-11 px-3 rounded-[10px] text-ink hover:bg-sunk transition-colors whitespace-nowrap">{{ n.label }}</RouterLink>
        </nav>
      </div>
      <nav aria-label="主選單" class="lg:hidden border-t border-line">
        <div class="max-w-screen-lg mx-auto px-2 py-1 flex gap-0.5 overflow-x-auto font-600 whitespace-nowrap">
          <RouterLink v-for="n in nav" :key="n.to" :to="n.to" exact-active-class="!bg-brand-50 !text-link-700"
            class="inline-flex items-center min-h-11 px-3 rounded-[10px] text-ink hover:bg-sunk transition-colors">{{ n.label }}</RouterLink>
        </div>
      </nav>
    </header>
    <main class="flex-1"><slot /></main>
    <!--
      頁尾是口袋工具站群共用的元件（src/shared/pocketool-footer/，同步來的拷貝，不要在這裡改）：工具頁的署名列、互連列、字標與網站資訊、版權句、
      最後一行的經營者署名都由它畫。本站只有繁中（2026-12 拿掉英文版），不傳 languages，所以沒有語系列。
      本站自己的東西放在它的本站專屬區（預設 slot）：站內連結、回報問題、隱私那一行與 DENSO WAVE 的商標聲明。
      連回口袋工具、版權句與署名只在共用的部分出現一次。顏色與字型的對應在 src/styles/pocketool-footer.css。
    -->
    <PocketoolFooter :site="FOOTER_SITE" :locale="FOOTER_LOCALE[locale]" :byline="byline" class="mt-16">
      <div class="grid gap-x-8 gap-y-6 grid-cols-2 md:grid-cols-3">
        <FootFold title="QR Code 類型" list-id="foot-types" :wide="footWide" :list-class="footList">
          <li v-for="t in qrTypes" :key="t.type">
            <RouterLink :to="`${t.path}/`" :class="footLink">{{ t.label }} QR Code</RouterLink>
          </li>
        </FootFold>
        <FootFold title="其他工具" list-id="foot-tools" :wide="footWide" :list-class="footList">
          <li><RouterLink to="/" :class="footLink">免費 QR Code 產生器</RouterLink></li>
          <li><RouterLink to="/scan/" :class="footLink">QR Code 掃描器</RouterLink></li>
          <li><RouterLink to="/barcode/" :class="footLink">條碼產生器</RouterLink></li>
          <li><RouterLink to="/batch/" :class="footLink">批次產生 QR Code 與條碼</RouterLink></li>
          <li><a :href="publisher.toolsUrl" :class="footLink">更多免費工具</a></li>
        </FootFold>
        <FootFold title="關於" list-id="foot-about" :wide="footWide" :list-class="footList">
          <li><RouterLink to="/about/" :class="footLink">關於 {{ site.name }}</RouterLink></li>
          <li><RouterLink to="/privacy/" :class="footLink">本工具隱私權政策</RouterLink></li>
          <!-- 回報問題在收合區外面，手機收起來也看得到；桌機接在上面那串下面，不多空一段 -->
          <template #after>
            <ul :class="[footList, 'md:mt-0']">
              <li>
                <a :href="publisher.reportUrl" target="_blank" rel="nofollow noopener" referrerpolicy="no-referrer" :class="footLink" data-test="report-link" @click="addReportPath"
                  >回報問題<span class="sr-only">（另開分頁）</span></a
                >
              </li>
            </ul>
          </template>
        </FootFold>
      </div>
      <p class="mt-6 font-600 text-muted"><span class="i-lucide-lock" aria-hidden="true" /> 瀏覽器內生成，內容不傳雲端</p>
      <p class="mt-1 text-muted" data-test="trademark">{{ site.trademark }}</p>
    </PocketoolFooter>
  </div>
</template>
