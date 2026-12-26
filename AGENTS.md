# AGENTS.md

這份是 `qrcode-studio` 的開發指引，Claude Code 與 Codex 共用（`CLAUDE.md` 只引用這份）。

> **本專案屬於口袋工具 workspace**（本機在 `../../`）。在 workspace 裡工作時，開工前先讀根目錄的 `AGENTS.md`：跨專案規則、網域與轉址、搬站流程、專案清單都在那裡。Claude Code 會自動載入它；Codex 請自己讀。

**不可違反**

- push `main` 即觸發 Cloudflare Workers Builds 部署，不要手動 `wrangler deploy`
- `wrangler.jsonc` 的 `name` 必須是 `qrcode-studio`（線上 Worker 名）
- 子路徑相關設定（base、routes、assets 目錄、`_headers`、`404.html`）改動前，先讀本檔的子路徑章節與 workspace 的 `docs/runbooks/subpath-migration.md`
- `/scan/` 的解碼器 WASM 一律自架，不得改回第三方 CDN；`zxing-wasm` 必須精確鎖版（見「圖片解碼」章節）
- 新增或移除路由時，要同步更新 `scripts/seo/audit.mjs` 的 `EXPECTED_PATHS`，否則 build 會擋下來
- 2026-12 網址整理拿掉的網址（英文版 `/en/` 三頁、`/faq/`、`/guide/` 與七篇教學）維持回 HTTP 404：不加回路由與預渲染、不轉址、不用 noindex。
  要加回來之前先讀 `docs/i18n.md`、`docs/guides.md`，並把 `scripts/seo/audit.mjs` 的 `REMOVED_PATHS` 一起改（見「只有繁中」）

**細節在本 repo 的 `docs/`**，這份只留規則與指路：部署沿革、子路徑規則的原因與本機驗證 `deploy.md`、圖片解碼 `scan.md`、
靜區 `quiet-zone.md`、批次產生與標籤紙 `batch.md`、英文版拿掉之後留下什麼 `i18n.md`、工具區、說明與用字 `ui.md`、v-html 與教學拿掉的紀錄 `guides.md`、
產品名、站徽與分享圖 `brand/README.md`、SEO 檢核與標題改動紀錄 `seo-checklist.md`。從這份搬過去的規則全文放在各檔的
「AGENTS.md 的硬規則」（`ui.md` 整份都是），和這份一樣不可違反，改到相關的東西前先讀。

## 這個 repo 是什麼

**QR Code 製造機**（英文 QR Code Maker，2026-09-26 前叫 QR Code Studio），正式網址 `https://www.pocketool.app/qrcode-studio/`。在瀏覽器內產生
網址 / WiFi / 電子名片 / Email 等類型的 QR Code，可自訂顏色、漸層、LOGO 與容錯等級，
下載 PNG / SVG / JPG。Vue 3 + Vite + vite-ssg + UnoCSS（圖示用建置時打包的 Lucide），
每條路由都預渲染成靜態 HTML。網站上只有繁中（2026-12 拿掉英文版、常見問題頁與教學，見「只有繁中」）。

它屬於 `pocketool.app` 站群，hub 是
`https://www.pocketool.app`（repo `pocket-tool-blog`，workspace 內在 `../pocket-tool-blog`），
本站已從子網域搬到 hub 的子路徑（搬站背景見 `docs/deploy.md`）。

套件管理用 **npm**。

## 常用指令

```bash
npm run dev         # 本機開發，網址會帶 /qrcode-studio/ 前綴
npm run build       # 測試 → vite-ssg build → 舊版 Safari 檢查 → SEO 稽核（見下方「把關」）
npm run preview     # 預覽 build 結果
npm run test        # vitest
npm run seo:audit   # 稽核 dist/qrcode-studio
npm run deploy      # 緊急備用：rm -rf dist && build && wrangler deploy

# 只有要重新產生 /scan/ 的黃金測試圖時才跑（產物已進版控）
node scripts/fixtures/gen-scan-fixtures.mjs
```

Node 版本照 `.nvmrc`（22），但測試在 Node 25 也要過：`test/setup/web-storage.ts` 換上 happy-dom 的 Web Storage，
「內容不寫進儲存空間」的測試靠它才驗得到東西（原因見檔頭），不要拿掉。

## 部署

**Cloudflare Workers Static Assets**（設定見 `wrangler.jsonc`，Worker 名 `qrcode-studio`），
走 **Cloudflare Workers Builds**：後台接 Git，push 到 `main` 就自動建置並部署。
這個 Cloudflare 帳號底下**沒有任何 Pages 專案**，站群全部是 Worker。

repo 內**沒有** GitHub Actions（移除經過見 `docs/deploy.md`）。

**把關綁在 npm 生命週期上**，不是後台欄位：Workers Builds 只吃一條建置命令，所以用
`prebuild`（跑測試）與 `postbuild`（跑舊版 Safari 檢查與 SEO 稽核）掛在 `build` 上。任一步失敗就中止，
部署不會發生。

`scripts/old-safari-check.mjs` 擋兩種 Safari 16.3 以前不認得的寫法：往回看的正規式 `(?<=…)`、`(?<!…)`（整個檔讀不進去，
頁面按什麼都沒反應），和用 `<` `>` `=` 寫範圍的 `@media`（那一段版面整個不套用，`vite.config.ts` 的 `cssTarget` 不讓 Vite 縮寫成這樣）。

## 子路徑部署：四個不可改動點

站台掛在 hub 網域的子路徑底下，以下幾件事互相牽動，改錯不會有錯誤訊息，只會靜默壞掉。
這一節與下面兩節每一條的原因見 `docs/deploy.md`「AGENTS.md 的硬規則：子路徑」，改之前先讀。

- **`wrangler.jsonc` 的 `name` 維持 `qrcode-studio`**，必須與後台 Worker 名一致。
  本機 `npm run deploy` 會照這裡的名字建 Worker，名字不符就會另開一個空 Worker 並把 route 搶走。
- **`assets.directory` 維持 `./dist`**，不要改成 `./dist/qrcode-studio`。
- **`html_handling` 用 `force-trailing-slash`**。
- **第一條 route 必須是尾萬用 `www.pocketool.app/qrcode-studio*`**。精確寫法會讓
  `/qrcode-studio?utm_source=x` 落到 hub 回 404。

**舊子網域 `qrcode-studio.pocketool.app` 的 Custom Domain 刻意不寫進 `routes` 陣列。**

## 資產根目錄（`./dist`）要放的東西

`build.outDir` 在 `dist/qrcode-studio`，但有些東西 Cloudflare **只認資產根目錄那一份**：

- **`dist/404.html`**：根目錄沒有的話，`/qrcode-studio-foo` 這種前綴路徑會回**空 body**。
  由 `scripts/gen-sitemap.mjs` 從 `dist/qrcode-studio/404.html` 複製一份過去。
- `_headers` 本站沒有用到。若日後要加，同樣只有 `dist/_headers` 會被當設定檔解析，且規則路徑要自己帶 `/qrcode-studio` 前綴。

## 子路徑前綴的事實來源只有三處

其餘一律推導，不要在別的地方硬編：

1. `vite.config.ts` 的 `base` 與 `build.outDir`
2. `src/main.ts` 的 router base（`base: import.meta.env.BASE_URL`），漏了會白畫面。
   `src/router.ts` 內的 `path` 一律不加前綴。
3. `scripts/gen-sitemap.mjs` 的 `BASE` 與 `dist`

`src/config/site.ts` 的 `url` 是 canonical / og:url / JSON-LD 的來源，**無尾斜線**
（`useSeoHead.ts` 會自己補）。CI 刻意不再用 `SITE_URL` 環境變數覆蓋 sitemap 的 BASE，
避免出現第二個事實來源。

## 圖片解碼（`/scan/`）的四條規則

解碼用 `zxing-wasm`，以 WebAssembly 在使用者的瀏覽器內執行。以下四件事改錯都不會
有錯誤訊息，只會安靜地壞掉或把使用者的圖片內容送到不該去的地方。做法、原因與測試見 `docs/scan.md`。

- **WASM 自架，且與 JS 同版。** 不用套件預設的 `locateFile`（會去 `fastly.jsdelivr` 抓檔）；`package.json` 精確鎖版（不用 `^`），
  測試與稽核對帳 WASM 雜湊，混版就會紅。
- **只用 `zxing-wasm/reader`，而且只能動態 import。** `/scan` 這條 route 本身也必須是 `() => import(...)`。稽核會驗 entry chunk 裡
  沒有 `zxing`。
- **一律先解成 `ImageData` 再交給解碼器。** zxing-wasm 內建的影像解碼器**讀不懂 WebP**，所以走 `createImageBitmap` → canvas → `ImageData`。
- **圖片與解碼內容只能留在記憶體。** 不得寫入網址（query／hash）、Cookie、
  localStorage、sessionStorage、IndexedDB、Cache Storage，也不得進 GA 事件。
  「用這個內容再做一張」用 `src/utils/scan-handoff.ts` 的模組層級變數交棒，取用一次就清掉。
  解碼結果一律以文字節點渲染，**不得用 `v-html` 或 `innerHTML`**：那是別人做的 QR，
  內容完全不可信。`src/scan-gates.test.ts` 會掃原始碼擋下這些出口。

黃金解碼測試的圖（`test/fixtures/scan/`）離線產生，**不得從網路抓來路不明的測試圖**。
新增 `zxing-wasm` 版本時要一起更新 repo 根目錄的 `NOTICE.md`（記哪些見 `docs/scan.md`「授權」）。

## 存圖：每次重新畫，存完看圖還在不在

瀏覽器會把已經畫好的畫布收掉，整塊變透明，不丟錯誤也不通知（WebKit 的畫圖行程死掉時就是這樣）；重新畫一塊是好的。

- 要存成檔案或複製的點陣圖，一律經過 `src/utils/drawn-canvas.ts` 的 `saveDrawn`：當場新開一塊畫，存完再看是不是空的，空了重畫一次，
  還是空的就不給檔案、說明原因。**不要拿畫面上的預覽去存。** 批次 PNG 在 `batch-export.ts` 照同一條規則。瀏覽器不給讀像素時看不出來，照舊給檔案。
- iPhone 的複製要在點擊當下同步呼叫 `clipboard.write`，圖用 Promise 交進去；不要先 `await` 再呼叫。
- 動到下載、複製、預覽時，build 後另跑 `node tests/e2e/blank-image-page.mjs`。

## 下載檔的四周留白（靜區）

四邊至少 4 個模組：margin 由 `src/pure/qrGeometry.ts` 依模組數算（套件的 `margin` 是像素，不要寫死），外部寬高等於
「圖片大小」，放不下就擋。改 qr-code-styling、尺寸、留白或下載格式時，`qrGeometry.test.ts` 與 `qr-quiet-zone.test.ts`
都要綠。細節見 `docs/quiet-zone.md`。

## 批次產生（`/batch/`）

編碼器與批次邏輯不進 entry chunk、清單只在記憶體、GA 只送三個字面值、單次上限要先實測；印成標籤紙的毫米數字只在 `paper.ts`、
`@page` 只在列印區顯示時才加（跟著紙張換 A4 或 Letter）、不產生 PDF：規則、測試與實機驗收清單見 `docs/batch.md`。

## 只有繁中（2026-12 網址整理）

英文版（`/en/`、`/en/batch/`、`/en/barcode/`）、常見問題（`/faq/`）與教學（`/guide/` 與七篇文章）在 2026-12 拿掉，
這些網址由 `dist/404.html` 回 HTTP 404，前端路由也落到 404 頁。做了什麼、留下什麼、要加回來怎麼做見 `docs/i18n.md` 與 `docs/guides.md`。

- **每一頁只有指向自己的一條 `zh-Hant-TW` hreflang**，`<html lang>` 是 `zh-Hant-TW`；頁首沒有語言切換，頁尾沒有語系列。
- **語系的程式骨架照留**：`useLocale()` 一律回繁中（沒有路由帶 `meta.locale`）。條碼與批次元件裡的英文字典、Letter 標籤紙與英寸換算沒有拆，
  只在動態載入的 chunk 裡、沒有頁面用到；`seo:audit` 驗它們不進 entry chunk。
- **首頁的常見問題**收了原本 `/faq/` 裡的幾題操作說明；類型頁的通用問題指到首頁，不再另開常見問題頁。
- `seo:audit` 驗：`REMOVED_PATHS` 每一條都沒有預渲染、sitemap 的網址集合、每一頁的站內連結與圖片在 dist 裡都找得到檔案、沒有連到 `/en/`。

## 頁尾（站群共用）

- 頁尾是口袋工具站群共用的 `src/shared/pocketool-footer/`（互連列、字標與網站資訊、版權句、最後一行的經營者署名；本站不傳 `languages`，沒有語系列），
  從口袋工具的正本同步過來，**不要在這裡改**：檔頭寫著版本，改了會跟其他站對不上。
- 本站自己的東西（站內連結、回報問題、隱私那一行、DENSO WAVE 商標聲明）放在它的預設 slot，
  `DefaultLayout.vue` 依語系傳 `locale`（`FOOTER_LOCALE`）。連回口袋工具、版權句與署名只由共用部分畫，slot 裡不要再放第二份。
- 顏色與字型在 `src/styles/pocketool-footer.css`（`--ptf-*` 對到本站色票）；頁尾的字一律 16px 以上，任何寬度每個連結都至少 44px 高。
- 本站專屬區的欄在 768px 以下收合（`FootFold.vue`，標題裡放按鈕，至少 44px 高）：預渲染一律展開，
  掛載後才依寬度收起；「回報問題」與隱私那一行放在收合區外面，一直看得到（細節見 `docs/ui.md`）。
- `seo:audit` 對每一個有 `<footer>` 的 HTML 跑同步來的 `pocketoolFooterProblems`（`languages` 給空陣列：出現語系列就紅）；`src/pocketool-footer.test.ts` 鎖互連列、`aria-current` 與本站專屬區的連結。

## v-html 的富文字連結要自己補前綴

`src/config/qr-types.ts` 的 `body` 用 `v-html` 塞進 DOM，**既不經 Vite base 也不經 vue-router**。
這類 sink 都套用 `src/utils/with-base.ts` 的 `withBase()`，新增同型的 `v-html` 出口時記得一起套。
模板內的站內連結一律用 `RouterLink`，不要用原生 `<a href="/...">`。`seo:audit` 逐頁驗 dist 內所有 `href="/..."` 與 `src="/..."` 都以 `/qrcode-studio/` 開頭。

全文與教學拿掉的紀錄見 `docs/guides.md`。

## 工具區與說明文章

工具頁分成上下兩塊（工具區與說明文章），一眼要分得出哪裡是應用程式、哪裡是說明。下面各條的全文（class 名、樣式、例子與測試）見 `docs/ui.md`「工具區與說明文章」。

- **工具區**（`src/components/ToolZone.vue`）直接放在 `<main>` 底下：**不要包進有寬度上限的容器，也不要改用 `100vw`**。
- **卡片一律細框**（2026-11 改版）：工具卡 `card`、小卡 `sticker`、文章卡 `.doc-card`，不要再加粗黑框或硬陰影；裝飾插圖 `alt=""`、不取代 Lucide 圖示。
- **副標只留一行**（30 字以內）。SEO 內文可以移出工具區；**h1／h2／h3 大綱與每頁獨有的資訊不刪**，只有跨段重複的套話可以刪
  （2026-11 刪了首頁與類型頁的開頭引言，`/url/` 照留）；`seo:audit` 對帳留下來的關鍵句。
- 區塊標示用 `.zone-label` 段落，**不是標題**：各頁的 h1／h2／h3 大綱不因為分區而改變。
- `main.css` 開頭的框線 reset 不要拿掉；`html`、`body` 的 `overflow-x` 用 `clip`，**不要改回 `hidden`**（`src/styles/main-css.test.ts` 鎖著）。
- **收進欄名旁的「?」**（`src/components/HelpTip.vue`）：只收「長、而且不看也能把欄位填完」的說明；
  錯誤、條件式提醒、填寫規則、列印尺寸、掃描的警告與指引**一律看得到**。`src/helpNotes.test.ts` 兩個方向都鎖。
  欄位用 `aria-describedby` 指到說明框，「?」不放進 legend 或 `<label>`，只有圖示的按鈕補 sr-only 文字（細節見 `docs/ui.md`）。
- **內容不完整或放不進去就停下來說明**，不產生掃了會錯的 QR Code；掃描結果放不進本站表單時不給「用這個內容再做一張」（`docs/scan.md`、`docs/ui.md`）。
- **掃描結果的警告只給認不出類型的內容**：認得出類型的改成一句中性說明，認不出的照舊警告，不要放寬（`ScanResultView.test.ts` 兩邊都鎖）。
- **隱私只說一次**：工具卡頂部一行（`PrivacyNote.vue`），預覽框與標題上不要再加「不傳雲端」貼紙（頁尾那行保留）。
- **圖示：不用 emoji**：圖示一律用 Lucide 的 `i-lucide-<名稱>`，`presetIcons` **不得設 `cdn`、不得開 `autoInstall`**；
  圖示一律 `aria-hidden="true"`；標題（h1／h2／h3）裡不放圖示或 emoji（`src/no-emoji.test.ts` 與 `seo:audit` 擋）。

## 用字：白話優先

站長的要求是減少使用者的學習負擔（#7）。下面各條的例子、詞表與例外見 `docs/ui.md`「用字：白話優先」。

- **白話在前，原詞放括號**：先寫使用者聽得懂的說法；要讓人對得上外面看到的名稱時，原詞放括號或收進「?」。
- **使用者在別處真的會看到的名稱照寫，每頁第一次出現就白話解釋**。
- **只有工程師懂的詞，工具區不用**。台灣用語：「半角」一律寫「半形」。
- **欄名改了，提到它的地方一起改**。
- **不跟著文案改的**：網址、下拉選單與勾選框的 `value`、類型頁、首頁、`/scan/`、`/barcode/` 的 meta description 與 `seo:audit` 對帳的關鍵句。
  title 與 H1 要改時另外處理：改之前把改前的 title 與 28 天基線記進 `docs/seo-checklist.md` 的「標題改動紀錄」。
- **關於頁的授權段落與隱私權頁準確性優先**：原詞保留，只在前面補白話。
- `src/plain-words.test.ts` 擋工程師用語，要再擋新的詞，加在那裡。

## 產品名與站徽

2026-09-26 由 QR Code Studio 改名為 QR Code 製造機。**只換顯示的名字**：網址 slug、Worker 名、GA 的 `content_group`
都還是 `qrcode-studio`，不要跟著改。下面各條的全文（欄位、稽核項目、分享圖的寫法）見 `docs/brand/README.md`「AGENTS.md 的硬規則」。

- **唯一開關是 `src/config/site.ts`**：頁面與元件一律用 `site.name`、`site.nameEn`，不要寫死（`src/brand.test.ts` 擋）。
- **舊名只出現在兩處**：JSON-LD `WebSite.alternateName`（跟英文名一起）與關於頁更新紀錄的「原名」。
- `seo:audit` 的 `PRODUCT_NAME` 刻意再寫一次、不從 `site.ts` 推導，改名時兩邊一起改。
- **商標聲明**：頁尾與關於頁的「商標」一節都要有 DENSO WAVE 的註冊商標聲明（`site.trademark`）。
- **站徽與分享圖**：正本在 `scripts/brand/`，`node scripts/brand/render.mjs` 產生到 `public/`（產物進版控，不進 build）；
  manifest 圖示的 any 與 maskable 各兩張，不合寫成 `any maskable`。
- **分享圖上的字**在 `scripts/brand/cards.mjs`：有專屬分享圖的頁 title 改說法時，分享圖跟著改字、重跑 `render.mjs`，
  替代文字照圖上的字寫。圖上的字不寫數量。
- 頁首站徽在模板裡用 `import.meta.env.BASE_URL` 組網址；`manifest.webmanifest` 裡的路徑一律寫相對路徑。
- **JSON-LD 的 `Organization` 是出品方口袋工具，不是本產品。** 每個 Organization 節點都用站群共用的 `@id`（`site.ts` 的 `publisher.id`），
  `App.vue` 每頁一份完整節點、`publisher` 只放參照，logo 用 hub 的品牌圖網址，不要換成本產品的站徽。
  稽核與測試的 `ORG_ID`／`ORG_LOGO` 刻意再寫一次，要改 `@id` 或 logo 時三處一起改（原則上不改）。

## 整頁載入沿用預渲染的 DOM（hydrate）

`src/main.ts` 在 SSR 時把 routePath 記在 `<html data-ssg-route>`，client 比對網址，同一頁才 hydrate，404.html 這類
拿別頁 HTML 回應的照舊整頁重畫（原因與比對規則見 `src/utils/hydration.ts`）。三條規則：

- 瀏覽器才有的狀態（localStorage、navigator、`route.query`、`/scan/` 的交棒、`Date.now()`、`Math.random()`）
  不得在 setup 或 template 直接讀，一律在 `onMounted` 之後。
- 下拉選單、radio、checkbox 的選取狀態用 `v-model`，不用 `:value`／`:checked`：hydrate 不改 `<select>` 的 value 與
  checked，`<select :value>` 會停在第一個選項，Firefox 重新整理還會把上一次的選擇還原到欄位上。
- `vite.config.ts` 的 `ssgOptions.formatting` 維持 `'none'`：`'minify'` 削掉文字節點頭尾的空白，每頁都 text mismatch。

`src/hydration.test.ts` 逐頁 hydrate 驗沒有 mismatch、表單狀態對得上；`seo:audit` 驗每頁 `data-ssg-route` 跟檔案路徑
一致、每個下拉選單恰好一個 `selected`。

## GA 只在正式主機載入

`index.html` 的 GA 是一段 inline script：`location.hostname` 等於 `www.pocketool.app` 才建立 `gtag`、送 `config`
（`content_group: 'qrcode-studio'`）並插入 `gtag.js`；localhost、`vite dev`／`preview`、`wrangler dev`、workers.dev
連 `googletagmanager.com` 都不請求。**不要改回寫死的 `<script src="…gtag/js">`**：本機跑的是同一份產物，
開發與驗收的造訪會混進正式報表。404 頁由同一份 `index.html` 預渲染，不必另寫一份。

- `src/analytics.test.ts` 換上假的 location、window、document，在各主機名上跑原始碼那段；`seo:audit` 對產物
  （build 會壓縮改寫這段）逐頁做同樣的事，含 404.html
- 程式裡要送自訂事件時，先確認 `window.gtag` 存在；非正式主機上它是 `undefined`
- **GA 會自己記外連點擊（含中鍵）與檔案下載**，不用我們寫程式。用使用者的內容做成的連結一律標 `data-private-link`
  （`src/utils/private-links.ts` 讓統計程式收不到那一下，瀏覽器照常打開），連結上不要掛 `@click`，也不要改用 `window.open`。
  單元測試在 build 前都會跑；動到掃描結果、下載或 GA 設定時，build 後另跑 `node tests/e2e/private-content-page.mjs`（用真的 gtag.js，統計的請求在本機攔下）；
  動到輸入欄位、index.html 或 main.ts 時另跑 `node tests/e2e/early-input-page.mjs`（程式接手前打的字要留著，瀏覽器填回來的舊內容要清掉）
- 瀏覽器驗收（本機或正式站）一律用 `page.route` 擋掉 GA 與廣告請求，要驗 GA 行為就攔截後回 204

## robots.txt 與 ads.txt 由 hub 提供

子路徑下爬蟲只讀根網域的 `/robots.txt`，AdSense 也只讀根網域的 `/ads.txt`，
所以本 repo 不放這兩個檔，統一由 hub（`../pocket-tool-blog/public/`）提供。
新增路由後要記得去 hub 確認 sitemap 那行還在。

本站目前暫時不載入廣告程式（`adsbygoogle.js`），頁面也沒有 `google-adsense-account` meta；要加其中任何一個之前先問站長。

## 改動 base 相關設定後的本機驗證

重新 build 後檢查 `dist` 結構與站內連結前綴，再用 `wrangler dev` 打四種網址；指令與預期回應見 `docs/deploy.md`。
**wrangler dev 在啟動時建好資產清單**，build 之後一定要重啟再驗。
