# 圖片解碼（`/scan/`）

`AGENTS.md` 的「圖片解碼（`/scan/`）的四條規則」留規則的重點，這份放做法、原因與測試。

## AGENTS.md 的硬規則

2026-10-15 從 `AGENTS.md` 逐字搬來（#24：`AGENTS.md` 精簡到 20 KB 以下，免得超過 Codex 串接指令的上限）。
`AGENTS.md` 只留摘要與指路，這幾條和它一樣不可違反。

解碼用 `zxing-wasm`，以 WebAssembly 在使用者的瀏覽器內執行。以下四件事改錯都不會
有錯誤訊息，只會安靜地壞掉或把使用者的圖片內容送到不該去的地方。

- **WASM 自架，且與 JS 同版。** 套件預設的 `locateFile` 會去 `fastly.jsdelivr` 抓檔，
  那會讓「圖片不離開瀏覽器」多一個第三方依賴。做法是 `import ... from
  'zxing-wasm/reader/zxing_reader.wasm?url'` 讓 Vite 收成本站資產，再用
  `prepareZXingModule({ overrides: { locateFile } })` 覆寫。`package.json` 精確鎖版
  （不用 `^`），測試以套件 export 的 `ZXING_WASM_SHA256` 對帳 `node_modules` 那一份，
  稽核再比對 `dist` 那一份，混版就會紅。
- **只用 `zxing-wasm/reader`，而且只能動態 import。** `zxing-wasm` 與 `/full`、`/writer`
  會多帶編碼器進來。靜態 import 會把解碼器拖進 entry chunk，變成全站每一頁都付這個
  成本；`/scan` 這條 route 本身也必須是 `() => import(...)`。稽核會驗 entry chunk 裡
  沒有 `zxing`。
- **一律先解成 `ImageData` 再交給解碼器。** zxing-wasm 內建的影像解碼器讀得懂 PNG 與
  JPEG，但**讀不懂 WebP**（會回一筆空結果，看起來就像「這張圖沒有條碼」）。所以走
  `createImageBitmap` → canvas → `ImageData`，三種容器共用一條路；順便在配置 canvas
  之前就能擋掉解壓縮炸彈。
- **圖片與解碼內容只能留在記憶體。** 不得寫入網址（query／hash）、Cookie、
  localStorage、sessionStorage、IndexedDB、Cache Storage，也不得進 GA 事件。
  「用這個內容再做一張」用 `src/utils/scan-handoff.ts` 的模組層級變數交棒，取用一次就清掉。
  解碼結果一律以文字節點渲染，**不得用 `v-html` 或 `innerHTML`**：那是別人做的 QR，
  內容完全不可信。`src/scan-gates.test.ts` 會掃原始碼擋下這些出口。

### 「用這個內容再做一張」：放得進去才給

認得出類型，跟本站的表單放得進去，是兩件事。`parseScanPayload` 照樣標類型，但再做一張會少掉或改掉東西時，`data` 是 null：
畫面顯示完整原文與複製鈕，不給「用這個內容再做一張」，改成一句說明（`ScanResultView.vue` 的 `keepNote`）。

- 判斷原則是「不確定就不交棒」：不認得的欄位、重複的欄位、規格沒有的跳脫、沒有好好結束、單行輸入框放不下的換行，都算放不進去。
  不把 `SAE`、`WPA2-EAP` 當成 `WPA`，也不把 `sms:` 改寫成 `SMSTO:`（兩種格式在不同手機上的反應沒有保證一樣）。
- 電子名片的電話分類（手機、公司）表單沒有欄位，所以帶 `TYPE=CELL` 的卡片也不交棒；`TYPE=VOICE`、`TYPE=INTERNET` 是規格的預設值，拿掉沒有差別才放行。
  顯示名稱（`FN`）跟姓、名組不回同一個名字時不交棒，不替人改名（只有 `FN`、或只有公司名的卡片也算）。
- 最後一關 `handoffSafe` 拿產生器自己的函式再做一次，做不出來就不交棒。產生器與掃描器用同一份規則，表單加欄位時兩邊一起變。
- `WIFI:` 開頭、卻沒有網路名稱的，**看得出是人寫給人看的**（例如店家自己打的「WiFi: Cafe123 / 密碼: 88888888」）才當一般文字，
  `data` 就是原文，可以再做一張；看不出來的照舊當成寫壞的碼，`data` 是 null（例如 `WIFI:SSID:Home;PASS:12345678;;`、`WIFI: Office,abcd1234`）。條件在 `handwritten`。
  `MATMSG:` 沒有收件者的一律當成寫壞的碼：沒有人會手寫這種開頭。
  放寬之前先拿一批寫壞的碼用新舊兩版各跑一次：原本會提醒、改完不提醒的要是 0。
- 日後加欄位或類型，`buildX.test.ts` 與 `parseScanPayload.test.ts` 的期望值要手寫（照 RFC 或實際看到的寫法），不要從本站自己的函式推回來。

### Code 39 照條碼上實際的字讀

解碼器的 `Code39` 會連擴充模式（Full ASCII）一起猜，把 $ / + % 加英文字母合成一個字，電子發票的手機條碼 `/E7E6888` 會讀成 `%7E6888`。
條碼上沒有記號說是哪一種，所以 `READER_FORMATS` 用 `Code39Std`，結果是條碼上實際的字。整串都符合擴充模式的寫法時，
`src/pure/code39.ts` 算出那種讀法，結果卡在下面另外寫一行，不自己換掉；手機條碼（/ 加 7 碼）不寫。

### 黃金解碼測試

黃金解碼測試（`src/utils/zxing-reader.test.ts`）用的圖固定在 `test/fixtures/scan/`，
由 `scripts/fixtures/gen-scan-fixtures.mjs` 以同版 zxing-wasm writer 離線產生，
**不得從網路抓來路不明的測試圖**。測試期間會把 `fetch` 換成會拋錯的版本，
確保解碼真的沒有連網。

### 授權（`NOTICE.md`）

新增 `zxing-wasm` 版本時要一起更新 repo 根目錄的 `NOTICE.md`：那份記的是上游四份授權
（zxing-cpp 與 ZXingWasm.cpp 的 Apache-2.0、zint 的 BSD-3-Clause、zxing-wasm 自有碼的 MIT）
與實際安裝的版本、WASM 雜湊、zxing-cpp commit，站上的對應說明在 `/about/`。
