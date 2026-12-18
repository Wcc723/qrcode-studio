// 分享圖（1200×630）的文字正本。版面在 render.mjs，站名不寫在這裡：render.mjs 從 src/config/site.ts 讀 siteName。
// 分享圖的 alt 寫在頁面的 useSeoHead（站台預設圖用 site.ts 的 ogImage.alt，/scan/、/barcode/、/batch/ 在各自的頁面，
// 七個類型頁在 src/config/qr-types.ts 的 ogAlt），
// 改了圖上的字記得一起看 alt 還對不對。seo:audit 會拿這份對帳：根目錄的 og:image 要是這裡的某個 out，alt 要寫著大標（lines），
// 專屬分享圖（站台預設圖以外）的大標要在 title 裡、alt 以大標開頭並有 banner；每一張的 alt 都要寫著每個小標籤（chips）、
// 圖角標籤（tag）與圖裡的字（標籤紙每格的字、條碼底下的數字）。每一張都要有頁面用到。
// 2026-12 網址整理拿掉英文版與教學時，英文三頁、教學總覽與七篇教學的卡片一起拿掉了（圖檔也從 public/ 刪掉）。
// 所以頁面的 title 改了說法，這裡跟著改再重跑 render.mjs。小標籤與橫幅不寫數量（例如「幾種類型」），以後加東西才不會過時。
// 換了已經分享出去的圖要給新檔名（out 與頁面的 ogImage.path 一起改，舊檔留在 public/），理由見 docs/brand/README.md「已經分享出去的連結」。
export const CARDS = [
  // 站台預設圖（fallback）：首頁、關於、隱私權用它（site.ts 的 ogImage；404 頁不輸出 og 標籤），只有它不必以大標開頭、大標也不必在 title 裡。
  // 1.9.5 把小標籤的「7 種類型」換成不帶數字的說法，首頁的連結分享過很多次，所以換新檔名 -2（舊的 og-default.png 留在 public/）。
  {
    out: 'og-default-2.png',
    fallback: true,
    art: 'logo',
    lines: [{ text: '免費 QR Code', color: 'sun' }, { text: '產生器', color: 'pink' }],
    banner: '線上製作・不上傳・可加 LOGO',
    chips: ['網址、WiFi、名片', '下載 PNG／SVG', '永久有效'],
  },
  {
    out: 'og-scan.png',
    art: 'scan',
    tag: { text: '截圖', color: 'sky' },
    lines: [{ text: 'QR Code', color: 'sun' }, { text: '掃描器', color: 'pink' }],
    banner: '上傳圖片或截圖就能讀取',
    chips: ['圖片不上傳', 'QR Code', '條碼'],
  },
  {
    out: 'og-barcode.png',
    art: 'barcode',
    tag: { text: 'EAN-13', color: 'sun', side: 'right' },
    lines: [{ text: '條碼', color: 'sun' }, { text: '產生器', color: 'pink' }],
    banner: 'EAN-13、Code 128 線上製作',
    chips: ['自動算檢查碼', '下載 SVG', '免費'],
  },
  // 批次頁與七個類型頁（#22）：page 是這張卡用在哪一頁（站內路徑、帶尾斜線），seo:audit 驗那一頁的 og:image 是它。
  // 替代文字以大標開頭，接著橫幅那句、每個小標籤，最後一句講右邊的圖，寫著圖角標籤（tag）的字；批次頁再寫出每格標籤上的字（labels）。
  // 圖裡的 QR Code 一律是該頁自己的網址（render.mjs 用 page 接上 site.ts 的 url），掃了就打開那一頁，不放任何範例帳號或聯絡資料。
  // icon 是 QR Code 中間的 Lucide 圖示，跟 qr-types.ts 那個類型在產生器分頁上的圖示同一個（qr-types.test.ts 驗）。
  {
    out: 'og-batch.png',
    page: '/batch/',
    art: 'labels',
    tag: { text: '標籤紙', color: 'sun', side: 'right' },
    // 每格的 Code 128 與底下那行字：跟批次頁的連號一樣依序編（四位數補零），條碼的內容就是那行字
    labels: ['0001', '0002', '0003', '0004', '0005', '0006'],
    // 第二行最長，縮小字級、往下移一點
    titleSize: 76,
    titleTop: 188,
    lines: [{ text: '批次產生', color: 'sun' }, { text: 'QR Code 與條碼', color: 'pink' }],
    banner: 'Excel 貼上，下載 ZIP、印標籤紙',
    chips: ['連號', '自動補檢查碼', '清單不上傳'],
  },
  {
    out: 'og-url.png',
    page: '/url/',
    art: 'qr',
    icon: 'link',
    tag: { text: '網址', color: 'sun', side: 'right' },
    lines: [{ text: '網址轉', color: 'sun' }, { text: 'QR Code', color: 'pink' }],
    banner: '貼上網址，手機一掃就開',
    chips: ['下載 PNG／SVG', '可加 LOGO', '永久有效'],
  },
  {
    out: 'og-wifi.png',
    page: '/wifi/',
    art: 'qr',
    icon: 'wifi',
    tag: { text: 'WiFi', color: 'sky' },
    lines: [{ text: 'WiFi', color: 'sun' }, { text: 'QR Code', color: 'pink' }],
    banner: '掃碼免輸密碼，自動連線',
    chips: ['WPA/WPA2', 'iPhone、Android', '密碼不上傳'],
  },
  {
    out: 'og-vcard.png',
    page: '/vcard/',
    art: 'qr',
    icon: 'contact',
    tag: { text: '電子名片', color: 'mint', side: 'right' },
    lines: [{ text: '電子名片', color: 'sun' }, { text: 'QR Code', color: 'pink' }],
    banner: 'vCard 一掃存入通訊錄',
    chips: ['一鍵加入聯絡人', '可加 LOGO', '資料不上傳'],
  },
  {
    out: 'og-text.png',
    page: '/text/',
    art: 'qr',
    icon: 'type',
    tag: { text: '文字', color: 'pink' },
    lines: [{ text: '文字', color: 'sun' }, { text: 'QR Code', color: 'pink' }],
    banner: '任意文字，掃描直接顯示',
    chips: ['產品序號', '闖關暗號', '文字不上傳'],
  },
  {
    out: 'og-email.png',
    page: '/email/',
    art: 'qr',
    icon: 'mail',
    tag: { text: 'Email', color: 'sun', side: 'right' },
    lines: [{ text: 'Email', color: 'sun' }, { text: 'QR Code', color: 'pink' }],
    banner: '掃碼直接寄信，帶好主旨內文',
    chips: ['客服報修', '活動報名', '不會自動寄出'],
  },
  {
    out: 'og-phone.png',
    page: '/phone/',
    art: 'qr',
    icon: 'phone',
    tag: { text: '電話', color: 'mint' },
    lines: [{ text: '電話', color: 'sun' }, { text: 'QR Code', color: 'pink' }],
    banner: '掃碼一鍵撥號，號碼帶好',
    chips: ['店家招牌', '客服專線', '不會自動撥出'],
  },
  {
    out: 'og-sms.png',
    page: '/sms/',
    art: 'qr',
    icon: 'message-square',
    tag: { text: '簡訊', color: 'sky', side: 'right' },
    lines: [{ text: '簡訊', color: 'sun' }, { text: 'QR Code', color: 'pink' }],
    banner: '掃碼帶入號碼與內容',
    chips: ['活動報名', '抽獎投票', '不會自動送出'],
  },
]

// 圖裡的條碼是真的，掃得出來（內容刻意用站內示例值，跟 test/fixtures/scan 的黃金測試圖一致）
export const SCAN_QR_TEXT = 'https://www.pocketool.app/qrcode-studio/'
export const BARCODE_EAN13 = '4710088331236'
