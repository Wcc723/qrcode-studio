#!/usr/bin/env node
/**
 * 掃描頁：Code 39 照條碼上實際的字顯示（build 之後跑，不綁進 build）：
 *
 *     npm run build && node tests/e2e/scan-code39-page.mjs
 *     SCAN_PAGE_TARGET=live PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/scan-code39-page.mjs
 *
 * - 條碼照規格自己畫，不經過本站的編碼器。手機條碼（/ 加 7 碼）、擴充模式的寫法、只有一種讀法的各試幾張。
 * - 網頁用正式網址開，內容由這支程式回（預設是 dist，live 是現在線上的版本）；其他網站的請求一律擋掉，不會進統計。
 *
 * Playwright 不是本 repo 的相依：用 PLAYWRIGHT_MODULE 指定，或裝在旁邊的專案裡。沒有內建的 Chromium 就用電腦上的 Chrome。
 */
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const LIVE = process.env.SCAN_PAGE_TARGET === 'live'
const HOST = 'www.pocketool.app'
const BASE = `https://${HOST}/qrcode-studio`

/** 條碼上的字 → 結果下面另外寫的擴充讀法（null 是不寫） */
const CASES = [
  ['/E7E6888', null], ['/JKLM789', null], ['/ABCDEFG', null], ['/A+B-C.1', null], ['/0123456', null], ['/Z.-+9XY', null],
  ['112/A01', '112!01'], ['TP+G01', 'TPg01'], ['+C+A+S+P+E+R', 'casper'],
  ['ABC-1234', null], ['1/2', null], ['NT$500', null], ['50%', null],
]

function loadPlaywright() {
  const require = createRequire(join(ROOT, 'package.json'))
  for (const c of ['playwright', '@playwright/test', process.env.PLAYWRIGHT_MODULE].filter(Boolean)) {
    try {
      const pw = require(c)
      if (pw.chromium) return pw
    } catch {
      // 換下一個
    }
  }
  throw new Error('找不到 Playwright：用 PLAYWRIGHT_MODULE=/path/to/node_modules/playwright 指定')
}

const results = []
function check(name, ok, detail = '') {
  results.push(Boolean(ok))
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
}

/* ---------- Code 39：每個字 9 條，條與空交錯，w 寬 n 窄 ---------- */

const PATTERNS = Object.fromEntries(('0 nnnwwnwnn|1 wnnwnnnnw|2 nnwwnnnnw|3 wnwwnnnnn|4 nnnwwnnnw|5 wnnwwnnnn|6 nnwwwnnnn|7 nnnwnnwnw|8 wnnwnnwnn|9 nnwwnnwnn|'
  + 'A wnnnnwnnw|B nnwnnwnnw|C wnwnnwnnn|D nnnnwwnnw|E wnnnwwnnn|F nnwnwwnnn|G nnnnnwwnw|H wnnnnwwnn|I nnwnnwwnn|J nnnnwwwnn|K wnnnnnnww|L nnwnnnnww|M wnwnnnnwn|'
  + 'N nnnnwnnww|O wnnnwnnwn|P nnwnwnnwn|Q nnnnnnwww|R wnnnnnwwn|S nnwnnnwwn|T nnnnwnwwn|U wwnnnnnnw|V nwwnnnnnw|W wwwnnnnnn|X nwnnwnnnw|Y wwnnwnnnn|Z nwwnwnnnn|'
  + '- nwnnnnwnw|. wwnnnnwnn|$ nwnwnwnnn|/ nwnwnnnwn|+ nwnnnwnwn|% nnnwnwnwn|* nwnnwnwnn').split('|').map((x) => [x[0], x.slice(2)]))
function code39(text) {
  let x = 40
  const bars = []
  for (const ch of `*${text}*`) {
    ;[...PATTERNS[ch]].forEach((c, i) => {
      const w = c === 'w' ? 9 : 3
      if (i % 2 === 0) bars.push(`<rect x="${x}" y="30" width="${w}" height="160"/>`)
      x += w
    })
    x += 3
  }
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${x + 40}" height="220"><rect width="100%" height="100%" fill="#fff"/>${bars.join('')}</svg>`)).png().toBuffer()
}

/* ---------- 網頁：由這裡回 ---------- */

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }
const cache = new Map()
async function download(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } }).then(async (r) => ({ status: r.status, contentType: r.headers.get('content-type') ?? 'application/octet-stream', body: Buffer.from(await r.arrayBuffer()) })))
  }
  return cache.get(url)
}
function fromDist(pathname) {
  let file = join(ROOT, 'dist', decodeURIComponent(pathname))
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html')
    return { status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) }
  } catch {
    return { status: 404, contentType: 'text/plain', body: '' }
  }
}

async function run(browser, name, options) {
  const context = await browser.newContext({ locale: 'zh-TW', serviceWorkers: 'block', ...options })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:') return route.continue()
    if (url.hostname !== HOST || url.pathname.startsWith('/cdn-cgi/')) return route.abort()
    return route.fulfill(LIVE ? await download(url.href.split('#')[0]) : fromDist(url.pathname))
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const t = (id) => page.locator(`[data-test=${id}]`)
  await page.goto(`${BASE}/scan/`, { waitUntil: 'networkidle' })
  // 頁面是預先產生的 HTML，程式接手之前選檔案不會有反應
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, { timeout: 30_000 })
  for (const [text, fullAscii] of CASES) {
    await page.locator('#scan-file-input').setInputFiles({ name: 'code39.png', mimeType: 'image/png', buffer: await code39(text) })
    // 同一頁連續掃，等到換成這一張的結果
    await page.waitForFunction((want) => document.querySelector('[data-test=scan-result-text]')?.textContent === want, text, { timeout: 15_000 }).catch(() => {})
    const got = (await t('scan-result-text').textContent()) ?? ''
    const note = (await t('scan-full-ascii').count()) ? await t('scan-full-ascii').innerText() : null
    check(`[${name}] ${text}`, got === text && (fullAscii === null ? note === null : note?.includes(`「${fullAscii}」`)), got === text ? (note ?? '') : `讀成 ${got}`)
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`[${name}] 沒有橫向捲動、沒有錯誤`, wide <= 0 && errors.length === 0, errors.join('；').slice(0, 160))
  await context.close()
}

const pw = loadPlaywright()
const launch = {
  chromium: () => pw.chromium.launch().catch(() => pw.chromium.launch({ channel: 'chrome' })),
  webkit: () => pw.webkit.launch(),
}
await Promise.all((process.env.SCAN_PAGE_BROWSERS ?? 'chromium,webkit').split(',').map(async (engine) => {
  const browser = await launch[engine]()
  try {
    await Promise.all([
      run(browser, `${engine} 電腦`, { viewport: { width: 1280, height: 800 } }),
      run(browser, `${engine} 手機`, { viewport: { width: 390, height: 664 }, hasTouch: true, ...(engine === 'chromium' ? { isMobile: true } : {}) }),
    ])
  } catch (e) {
    check(`[${engine}] 跑完`, false, e.message.split('\n').slice(0, 3).join(' '))
  } finally {
    await browser.close()
  }
}))
const failed = results.filter((ok) => !ok).length
console.log(`${results.length - failed}/${results.length} 通過`)
process.exit(failed ? 1 : 0)
