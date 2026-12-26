# 批次產生（`/batch/`）

`AGENTS.md` 留規則的指路，這份放規則本身與測試。

貼上 Excel、每行一筆或連號，一次做成很多張 QR Code 或一維條碼，打包成 ZIP。清單常是財產清冊、會員編號與表單網址，
以下幾件事改錯都不會有錯誤訊息：

- **編碼器與批次邏輯不進 entry chunk。** 路由是 `() => import(...)`；QR 用 `qrcode-generator`（dependency、精確鎖版，
  版本要跟 qr-code-styling 帶的同一份），只在 `src/pure/batch/qrMatrix.ts` import。`seo:audit` 驗 entry chunk 沒有
  QR 與條碼編碼器、ZIP、逐列檢查與 GA 事件的記號。
- **清單與產物只在記憶體。** 不寫網址、Cookie、localStorage、sessionStorage、IndexedDB；ZIP 在瀏覽器裡組好（`src/pure/batch/zip.ts`，
  零相依 STORE、UTF-8 檔名）直接下載。GA 只在 `src/utils/batch-analytics.ts` 送 `batch_download`：筆數級距、碼制、格式三個字面值。
  貼上的內容一律文字節點，預覽用 Vue 直接畫 `<svg>`，不用 `v-html`。`src/batch-gates.test.ts` 掃原始碼；隱私權頁「批次產生」那段跟著改。
- **PNG 匯出的每一條失敗路徑都要 reject**（`src/utils/batch-export.ts`）：toBlob 回 null、讀 Blob 失敗（記憶體不足）都丟
  `BatchExportError`，畫面顯示原因、下載鈕恢復可按；等背景編碼時也聽取消，瀏覽器遲遲不交回圖片，按「取消」照樣馬上停。
  每一張編碼完都看畫布是不是空了，空了就換一塊重畫一次，還是空的也丟 `BatchExportError`，不給裝著空白圖的 ZIP（見 `src/utils/drawn-canvas.ts`）。
  少一條，畫面就會一直停在「正在產生」（`batch-export.test.ts`、`BatchTool.test.ts`）。
- **單次上限 `BATCH_MAX_ROWS`**（`src/pure/batch/rows.ts`，註解有實測數字）。要調高或加更大的圖片大小，先在 Chromium 與 WebKit
  實測 2,000 張 PNG 的時間與 ZIP 大小。
- **選錯欄沒有錯誤訊息，只會整批印出內容不對的碼**（`src/pure/batch/columns.ts`）：
  - 值真的是網址的欄優先。編號不比分數高低：先列出每一欄可不可能是這一列的編號（`idColumns`），只有一欄說得通才自動選，
    兩欄以上回 -1，畫面請使用者選，不能下載。**不默默用第一欄，也不默默挑看起來比較像的。**
    「學號、座位」「財產編號、型號」光看值分不出來；認得的欄名（學號、財編、工單）才直接選。
  - 第一列只要有一格是網址就是資料；拿不準時也當成資料：多做一張「欄名」在前 3 筆看得到，少做一張看不出來。
    從底下的值推出來的欄名（`sure: false`），畫面寫出那一列沒有做成碼，旁邊放「這一列也要做」。
  - 中英並列的欄名（`bilingualHeader`）在中英交界切開，兩半分開認。只在其他規則都看不出來時才用，原本認得的不受影響：
    兩欄以上要全部符合才當成欄名（「學號 Student ID、姓名 Name」），畫面照樣寫出沒有做成碼：認得的格數佔第一列有填字的一半以上；
    其中至少兩格，往下看那一欄有填字的格子，像欄名的不到一半、中英並列的也不到一半；這幾格至少有一格的中文或英文只會是欄名。
    大標題底下的不找，免得連大標題一起少做。
    前面的規則都沒認出來時，只有一欄的就先做成碼，畫面問「是欄名嗎」（`index: -1, sure: false`）：「編號 No.」底下是「A區/3F/14」多半是欄名，
    「日期 Date」底下是「樓層 3F、第1站」就是一格一張的標示，光看字分不出來。兩半認不得（「場次 Session」），但底下有填字的格子裡，中英並列的不到兩成，也問。
    整份都是中英並列、第一格又認不得的（「拿鐵 Latte、美式 Americano」）不問。**不要為了少問，把一欄的直接當成欄名：少做一張看不出來。**
    兩欄以上認出欄名之後，選欄也跟著看欄名：「學號 Student ID、姓名 Name」直接用學號那一欄，不再請使用者選。
    跟只寫中文的「學號、姓名」一樣，畫面寫出用了哪一欄。
  - 使用者說第一列是欄名，指的是當時那一列（`src/pure/batch/saidHeader.ts` 的 `SaidHeader`）。之後在框裡改字：
    - 那一列離開第一列（刪掉、上面多插一列），頂上來的一筆照樣做成碼；它再回到第一列，照舊當欄名。
    - 改了欄名的字，跟勾的時候的欄名比，還有連續兩個字一樣，就是同一列，記的字跟著改（其中一邊只剩一個字時，另一邊有那個字就算）。那一列在底下時改字也一樣。
    - 第一列換成完全不同的字，分不出是新的欄名還是一筆資料，照樣做成碼，畫面問「是欄名嗎」。換成網址就是資料，不問。
      換成程式本來就認得的欄名（「品名」「門市」），跟新貼的清單一樣當成欄名，寫出沒有做成碼。
    - 底下有一筆跟欄名同字、對著別的第一列說過不是欄名，或同一份文字出現過兩次再復原，那一列離開再回來時分不出來，也用問的。
    - 整份換掉：第一列一樣的照舊，網址欄多了、少了或換了位置才重新判斷；新的一份裡完全沒有那一列，就忘掉。
    只要第一列變過、還是當成欄名，都一定寫出沒有做成碼，不能默默少做；反過來，可能是欄名卻做成碼的，要問，不能默默多做。
    說過不是欄名、第一列換成另一個可能是欄名的，也重新問。
  - 使用者自己選過欄，再貼下一份（`useBatch.ts` 的 `carryOver`）：兩份都有欄名時跟著欄名，那個欄名不在新的一份裡就重新判斷；
    沒有欄名時，欄數一樣、同一個位置放的還是同一種東西，就用同一欄。畫面寫「照你上次選的第幾欄」。網址欄多了、少了或換了位置（欄名也一起換的，照欄名找），或其他情況，都重新判斷。
    在框裡改字（打字、刪除、貼在中間）、欄數沒變時，選過的欄不動；復原、重做回到哪一份文字，就用那時候選的欄。
    由輸入框的 `beforeinput` 判斷，不比對前後的文字。
  - 用第幾欄、欄名、前 3 個值寫在張數下面，下載鈕與列印鈕上面也有（`usedColumn`，只列會做成碼的列；對位測試頁不寫）。
  - 「檢查結果」一律列出：貼了幾列、會做幾張（有問題的列還擋著時寫「目前可以做」）、少做的原因，前 3 筆「檔名 → 掃出來的內容」，內容像名稱或混了別種東西時的提醒。
  - 常見表格與答案在 `test/fixtures/batch/tables.json`（300 份，繁中與英文）：`columns.test.ts` 驗選欄，`readback.test.ts` 每一列做成碼再讀回來。
    編號清單在 `id-columns.json`（500 份：沒有欄名 300 份、欄名是簡稱或少見寫法 200 份），由沒看過這支程式的人出題，只有選對或停下來問才算過。
    改選欄規則時，拿一批自己沒看過的清單，跟線上那一版各跑一次：線上選對、新版選錯又沒停下來問的，要是 0。
    答案照使用者要的標，改規則時不要改答案去配合程式；遇到選錯的表就加一題。
    瀏覽器裡走一遍用 `tests/e2e/batch-columns-page.mjs`：同一頁連續貼，下載 ZIP 拆開，每一張讀回來比對。
- **Code 39 的 $ / + % 後面緊接英文字母時擋下，建議 Code 128。** 標準模式照字面讀，擴充模式（Full ASCII）合成一個字
  （`112/A01` 讀成 `112!01`），條碼上沒有記號說是哪一種，所以不保證讀得回原樣。後面接數字、空白、其他符號或結尾的照做。
  例外是電子發票的手機條碼（/ 加 7 碼，`/E7E6888`）：規定用 Code 39，店家照字面讀，照做。
  判斷在 `src/pure/validateBarcode.ts`（`code39Pair`），條碼產生器與批次共用；`readback.test.ts` 把符號後面接 43 個字的組合全部讀回來，
  擋下的剛好就是會變的那些。
- **太長的內容不能切短**：條碼的輸入框不設 `maxlength`，瀏覽器會默默切掉貼上的字，照樣做出內容不完整的條碼。由檢查擋下，寫出超過幾個字。
- **靜區與畫法**：見 `docs/quiet-zone.md` 的「批次產生」。PNG 的畫法（`src/pure/raster.ts`）與條碼產生器的單張下載共用。
  `src/pure/batch/readback.test.ts` 把每種碼制的 SVG 與 PNG 用自架的 zxing-wasm 讀回來，改編碼、留白或畫法時要綠。

## 印成 A4 標籤紙

批次頁的第二種輸出（「輸出方式」選「印成 A4 標籤紙」）：清單排在台灣常見的 A4 標籤紙上，用瀏覽器列印。
只做 `@page` 加 `window.print()`，**不產生 PDF 檔，不引入 PDF 或截圖轉檔的套件**（使用者要 PDF 就在列印視窗另存）。
以下幾件事改錯都不會有錯誤訊息，只會印歪、印到紙邊外，或印出掃不到的標籤：

- **毫米數字只在 `src/pure/batch/paper.ts`**：紙張、印表機印不到的紙邊（5 mm）、每格內距、字級、一維條碼與 QR Code 的最小尺寸、
  位移範圍、校正尺、對位測試頁。元件用常數與 `mm()` 組 CSS，不寫 `12mm`、`mm(12)` 這種字面值；畫面上的說明（提醒、批次頁的說明與常見問題、
  校正尺的「5 公分」）也從常數帶出，例如 `PRINTER_EDGE_RANGE`、`BARCODE_WARN_X_MM`、`CALIBRATION_MM / 10`。
  `src/batch-gates.test.ts` 兩種都掃：CSS 的字面值，以及標籤元件、`useBatchLabels.ts`、`BatchPage.vue` 裡寫死的 paper.ts 規格數字。
- **型號資料是純資料**（`src/pure/batch/labelSheets.ts`）：品牌＋型號，每筆單格寬高、上與左邊界、欄距列距、是否全版切割、範本代碼。
  數字是鶴屋、龍德官網 Word 範本的版面設定（不是實測），同格數的型號邊界會差到 2 mm，所以一律做到型號。橫向範本（例如鶴屋 C59105）
  已換算成直向；右邊界與下邊界用紙的寬高反推。新增或修改型號時 `labelSheets.test.ts` 要綠：每格都在 A4 裡、左右邊界相差 1 mm 以內、
  下邊界寫進對照表（數字一變就紅，要對照範本確認）。
- **格子照型號的絕對位置定位**（`labelLayout.ts`），不是平均排滿整張紙：從第 N 格開始只影響第一張，每筆 N 份連續排、跨頁從第 1 格接著排，
  X／Y 位移平移每一格（對位測試頁的格線也是）。單次最多 `LABEL_MAX_CELLS` 格（含留白的格子與份數），2,000 格在桌機 Chromium
  與 WebKit 約 4 秒排好；要調高先在兩邊實測。
- **每格的排法**（`labelContent.ts`）：QR Code 依格子形狀決定字放右邊或下面（只看形狀，同一張紙每格一致），一維條碼在上、
  號碼與字在下。字依長度縮小，最小 6 pt，再放不下就截斷補「…」，畫面上列出是哪幾列。
- **放不下能掃的大小就擋下**：一維條碼最細的線（窄條）低於下限（EAN 標準尺寸的 80%、Code 128 與 Code 39 0.19 mm、ITF-14 0.264 mm）、
  條高低於 5 mm、QR Code 小方塊低於 0.2 mm 時停用「列印標籤」並說明原因，那幾格的碼與字也不畫進列印區（用 Ctrl＋P 繞過按鈕也印不出來，
  螢幕上標出原因）；偏細（Code 128 低於 0.25 mm、ITF-14 低於 0.495 mm、QR Code 低於 0.3 mm）只提醒。對位測試頁不受影響。
- **全版切割與貼著紙邊的型號**：最外圈的格子，碼與字縮進離紙邊 5 mm 以內（預設開，關掉時改成提醒）。
- **列印 CSS**（`src/components/batch/LabelSheets.vue` 的 `<style>`）：`@media print` 只留列印區（`:has()` 保留祖先、其他元素
  `display: none`），每張紙 210 × 296.5 mm（扣 0.5 mm 免得多印一張白紙）、`break-after: page`。這份 CSS 沒有 scoped，
  SPA 換頁之後還留在 `<head>`，所以碰 `html`、`body` 的規則一律寫成 `html:has(.label-print-area)`、`body:has(.label-print-area)`，
  其他頁的列印不受影響（`batch-gates.test.ts` 驗）。`@page { size: A4; margin: 0; }`
  不寫在 CSS 裡，列印區掛載時才加進 `<head>`、卸載就拿掉，其他頁照一般網頁列印（`seo:audit` 驗 CSS 沒有 `@page`）。
  螢幕預覽的縮放用 CSS `zoom`，只寫在 `@media screen`；螢幕上只畫前 3 張，其他張在列印時才出現。
- **碼是向量 SVG**（viewBox 以模組為單位、寬高寫 mm，跟批次下載的 SVG 同一份路徑），字是系統字型（微軟正黑體、標楷體、新細明體，
  掛載後用 canvas 量字寬、偵測這台電腦有沒有選的字型）。偵測的名字都要寫進 CSS 堆疊，認得出來才真的用它印：macOS 內附的標楷體
  （字體簿裡的「標楷體-繁」，可能要先下載）家族名是 `BiauKaiTC`，只寫 `BiauKai` 在新版 macOS 的 Chrome 對不到（`printFonts.test.ts`）。
- **隱私**：清單一樣只在記憶體。唯一的例外是使用者勾選「記住這台印表機的位移」時，`src/utils/batch-label-offset.ts` 在 localStorage
  存 `{"x":數字,"y":數字}`，取消勾選就刪掉；批次的檔案只有它能碰儲存空間（`batch-gates.test.ts` 驗）。按「列印標籤」時送一次
  `batch_download`，輸出方式是 `label`，不送型號、起始格、份數或位移；對位測試頁不送。隱私權頁「批次產生」那段跟著改。
- **驗收**：repo 裡的自動測試只到純函式與元件。`labelReadback.test.ts` 照標籤的實際大小以 300 dpi 光柵化，再用自架的 zxing-wasm 讀回；
  格子座標、起始格、份數與跨頁由 `labelLayout.test.ts` 驗，每格的排法由 `labelContent.test.ts` 驗，畫面與列印區的內容由
  `LabelPrint.test.ts`（happy-dom，沒有真的排版）驗。**瀏覽器列印模式的量測沒有自動測試**：改列印 CSS、`paper.ts`、`labelSheets.ts`
  或新增型號時，上線前手動在桌機的 Chromium 與 WebKit 各跑一次（例如用 Playwright 寫一支臨時腳本，不進 repo）：
  1. `npm run build` 後 `npm run preview`，開 `/qrcode-studio/batch/`，GA 與廣告請求一律擋掉。貼上測試清單、切到「印成 A4 標籤紙」，
     抽樣型號：有留白的鶴屋 L3464、全版切割的鶴屋 C3070、標籤尺寸是推回來的鶴屋 L2437。
  2. 切到列印模式（Playwright 的 `page.emulateMedia({ media: 'print' })`），量每個 `.label-sheet` 的 `getBoundingClientRect()`：
     寬 210 mm（約 793.7 px），張數等於按鈕上的張數；抽幾格 `.label-cell` 的左上角換算成 mm，跟型號資料加上位移相差 0.1 mm 以內；
     列印區以外的元素都是 `display: none`。
  3. 截圖列印模式的列印區，用自架的 zxing-wasm 讀回每一格的碼，內容跟清單一致。
  4. 從批次頁換到首頁（不重新整理），再切到列印模式：`html`、`body` 的背景、邊界與內距照該頁原本的樣式，沒有被批次頁的列印規則改到。

  實體印表機的對位與縮放 agent 驗不到，上線前照 `docs/label-print-acceptance.md` 實機印。

## 英文的標籤紙與文案（英文頁 2026-12 拿掉，程式照留）

`/en/batch/` 在 v1.15.0 拿掉，下面的英文文案與 Letter 標籤紙還在程式裡、沒有頁面用到（見 `docs/i18n.md`）。
英文用同一個工具卡，文案在 `src/pure/batch/copy.ts`。標籤紙是美國 Letter（跟 Avery 5160、5163、5167、22806 同規格）加一個 A4 21 格，
畫面上的長度用英寸、校正尺 2 in、字型是 Arial、Verdana、Times New Roman，範本記號是 `{id}`；內部的數字照樣是 mm、只在 `paper.ts`
與型號資料裡。型號的出處、單位換算與測試見 `docs/i18n.md`。

- 螢幕預覽的縮放（`LabelSheets.vue` 的 `fit`）在 ResizeObserver 的回呼裡改到下一個畫面才套：直接改 zoom 的話，
  WebKit 在窄螢幕切換列印與螢幕版面時會報「ResizeObserver loop completed with undelivered notifications」（v1.9.0 修，繁中頁也一樣）。

## 檔案

| 檔案 | 內容 |
|---|---|
| `src/pages/BatchPage.vue` | 頁面、說明文章與常見問題（FAQ 只做看得到的文字，不輸出 FAQPage） |
| `src/components/batch/` | 工具卡（`BatchTool.vue`）、膠囊單選、預覽格；標籤紙的設定（`LabelPrint.vue`）、A4 預覽與列印區（`LabelSheets.vue`）、校正尺 |
| `src/composables/useBatch.ts` | 狀態與推導：三種輸入、範本、逐列檢查、檔名、預覽、匯出、輸出方式 |
| `src/composables/useBatchLabels.ts` | 標籤紙的狀態：型號或自訂、起始格、份數、每格的字、字型、內縮、位移、排好的每一頁、提醒與擋下的原因、列印 |
| `src/pure/batch/copy.ts` | 批次頁畫面上的字（繁中與英文）；純函式自己的錯誤訊息在各自的檔案 |
| `src/pure/batch/` | 純函式：貼上解析（`table.ts`）、選欄（`columns.ts`）、連號（`sequence.ts`）、範本與網址轉碼（`template.ts`）、逐列檢查與檔名（`rows.ts`、`filename.ts`）、QR 模組矩陣（`qrMatrix.ts`）、每張的檔案內容（`artifact.ts`）、ZIP（`zip.ts`）；標籤紙的規格（`paper.ts`）、型號（`labelSheets.ts`）、排版（`labelLayout.ts`）、每格的碼與字（`labelContent.ts`）、系統字型（`printFonts.ts`） |
| `src/utils/batch-export.ts` | 分批產生、進度、取消，組成 ZIP 的 Blob |
| `src/utils/batch-analytics.ts` | 唯一可以送 GA 的地方 |
| `src/utils/batch-label-offset.ts` | 「記住這台印表機的位移」：唯一可以碰儲存空間的批次檔案，只存兩個數字 |
| `test/helpers/zip.ts` | 測試用的 ZIP 讀取器（照 APPNOTE 逐筆對照 local header 與中央目錄） |
| `docs/label-print-acceptance.md` | 標籤紙的實機列印驗收清單（Windows 的 Edge 與 Chrome） |
