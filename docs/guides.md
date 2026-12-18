# v-html 富文字（教學與常見問題頁 2026-12 拿掉）

## 現況（2026-12 網址整理）

教學（`/guide/` 與七篇文章）與常見問題頁（`/faq/`）在 v1.15.0 拿掉：路由、預渲染、sitemap 與站內連結都沒有了，
這些網址由 `dist/404.html` 回 HTTP 404，前端路由也落到 404 頁（`src/router.test.ts`、`scripts/seo/audit.mjs` 的 `REMOVED_PATHS` 驗）。

拿掉的檔案：`src/pages/FaqPage.vue`、`GuideIndexPage.vue`、`GuidePage.vue`，`src/content/`（教學的中繼資料、本文、分享圖與測試），
`scripts/figures/`（示意圖與批次頁截圖的產生腳本），`public/guides/`、`public/og-guide*.png`、`public/img/guide-*-160.webp`；
`qr-types.ts` 的 `guides` 欄位、首頁的教學卡與類型頁的「延伸閱讀」也拿掉了。sitemap 不再寫 `<lastmod>`（原本只有教學有可靠的更新日）。

`/faq/` 裡幾題操作說明（動態 QR Code、數量與使用次數、四周空白、掃不到的原因）搬到首頁的常見問題，類型頁的通用問題指到首頁。

要加回教學：從 v1.14.1 的 tag 還原上面的檔案，`scripts/seo/audit.mjs` 的 `REMOVED_PATHS` 拿掉對應的網址、`EXPECTED_PATHS` 加回去，
並把 Article、`<lastmod>` 的檢查加回來。下面「v-html 的富文字連結要自己補前綴」仍然有效（`qr-types.ts` 的 `body` 還在用），
教學的部分是拿掉之前的做法，留著當參考。

## v-html 的富文字連結要自己補前綴

`src/config/qr-types.ts` 的 `body` 是原生 `<a href="/...">`、`<img src="/...">`，用 `v-html` 塞進 DOM，
**既不經 Vite base 也不經 vue-router**，在子路徑下會連到 hub 的 404。這類 sink（現在是 `SeoContent.vue`）都套用
`src/utils/with-base.ts` 的 `withBase()`，它同時補 `href` 與 `src`。新增同型的 `v-html` 出口時記得一起套。

（拿掉之前）教學的中繼資料（標題、日期、分組）在 `src/content/guides.ts`，會進 entry chunk；本文在
`guide-bodies.ts`，只有動態載入的文章頁會用到，不要把本文搬回 `guides.ts`。文章裡的示意圖
由 `scripts/figures/gen-guide-figures.mjs` 產生到 `public/guides/`（產物進版控），圖裡的版本與
模組數要和文章寫的一致。〈Excel 怎麼做 QR Code 與條碼〉的兩張批次頁截圖由 `scripts/figures/batch-screenshots.mjs` 產生
（合成清冊、視窗與裁切見 `docs/batch.md`，本 repo 不裝 Playwright，不進 build）。
`published` 是 git 歷史上的首次上線日，不要改；`updated` 只在實質改寫時更新，
sitemap 的 `<lastmod>` 與 `article:modified_time` 都從它來。

模板內的站內連結一律用 `RouterLink`，不要用原生 `<a href="/...">`。

`npm run seo:audit` 有一條逐頁斷言會擋下漏補的情況：dist 內所有 `href="/..."` 與 `src="/..."`
必須以 `/qrcode-studio/` 開頭。期望前綴由 sitemap 的第一條 `<loc>` 推導，
讓 `gen-sitemap.mjs` 與 `site.ts` 兩個獨立來源互相對帳。
