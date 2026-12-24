<script setup lang="ts">
import { useSeoHead } from '@/composables/useSeoHead'
import { site, publisher, author, repoUrl } from '@/config/site'

const changelog = [
  { date: '2026 年 5 月', text: 'QR Code 產生器上線，支援網址、WiFi、電子名片、純文字、Email、電話、簡訊 7 種類型，並寫了第一批教學文章。' },
  { date: '2026 年 9 月 7 日', text: '從 qrcode-studio.pocketool.app 搬到口袋工具主網域 www.pocketool.app/qrcode-studio/，舊網址自動轉過來。' },
  { date: '2026 年 9 月 13 日', text: '新增一維條碼產生器：EAN-13、EAN-8、Code 128、Code 39、ITF-14，自動計算檢查碼。' },
  { date: '2026 年 9 月 20 日', text: '新增 QR Code 掃描器：把截圖或圖檔丟進來，在瀏覽器內解碼。' },
  { date: '2026 年 9 月 21 日', text: '修正中文、emoji 內容產生的 QR Code 掃出來是亂碼的問題，之前做好、內容含中文或 emoji 的 QR Code 請重新產生一張替換；教學文章全面改寫並新增教學總覽。' },
  { date: '2026 年 9 月 26 日', text: '工具區與下方說明分開，長說明收進欄名旁的「?」，畫面上的 emoji 換成圖示；修正透明背景下載 JPG 會變成黑底的問題。' },
  { date: '2026 年 9 月 26 日', text: `改名為 ${site.name}（原名 ${site.formerNames[0]}），網址不變；換上新的站徽，並補上手機加入主畫面用的圖示。` },
  { date: '2026 年 9 月 30 日', text: '全站用字改得更白話：欄位名稱、選項與說明少用專有名詞，需要對照的原詞放在括號裡；「預覽與下載」旁新增 PNG、SVG、JPG 怎麼選的說明。' },
  { date: '2026 年 10 月 13 日', text: '新增批次產生：從 Excel 貼上清單、每行一筆或設定連號，一次做成很多張 QR Code 或條碼，下載 ZIP，或直接排在鶴屋、龍德常見型號的 A4 標籤紙上列印。' },
  { date: '2026 年 10 月 14 日', text: `新增英文版（${site.nameEn}）：先做 QR Code 產生器、批次產生與條碼產生器，英文版的批次可以印在美國 Letter 標籤紙上；頁首多了語言切換。` },
  { date: '2026 年 11 月 5 日', text: '改版成口袋工具家族的樣子：頁首加上「批次」與回口袋工具的連結，標題區與說明文章配上插圖，工具卡改成細框，PNG 下載鈕放大成主按鈕，英文版一起換；各頁的標題與搜尋結果說明也重新整理。' },
  { date: '2026 年 11 月 5 日', text: '手機版下方的說明變短：卡片改成兩、三欄的小卡，首頁教學先列三篇、其他收進「展開」，批次頁的標籤紙型號與對位說明收起來（選了印標籤紙會自動打開），頁尾的連結欄改成點標題展開。' },
  { date: '2026 年 12 月', text: '網址整理：拿掉英文版、常見問題頁與教學文章，頁首的語言切換一起拿掉；常用的幾題操作說明（動態 QR Code、使用次數、四周留白、掃不到的原因）搬到首頁的常見問題。' },
  { date: '2026 年 12 月', text: '條碼產生器與批次產生新增 UPC-A：北美零售商品用的 12 位條碼，檢查碼自動算好；選錯類型或少了開頭的 0 時會提醒。EAN-13、EAN-8 下載的圖改成標準的條高與數字排法，原本偏矮。' },
]

useSeoHead({
  title: `關於 ${site.name}｜口袋工具`,
  description: `認識 ${site.name}：卡斯伯為口袋工具打造的免費 QR Code 產生器、掃描器與條碼產生器，也能貼上 Excel 清單批次產生。不傳雲端、沒有浮水印，印出去不會過期。看為什麼做、怎麼運作與更新紀錄。`,
  path: '/about',
  kind: 'page',
  pageType: 'AboutPage',
  breadcrumbs: [
    { name: '首頁', url: `${site.url}/` },
    { name: `關於 ${site.name}`, url: `${site.url}/about/` },
  ],
})
</script>
<template>
  <article class="max-w-screen-md mx-auto px-4 py-10 text-muted leading-7 [&_a]:(text-link underline font-700) [&_h2]:(text-lg font-700 text-ink mt-8) [&_p]:mt-3">
    <h1 class="text-2xl font-700 text-ink">關於 {{ site.name }}</h1>
    <p>
      {{ site.name }}（英文名 {{ site.nameEn }}）是一組免費的 QR Code 與條碼工具，屬於<a :href="publisher.url">口袋工具 Pocketool</a>：<a :href="author.url">{{ author.name }}</a>（六角學院共同創辦人、軟體工程師與講師）打造的免費線上工具集，每個工具都以「免費、開箱即用、尊重隱私」為原則設計，由{{ author.name }}持續維護。所有 QR Code 與條碼都在你的瀏覽器內產生與解讀，不會上傳至雲端儲存空間，也沒有浮水印。
    </p>

    <h2>為什麼做這個工具</h2>
    <p>
      搜尋「QR Code 產生器」會找到很多服務，但不少產生的是<strong class="text-ink">動態 QR Code</strong>：圖裡存的其實是服務商的轉址網址，試用期結束、方案到期或服務關閉，印在名片與包裝上的 QR Code 就跟著失效；也常見把 SVG 下載或去浮水印鎖在付費方案裡。{{ site.name }}只做<strong class="text-ink">靜態 QR Code</strong>：你的內容直接存在圖裡，不經過任何轉址，印出去之後不會因為哪個服務停掉而失效。
    </p>

    <h2>每個工具怎麼運作</h2>
    <ul class="list-disc pl-5 mt-3 space-y-2">
      <li><RouterLink to="/">QR Code 產生器</RouterLink>：用公開原始碼的 qr-code-styling 套件（MIT License）在你的瀏覽器裡畫出來。每種類型都用手機相機認得的標準格式，例如 WiFi 用 <code>WIFI:</code>、電子名片用 vCard 3.0、Email 用寄信連結 <code>mailto:</code>、簡訊用 <code>SMSTO:</code>。中文與 emoji 以通行的 UTF-8 編碼。</li>
      <li><RouterLink to="/barcode/">條碼產生器</RouterLink>：在你的瀏覽器裡把號碼編成條碼、畫成圖，號碼不會送到其他公司的條碼產生服務。會依國際條碼組織 GS1 的規則自動計算 EAN-13、EAN-8、UPC-A、ITF-14 的檢查碼（最後一位，用來抓打錯的號碼），SVG 檔帶有毫米尺寸，置入排版軟體就是標準大小。</li>
      <li><RouterLink to="/scan/">QR Code 掃描器</RouterLink>：用 zxing-wasm 在你的瀏覽器裡讀取（解碼）截圖或圖檔。讀出來的結果先以純文字顯示，不會自動開啟連結，避免掃到偽造網址時被直接帶走。</li>
      <li><RouterLink to="/batch/">批次產生 QR Code 與條碼</RouterLink>：把貼上的清單或連號逐列檢查後，在你的瀏覽器裡一張一張做成圖片，打包成 ZIP 直接下載。QR Code 用公開原始碼的 qrcode-generator 套件（MIT License）編碼，條碼跟條碼產生器用同一套編碼程式，一樣在瀏覽器裡完成。</li>
    </ul>
    <p>
      常見問題整理在<RouterLink to="/">免費 QR Code 產生器</RouterLink>頁面下方，資料怎麼處理寫在<RouterLink to="/privacy/">隱私權政策</RouterLink>。
    </p>

    <h2>開放原始碼與第三方授權</h2>
    <p><RouterLink to="/scan/">QR Code 掃描器</RouterLink>的圖片讀取由 <a href="https://github.com/Sec-ant/zxing-wasm" target="_blank" rel="noopener">zxing-wasm</a> 提供，以 WebAssembly 形式在你的瀏覽器內執行，WASM 檔由本站自行提供，不向其他公司的伺服器下載（第三方 CDN）。</p>
    <p>zxing-wasm 由多個來源的程式碼組成，各自適用不同授權：</p>
    <ul class="mt-2 list-disc pl-5">
      <li><a href="https://github.com/zxing-cpp/zxing-cpp" target="_blank" rel="noopener">zxing-cpp</a>：<a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noopener">Apache License, Version 2.0</a></li>
      <li>zxing-wasm 的 C++ 繫結層 <code>ZXingWasm.cpp</code>：Apache License, Version 2.0</li>
      <li><a href="https://sourceforge.net/projects/zint/" target="_blank" rel="noopener">zint</a>：BSD-3-Clause License</li>
      <li>zxing-wasm 自有的程式碼：MIT License（Copyright © 2023 Ze-Zheng Wu）</li>
    </ul>
    <p>批次產生的 QR Code 由 <a href="https://github.com/kazuhikoarase/qrcode-generator" target="_blank" rel="noopener">qrcode-generator</a>（MIT License，Copyright © 2009 Kazuhiko Arase）編碼，同樣在你的瀏覽器內執行。</p>
    <p>介面上的圖示來自 <a href="https://lucide.dev/" target="_blank" rel="noopener">Lucide</a>（ISC License，其中由 Feather 衍生的部分圖示為 MIT License），在建置時打包進本站的樣式檔，瀏覽器不會向第三方取圖。</p>
    <p>本站<RouterLink to="/barcode/">條碼產生器</RouterLink>產生條碼的程式（編碼器）就在本站的原始碼裡，不使用上述任何第三方編碼器。完整版本、雜湊與授權出處記在 GitHub 上的 <a :href="`${repoUrl}/blob/main/NOTICE.md`" target="_blank" rel="noopener"><code>NOTICE.md</code></a>。</p>

    <h2>商標</h2>
    <p data-test="trademark-about">{{ site.trademark }}本站是獨立製作的免費工具，與 DENSO WAVE 沒有合作或隸屬關係。</p>

    <h2>更新紀錄</h2>
    <ul class="mt-3 space-y-2 list-none p-0">
      <li v-for="(c, i) in changelog" :key="i" class="flex gap-3">
        <span class="shrink-0 font-700 text-ink w-32">{{ c.date }}</span>
        <span>{{ c.text }}</span>
      </li>
    </ul>

    <h2>聯絡我們</h2>
    <p>
      發現掃不到的 QR Code、錯字或任何問題，歡迎透過口袋工具的<a :href="publisher.contactUrl">聯絡我們</a>頁面告訴我們；熟悉 GitHub 的話，也可以直接在 <a :href="`${repoUrl}/issues`" target="_blank" rel="noopener">GitHub Issues</a> 回報。想看看口袋工具還有哪些工具，請到<a :href="publisher.toolsUrl">所有工具</a>。
    </p>
  </article>
</template>
