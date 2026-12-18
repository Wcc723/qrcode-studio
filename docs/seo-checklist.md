# SEO 上線檢核清單：QR Code 製造機

> 網址：`https://www.pocketool.app/qrcode-studio/`　·　產生日期：2026-06-01，2026-09 更新
> 2026-09 由子網域 `qrcode-studio.pocketool.app` 搬到 www 主網域子路徑，舊網址以 Cloudflare Bulk Redirect 301 過來。
> 標記：✅ 完成　❌ 未完成　⚠️ 需手動（外部平台 / 待補資產，無法由程式驗證）

## A. 技術基礎（程式可驗：`npm run seo:audit`，2026-09-30 共 711 項，由 `postbuild` 綁在每次 `npm run build` 之後自動跑）

- [x] ✅ robots.txt 由 hub 的 `https://www.pocketool.app/robots.txt` 統一提供（子路徑下的 robots.txt 爬蟲不會讀），本 repo 不再放 `public/robots.txt`
- [x] ✅ sitemap.xml 存在，涵蓋所有公開路由（2026-12 網址整理後 13 條：首頁、七個類型頁、`/scan/`、`/barcode/`、`/batch/`、`/about/`、`/privacy/`；loc 全為 `https://www.pocketool.app/qrcode-studio/...`，build 時自動產生並排除 404，不寫 `<lastmod>`）
- [x] ✅ 2026-12 拿掉的網址（`/en/`、`/en/batch/`、`/en/barcode/`、`/faq/`、`/guide/` 與七篇教學）沒有預渲染、線上回 HTTP 404，不轉址、不用 noindex；站內沒有連過去的連結（audit 的 `REMOVED_PATHS` 與逐頁站內連結檢查）
- [x] ✅ hreflang：每頁只有指向自己的一條 zh-Hant-TW（2026-12 拿掉英文版之後沒有成對的頁；audit 逐頁斷言，見 AGENTS.md「只有繁中」）
- [x] ✅ 每頁 canonical 值帶正確子路徑前綴（audit 逐頁斷言，非只檢查標籤存在）
- [x] ✅ 每頁內鏈皆帶 `/qrcode-studio/` 前綴（audit 逐頁斷言，擋住 v-html 富文字繞過 Vite base 的漏網之魚）
- [x] ✅ 每頁有唯一 `<title>`（非空、跨頁不重複）
- [x] ✅ 每頁有唯一 `<meta name="description">`
- [x] ✅ 每頁有 `<link rel="canonical">`（帶尾斜線、無 query）
- [x] ✅ noindex 掃描乾淨（僅 404 頁有 `noindex, follow`，公開頁皆無）
- [x] ✅ Open Graph（og:title/description/url/type/site_name/locale）與 Twitter 卡（card/title/description）
- [x] ✅ **og:image / twitter:image**：`public/og-default-2.png`（1200×630，1.9.5 起；舊的 `og-default.png` 留著）已就位，`site.ogImage` 已啟用；各頁的專屬分享圖見 `scripts/brand/cards.mjs`
- [x] ✅ JSON-LD：每頁 SoftwareApplication（QR 工具頁）/ WebApplication（`/scan/` 掃描器、`/barcode/` 條碼產生器）+ BreadcrumbList（2026-12 教學拿掉後沒有 Article）；全站一份 Organization（App.vue），用 pocketool.app 各站共用的 `@id`（`https://www.pocketool.app/#organization`），各頁 publisher 指向它（audit 逐頁斷言 @id、name、url、logo）
- [x] ✅ JSON-LD 與畫面文字一致（2026-09-29 全站逐頁抽查）：工具名稱、免費（price 0）、出品方名稱都在畫面上看得到（文章標題、作者與日期是當時教學文的檢查，教學 2026-12 拿掉）
- [x] ✅ 隱私權政策頁存在（`/privacy`；AdSlot 目前停用，仍預留）

## B. 一次性決策（人工確認）

- [x] ✅ 正式網址已拍板：`https://www.pocketool.app/qrcode-studio/`（舊 `qrcode-studio.pocketool.app` 以 Cloudflare Bulk Redirect 301 過來）
- [x] ✅ 子路徑前綴只存在於三處：`vite.config.ts` 的 `base` 與 `build.outDir`、`src/main.ts` 的 router base、`scripts/gen-sitemap.mjs` 的 `BASE`／`dist`。頁面層與 `src/router.ts` 一律不得硬編前綴；CI 也不再用 `SITE_URL` 覆蓋
- [x] ✅ www / 非 www：本站已掛在 `www.pocketool.app` 底下，apex `pocketool.app` 由 zone 層級的 Single Redirect 301 到 www，本站不需另外處理
- [x] ✅ Cloudflare `html_handling: "force-trailing-slash"` 與 canonical 的尾斜線寫法一致
- [x] ✅ 預設分享圖 `public/og-default-2.png`（1200×630，糖果風；1.9.5 起，`cards.mjs` 的 `fallback` 卡）已就位，`site.ogImage` 已設定，og:image / twitter:image 皆輸出（Organization.logo 用 hub 的品牌圖，不是這張）。

## C. 外部平台操作（⚠️ 無法自動化，逐項手動完成）

- [x] ✅ Google Search Console：本站涵蓋於 domain property `sc-domain:pocketool.app`，**不需**另建 property，也**不要**用「網址變更」工具（同一個 domain property 內的 host 變更不適用該工具）
- [ ] ⚠️ GSC：在 `sc-domain:pocketool.app` 提交 `https://www.pocketool.app/qrcode-studio/sitemap.xml`。**等它顯示成功之後**，才移除舊的 `https://qrcode-studio.pocketool.app/sitemap.xml` 提交紀錄
- [ ] ⚠️ GSC：對首頁與各類型核心頁（/wifi/、/url/、/vcard/…）做 URL Inspection → 要求建立索引
- [ ] ⚠️ GA4：2026-09-17 起本站改送站群共用 property（量測 ID `G-4FJ6KE3R2V`，`content_group: 'qrcode-studio'`），舊 property `G-WX9VS8GGBZ` 只留歷史。共用 property 的資料串流網址是 `https://www.pocketool.app`；所有以 hostname 或 page_path 為條件的關鍵事件／目標對象／自訂定義都要改用 `content_group`（`page_path` 由 `/wifi/` 變成 `/qrcode-studio/wifi/`，GA4 不會警告，只會比對到零列）
- [x] ✅ GA4 只在 `www.pocketool.app` 載入（2026-09-30）：`index.html` 的 inline script 先看 `location.hostname` 才建立 gtag、送 config、插入 gtag.js；localhost、`vite dev`／`preview`、`wrangler dev`、workers.dev 一律不載入。404 頁由同一份 index.html 預渲染，不另寫。`src/analytics.test.ts` 在各主機名上跑原始碼那段，`seo:audit` 逐頁（含 404.html）把壓縮後的那段換上假的 location、window、document 實際跑一次。本機要驗 www 的行為時，用 Playwright route 把 www 網址對到本機 build，GA 相關請求一律攔截回 204，不要真的送出
- [ ] ⚠️ Bing Webmaster Tools：驗證 + 提交 sitemap（可從 GSC 匯入）
- [ ] ⚠️ 外部入口：個人站 / GitHub README / 社群至少放一條連結指向本站（避免孤島）
- [ ] ⚠️ （若日後啟用 AdSense）隱私權政策頁內容齊備、符合 Google 廣告政策

## D. 標題改動紀錄（改後四週回顧用）

改 title 之前先記下改前的基線，改後窗口從上線隔天起算滿 28 天；GSC 有 2 到 3 天延遲，最早在上線日加 31 天後查。
用同一種查詢比：`sc-domain:pocketool.app`、`page` 維度、同一個網址（含舊子網域）、`dataState=all`。
基線幾乎都是 0 的頁，比的是四件事：有沒有編入索引、有沒有開始出現曝光與排名、查詢字有沒有落在這一頁、
搜尋結果顯示的標題有沒有被改寫。曝光累積到至少 100 次才開始談點閱率。

| 改動日 | 網址 | 改前 title | 改後 title | H1 | 改前 28 天（09-02 到 09-29） | 索引狀態（09-30） |
|---|---|---|---|---|---|---|
| 2026-09-30 | `/barcode/` | 一維條碼產生器｜EAN-13、Code 128 商品條碼線上免費製作 | 條碼產生器｜EAN-13、Code 128 商品條碼線上免費製作 | 一維條碼產生器（EAN-13、Code 128）改成條碼產生器（EAN-13、Code 128） | 曝光 0、點擊 0 | 已編入索引（最後檢索 09-13） |
| 2026-09-30 | `/scan/` | QR Code 掃描器｜上傳圖片或貼上截圖，線上解碼 QR 與條碼 | QR Code 掃描器｜上傳圖片或截圖，線上讀取 QR 與條碼 | QR Code 掃描器：用圖片或截圖解碼，改成「讀取」 | 曝光 0、點擊 0 | 已找到，尚未建立索引 |

兩頁跟全站用字白話化（#7）一起上線：2026-09-30 部署成功（commit f3d8fba，台灣時間 16:39），線上已驗過新 title 與 H1。
改後窗口是 10-01 到 10-28，最早 10-31 查。

og:title、twitter:title 跟 title 一起改；meta description 沒有改。`seo:audit` 鎖著這兩頁的 title、og:title、twitter:title 與 H1。

分享圖與替代文字在 v1.6.0 上線後另外重畫（2026-09-30 commit，上線日以部署成功那天為準）：`/barcode/` 的大標
「一維條碼產生器」改成「條碼產生器」，`/scan/` 的橫幅「上傳圖片或貼上截圖就能解碼」改成「上傳圖片或截圖就能讀取」、
小標籤「一維條碼」改成「條碼」，og:image:alt、twitter:image:alt 照圖上的字改。分享圖網址沒變：這兩頁幾乎沒有
從社群分享進來的紀錄，下一次分享就會抓到新圖，所以不換檔名；已經被平台快取過的連結可能還是舊圖，
Facebook 與 LINE 都沒有能保證換圖的重抓工具（原因與換檔名的做法見 `docs/brand/README.md`）。
分享圖不影響搜尋結果顯示的標題，上面的四週比較照原本的改動日算。
`seo:audit` 從這次起拿 `scripts/brand/cards.mjs` 對帳：站台根目錄的 og:image 要是其中一張，替代文字要寫著圖上的大標，
這兩頁的替代文字以大標開頭、有橫幅那句，大標也要在 title 裡。

2026-11-05 用 agy 重新檢視全站 title 與 description（Google 自動完成核對選字、重抓競品頁、對照本站事實後定稿），改了下面七頁的 title。
v1.12.0 跟全站改版一起上線：2026-11-05 部署成功（commit dacf53d，台灣時間 12:07），線上已驗過七頁的新 title。改後窗口是 11-06 到 12-03，最早 12-06 查。基線是 Google 2026-10-06 到 11-04（30 天）與 Bing 10-02、10-09、10-16 三個週桶，索引狀態是 11-05 的網址檢查。

| 改動日 | 網址 | 改前 title | 改後 title | H1 | 改前基線 | 索引狀態（11-05） |
|---|---|---|---|---|---|---|
| 2026-11-05 | `/` | 免費 QR Code 產生器｜可加 LOGO、下載 SVG，不傳雲端 | 免費 QR Code 產生器｜線上製作可加 LOGO、下載 SVG 向量檔 | 不變 | Google 0；Bing 見 workspace 研究筆記 | 已編入索引（最後檢索 11-04） |
| 2026-11-05 | `/scan/` | QR Code 掃描器｜上傳圖片或截圖，線上讀取 QR 與條碼 | QR Code 掃描器｜上傳圖片或截圖，線上讀取 QR Code 與條碼 | 不變 | Google 1 曝光（名次 163）；Bing 見 workspace 研究筆記 | 已編入索引（最後檢索 11-03） |
| 2026-11-05 | `/text/` | 文字 QR Code 產生器｜任意文字轉 QR Code（免費線上） | 純文字 QR Code 產生器｜文字轉 QR Code，掃描直接顯示文字（免費） | 不變（純文字 QR Code 產生器） | 0 | 已編入索引（最後檢索 10-26） |
| 2026-11-05 | `/faq/` | QR Code 產生器常見問題｜QR Code 製造機 | QR Code 產生器常見問題：會過期嗎？商用與印刷說明｜QR Code 製造機 | 不變 | 0 | 已找到，尚未建立索引（從未檢索） |
| 2026-11-05 | `/guide/` | QR Code 教學總覽｜QR Code 製造機 | QR Code 教學總覽：印刷尺寸、容錯與加 LOGO、電腦掃描｜QR Code 製造機 | 不變 | 0 | 已編入索引（最後檢索 10-27） |
| 2026-11-05 | `/en/` | Free QR Code Generator: Add a Logo, Download SVG or PNG | Free QR Code Generator with Logo: Download SVG or PNG | 不變 | 0 | 已編入索引（最後檢索 10-15） |
| 2026-11-05 | `/en/barcode/` | Barcode Generator: Free Code 128, EAN-13 and ITF-14 Barcodes | Free Barcode Generator: Code 128, EAN-13, Download SVG or PNG | 不變 | 0 | Google 不知道這個網址 |

分享圖不用重畫：七頁的大標（站台預設圖以外）都還在新 title 裡，`seo:audit` 照舊對帳。`/scan/`、`/en/`、`/en/barcode/` 的 title 鎖、
`/faq/`、`/guide/` 的品牌後綴檢查，期望值一起改成新 title。基線幾乎都是 0，四週後比的是上面那四件事；`/scan/` 與首頁再看 Bing 曝光。
2026-12 網址整理拿掉了 `/faq/`、`/guide/`、`/en/`、`/en/barcode/`，表裡這四列只留作紀錄，不再回顧；它們的 title 檢查也跟著從 `seo:audit` 拿掉。

同一天另外上線 v1.13.0（手機版說明文章與頁尾變短）：首頁與 `/url/` 以外六個類型頁的說明文章刪了開頭重複的引言
（類型頁的引言就是 meta description，`<head>` 照留），手機卡片改緊湊、批次頁標籤紙說明與頁尾連結欄收進 `<details>`。
title、description、h1／h2／h3 都沒動；12-06 回顧時這幾頁的變化要把這件事一起算進去。

### description 改動

`docs/ui.md` 寫的「類型頁的 meta description 不跟著文案改」管的是用字白話化時不要順手動；為了搜尋結果刻意改 description 時，
照 title 的做法記在這裡，四週後回顧。

| 改動日 | 網址 | 改前 description | 改後 description | 四週後比的東西 |
|---|---|---|---|---|
| 2026-10-26 | `/url/` | 免費線上把網址轉成 QR Code，瀏覽器內即時生成、不傳雲端，可自訂顏色與加入 LOGO，免費下載 PNG 與 SVG 向量檔，永久有效不會過期。（74 字） | 貼上官網、表單或活動頁的連結，馬上轉成手機一掃就開的 QR Code：網址直接存在圖裡、不經過轉址，永久有效不會過期。免費、無浮水印，可自訂顏色、加入 LOGO，下載 PNG、JPG 或 SVG 向量檔；瀏覽器內即時生成、不傳雲端。（116 字） | Bing 上 `/url/` 的點擊率 |

title 與 H1 沒有改。這句同時是說明文章的第一段，og:description、twitter:description 與 JSON-LD 的 description 一起變（#25）。
改前基線是 Bing 10-02、10-09、10-16 三個週桶的曝光與點擊，數字記在 workspace 的研究筆記。
改後窗口從上線隔天起算滿 28 天，用同樣的週桶比；曝光一樣要累積到至少 100 次才談點閱率。

2026-11-05 同一輪也改了下面這些頁的 description（改前改後全文見那次 commit 的 diff）。多數原本只有 60 到 70 個全形字，補到 85 到 100 字，
重點放在前 80 字；類型頁的 description 同時是說明文章第一段，og、twitter 與 JSON-LD 的 description 一起變。

- 類型頁：`/wifi/`、`/vcard/`、`/text/`、`/email/`、`/phone/`、`/sms/`（`/url/` 不動：全站唯一有穩定點擊的頁，上面那次改動還在四週回顧中）
- 工具頁：`/`（`site.ts` 的 `description`）、`/scan/`、`/barcode/`、`/batch/`、`/en/barcode/`、`/en/batch/`
- 教學與其他：`/guide/` 與七篇教學、`/faq/`（拿掉題數：站群規則不寫數量，`count` 一起刪；這些頁與 `/en/barcode/`、`/en/batch/` 在 2026-12 拿掉了）

改後窗口與比法同上；這些頁除了 `/barcode/`、`/scan/` 在 Bing 有少量曝光（數字記在 workspace 的研究筆記），都沒有基線，比的是有沒有開始出現曝光。

---

### 觀念提醒
- GA / AdSense **不是**加速收錄的管道。真正讓站被收錄的是 **sitemap + GSC 提交 + 可爬的 HTML + 內外鏈**。
- 新站「收不到」最常見原因是被 `noindex`、`robots.txt Disallow` 擋住，或頁面是孤島。A 區與內部連結已顧好。
- 2026 現況：FAQ rich results 已於 2026-05-07 下架，本站已移除 FAQPage schema；FAQ 文字內容保留於首頁與各類型頁（利於 UX 與長尾；`/faq/` 2026-12 拿掉，幾題操作說明搬到首頁）。

### 重跑檢核
```bash
npm run build && npm run seo:audit
```
