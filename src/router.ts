import type { RouteRecordRaw, RouterOptions } from 'vue-router'
import HomePage from '@/pages/HomePage.vue'
import TypeLandingPage from '@/pages/TypeLandingPage.vue'
import NotFoundPage from '@/pages/NotFoundPage.vue'
import { qrTypes } from '@/config/qr-types'

/** 工具頁（產生器首頁、類型頁、條碼、掃描、批次）：頁尾多一行署名列。關於、隱私權與 404 不是工具頁 */
const TOOL = { tool: true } as const

export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: HomePage, meta: TOOL },
  ...qrTypes.map<RouteRecordRaw>(t => ({ path: t.path, name: t.routeName, component: TypeLandingPage, meta: TOOL })),
  // 動態 import：條碼編碼器與這一頁不能進 entry chunk。HomePage 與 TypeLandingPage
  // 是靜態 import，所以它們一定在 app-*.js 內；這一頁刻意不是。
  { path: '/barcode', name: 'barcode', component: () => import('@/pages/BarcodePage.vue'), meta: TOOL },
  // 同上：解碼器（zxing-wasm reader ＋ WASM）不能進 entry chunk，這一頁也必須是動態 import。
  { path: '/scan', name: 'scan', component: () => import('@/pages/ScanPage.vue'), meta: TOOL },
  // 同上：批次的 QR 編碼器（qrcode-generator）、條碼編碼器、ZIP 與清單處理都不能進 entry chunk。
  { path: '/batch', name: 'batch', component: () => import('@/pages/BatchPage.vue'), meta: TOOL },
  { path: '/about', name: 'about', component: () => import('@/pages/AboutPage.vue') },
  { path: '/privacy', name: 'privacy', component: () => import('@/pages/PrivacyPage.vue') },
  // 2026-12 網址整理：英文版（/en/、/en/batch/、/en/barcode/）、常見問題（/faq/）與教學（/guide/、/guide/<slug>/）拿掉了，
  // 這些網址一律落到下面的 404（伺服器回 HTTP 404，client 也畫 404 頁），不轉址。要加回來之前先看 docs/i18n.md、docs/guides.md。
  { path: '/:pathMatch(.*)*', name: 'notfound', component: NotFoundPage },
]

/**
 * 交給 vite-ssg 的 router 選項（base 在 main.ts 另外帶）。
 * sensitive：網址大小寫要完全一致。預設不分大小寫時，/WIFI/ 伺服器回 404 頁，
 * client 端卻又把 WiFi 產生器畫出來，同一個網址兩種內容。
 */
export const routerOptions: Pick<RouterOptions, 'routes' | 'sensitive'> = { routes, sensitive: true }
