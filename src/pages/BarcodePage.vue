<script setup lang="ts">
import BarcodeTool from '@/components/barcode/BarcodeTool.vue'
import ToolZone from '@/components/ToolZone.vue'
import AdSlot from '@/components/AdSlot.vue'
import { useSeoHead } from '@/composables/useSeoHead'
import { publisher, site } from '@/config/site'

const faqs = [
  { q: '一維條碼和 QR Code 有什麼不同？', a: '一維條碼由粗細不同的直條組成，只存得下十幾到二十幾位數字或英數，只存一組商品或零件編號，品名與價格要靠店家的系統查。QR Code 是二維條碼，可直接存放網址、文字、WiFi 密碼與聯絡資訊，能放的內容多得多，也比較耐髒。' },
  { q: 'EAN-13 的檢查碼是什麼？要自己算嗎？', a: '不必自己算。EAN-13 的第 13 位是檢查碼，用前 12 位照國際條碼組織 GS1 的公式算出來，用來抓打錯的號碼。你只要輸入前 12 位，本工具會自動補上並顯示完整號碼；若你輸入完整 13 位，工具會驗證檢查碼，不符時會告訴你正確的那一位是多少。' },
  { q: 'UPC-A 和 EAN-13 差在哪？要選哪一個？', a: 'UPC-A 是 12 位數字，主要用在北美的零售商品；EAN-13 是 13 位，台灣的商品條碼用它。連檢查碼一共 12 位的號碼選 UPC-A，一共 13 位的選 EAN-13。把 12 位的 UPC-A 打進 EAN-13，會被當成還沒有檢查碼的號碼再補一位，變成別的號碼。UPC-A 前面加一個 0 就是對應的 EAN-13，掃描器分不出兩者，有些會讀出 0 開頭的 13 位，這是正常的；要重做這張條碼，把開頭的 0 拿掉，用剩下的 12 位選 UPC-A。' },
  { q: '為什麼不提供彩色條碼或加 LOGO？', a: '因為那會掃不到。收銀台與手持掃描器大多用紅光照，紅、橘、黃在紅光下看起來跟白紙差不多，紅色的條等於沒有條。一維條碼也沒有 QR Code 那種「缺一塊也能補回來」的設計，任何一條被遮住或對比不足，整張就失效。所以條碼本體固定純黑白。' },
  { q: '印出來掃不到，可能是什麼原因？', a: '最常見的是左右留白（靜區）被裁掉，或是印得太小。本工具產生的圖白底已經包含規定要留的空白，請不要沿著條的邊緣再裁一次。另外最細的線建議至少 0.3 mm 寬，要印刷請下載 SVG 向量檔，它帶有實際的毫米尺寸。' },
  { q: '為什麼 PNG 拉進 Word 之後就掃不到了？', a: 'PNG 檔不會記錄該印多大，所以在文件軟體裡隨手縮放就會把條壓得太細。需要精確尺寸時請下載 SVG，它的寬高是以毫米標示的，置入排版軟體時就是標準大小。' },
  { q: '支援電子發票的載具條碼嗎？', a: '不支援。電子發票有法定的專用格式與版本規範，不在本工具範圍內。本工具提供的是通用的一維條碼：Code 128、EAN-13、EAN-8、UPC-A、Code 39 與 ITF-14。' },
]

const steps = [
  '選擇條碼類型（不確定就先用 Code 128；商品零售的號碼，13 位選 EAN-13，12 位選 UPC-A）',
  '輸入內容，預覽會即時更新，檢查碼與錯誤提示也會同步顯示',
  '下載 PNG 直接使用，或下載 SVG 向量檔送印刷',
]

useSeoHead({
  title: '條碼產生器｜EAN-13、Code 128 商品條碼線上免費製作',
  description: '免費線上一維條碼產生器，支援 EAN-13 商品條碼與 Code 128 等格式：輸入編號即時產生條碼，瀏覽器內生成、不傳雲端，自動計算檢查碼，免費下載高解析 PNG 與 SVG 向量檔，適合商品包裝印刷與標籤管理。',
  path: '/barcode',
  appName: '條碼產生器',
  appType: 'WebApplication',
  // 圖上的字在 scripts/brand/cards.mjs（og-barcode.png）：替代文字以大標開頭，寫著橫幅、每個小標籤、圖角標籤與條碼底下的數字
  ogImage: {
    path: '/og-barcode.png', width: 1200, height: 630,
    alt: '條碼產生器：EAN-13、Code 128 線上製作，自動算檢查碼、可下載 SVG、免費。右邊是標著「EAN-13」的條碼，底下的數字是 4710088331236',
  },
  breadcrumbs: [
    { name: '首頁', url: `${site.url}/` },
    { name: '條碼產生器', url: `${site.url}/barcode/` },
  ],
})
// 看得到的導覽路徑（2026-11 改版）：口袋工具 › 本站首頁 › 這一頁
const crumbs = [
  { label: '口袋工具', href: publisher.url },
  { label: site.name, to: '/' },
  { label: '條碼產生器' },
]
</script>

<template>
  <div>
    <ToolZone lead="Code 128、EAN-13 等 6 種格式，自動計算檢查碼" art="tool-barcode-160.webp" deco="deco-books-240.webp" :crumbs="crumbs" crumbs-label="導覽路徑">
      <template #title>條碼產生器（EAN-13、Code 128）</template>
      <BarcodeTool />
    </ToolZone>
    <div class="max-w-screen-lg mx-auto px-4"><AdSlot slot-id="barcode-below-tool" /></div>

    <article class="max-w-[720px] mx-auto px-4 mt-10" data-test="doc">
      <p class="zone-label !text-muted !text-base !font-700"><span class="icon-badge-sm bg-pop-sun text-[#8a5a00]"><span class="i-lucide-book-open" aria-hidden="true" /></span>使用說明</p>
      <!-- 原本在標題下的兩句說明，移到文章開頭，一個字都不刪 -->
      <p class="text-lg text-ink font-600 leading-relaxed" data-test="doc-lead">
        免費線上製作一維條碼，支援 Code 128、EAN-13、EAN-8、UPC-A、Code 39、ITF-14。
        瀏覽器內即時生成、不傳雲端，自動計算檢查碼，下載可直接印刷的 PNG 與 SVG 向量檔。
      </p>

      <h2 class="text-2xl font-800 text-ink mt-8">一維條碼與 QR Code（二維條碼）差在哪？</h2>
      <p class="text-ink/80 font-600 mt-3 leading-relaxed">
        <strong class="text-ink">一維條碼</strong>就是商品包裝上那種直條條碼，由粗細不同的直條組成，只存得下十幾到二十幾位數字或英數，
        用途是對應一組商品或零件編號，品名與價格要靠店家的系統查。常見格式有 EAN-13、EAN-8、UPC-A、Code 128、Code 39 與 ITF-14。
      </p>
      <p class="text-ink/80 font-600 mt-3 leading-relaxed">
        <strong class="text-ink">QR Code（二維條碼）</strong>是由小方塊排成的方形圖案，可直接存放網址、文字、WiFi 密碼與聯絡資訊，
        掃描後不必查店家的系統就能取得完整內容，能放的內容多得多，也比較耐髒。
      </p>
      <p class="text-ink/80 font-600 mt-3 leading-relaxed">
        要做的是商品包裝、庫存標籤、圖書編號那種直條條碼，就用本頁的條碼產生器；
        要做掃碼開網頁、加 LINE、連 WiFi 的方形圖，請改用<RouterLink to="/" class="text-link underline font-700">免費 QR Code 產生器</RouterLink>或<RouterLink
          to="/url/" class="text-link underline font-700">網址 QR Code 產生器</RouterLink>。
      </p>
      <p class="text-ink/80 font-600 mt-3 leading-relaxed">
        一次要做很多張，例如整份財產清冊或一整批店內碼，請用<RouterLink to="/batch/" class="text-link underline font-700">批次產生條碼</RouterLink>：
        從 Excel 貼上編號或設定連號，EAN-13 的檢查碼每一筆都會自動算好，打包成 ZIP 下載。
      </p>

      <h3 class="text-xl font-700 text-ink mt-8">六種格式怎麼選</h3>
      <ul class="list-disc pl-5 mt-3 space-y-1 text-ink/80 font-600 leading-relaxed">
        <li><strong class="text-ink">Code 128</strong>：物流、倉儲與內部管理最通用，可放英文、數字與符號，同樣的內容印出來最短。不確定用哪個就選這個。</li>
        <li><strong class="text-ink">EAN-13</strong>：國際商品條碼，零售結帳用的就是它。13 位數字，最後一位是檢查碼，由前面的數字算出來，用來抓打錯的號碼。</li>
        <li><strong class="text-ink">EAN-8</strong>：EAN-13 的短版，給印刷面積太小的小包裝商品用。</li>
        <li><strong class="text-ink">UPC-A</strong>：北美零售商品用的 12 位條碼，商品要賣到美國這類市場、手上是連檢查碼共 12 位的 UPC-A 號碼時選這個。</li>
        <li><strong class="text-ink">Code 39</strong>：最老的英數條碼，老舊設備相容性最好，但比較寬：以本站做出來的圖來說，10 個大寫英文字母比 Code 128 寬約三成，10 個數字大約是兩倍寬。</li>
        <li><strong class="text-ink">ITF-14</strong>：外箱與瓦楞紙箱用，條粗、可遠距離掃，並帶規定要有的外框粗線（bearer bar）。</li>
      </ul>

      <h3 class="text-xl font-700 text-ink mt-8">使用步驟</h3>
      <ol class="doc-steps text-ink/85 font-600">
        <li v-for="(s, i) in steps" :key="i">
          <span class="step-no">{{ i + 1 }}</span>
          <span>{{ s }}</span>
        </li>
      </ol>

      <h3 class="text-xl font-700 text-ink mt-8">常見問題</h3>
      <div class="doc-faq text-ink/85 font-600">
        <details v-for="(f, i) in faqs" :key="i">
          <summary>{{ f.q }}<span class="i-lucide-chevron-down faq-chevron" aria-hidden="true" /></summary>
          <p>{{ f.a }}</p>
        </details>
      </div>
    </article>
  </div>
</template>
