#!/usr/bin/env node
/**
 * 頁面看得到、程式還沒接手時就打字、選檔、改選項：接手後要留著，而且真的有用（build 之後跑，不綁進 build）：
 *
 *     npm run build && PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/early-input-page.mjs
 *
 * - 把 .js 檔延後 2 秒才回應，在空窗裡操作，操作前先確認程式真的還沒接手。
 * - 重新整理、按上一頁時，瀏覽器自己填回來的舊內容不能留下來（隱私頁寫的是重新整理就清空）。
 * - 網頁用正式網址開，內容由 dist 回；其他網站的請求一律擋掉，不會進統計。
 */
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const HOST = 'www.pocketool.app'
const DELAY = 2000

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

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }
function fromDist(pathname) {
  let file = join(ROOT, 'dist', decodeURIComponent(pathname))
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html')
    return { status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) }
  } catch {
    return { status: 404, contentType: 'text/plain', body: '' }
  }
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const t = (page, id) => page.locator(`[data-test=${id}]`)
const value = (page, selector) => page.locator(selector).first().inputValue()

/** 每一題：接手前做什麼、接手後再做什麼（可以沒有）、最後畫面上要是什麼 */
const CASES = [
  { name: '批次：貼上清單', path: '/batch/', wait: '[data-test=batch-paste]',
    early: (page) => t(page, 'batch-paste').fill('編號\nA01\nA02'),
    result: async (page) => [await value(page, '[data-test=batch-paste]'), await t(page, 'batch-download').isEnabled(), (await t(page, 'batch-download-column').innerText()).trim()],
    want: ['編號\nA01\nA02', true, '用第 1 欄（A 欄「編號」）做成碼：A01、A02'] },
  { name: '條碼：選了 EAN-8 又改選 EAN-13', path: '/barcode/', wait: 'input[type=radio][value=ean13]',
    early: async (page) => { for (const kind of ['ean8', 'ean13']) await page.locator('label', { has: page.locator(`input[type=radio][value=${kind}]`) }).click() },
    result: async (page) => [await page.locator('input[type=radio][value=ean13]').isChecked(), (await t(page, 'bc-hint').innerText()).includes('13')],
    want: [true, true] },
  { name: '批次：選了 300 再改印標籤，切回 ZIP 還是 300', path: '/batch/', wait: '[data-test=batch-qr-size]',
    early: async (page) => {
      await t(page, 'batch-qr-size').selectOption('300')
      await page.locator('label', { has: t(page, 'batch-output-label') }).click()
    },
    late: async (page) => {
      await t(page, 'label-print-btn').waitFor()
      await page.locator('label', { has: t(page, 'batch-output-zip') }).click()
    },
    result: async (page) => [await t(page, 'batch-qr-size').inputValue()],
    want: ['300'] },
  { name: '批次：圖片大小和輸出方式', path: '/batch/', wait: '[data-test=batch-qr-size]',
    early: async (page) => {
      await t(page, 'batch-qr-size').selectOption('300')
      await page.locator('label', { has: t(page, 'batch-output-label') }).click()
    },
    result: async (page) => [await t(page, 'batch-output-label').isChecked(), await t(page, 'label-print-btn').count()],
    want: [true, 1] },
  { name: '電話：打到一半程式才接手，接著打完', path: '/phone/', wait: 'input[type=tel]',
    early: async (page) => { await page.locator('input[type=tel]').first().click(); await page.keyboard.type('0912-345') },
    late: (page) => page.keyboard.type('-678'),
    result: async (page) => [await value(page, 'input[type=tel]'), await t(page, 'dl-png').first().isEnabled()],
    want: ['0912-345-678', true] },
  { name: 'WiFi：網路名稱和密碼', path: '/wifi/', wait: '[data-test=password]',
    early: async (page) => {
      await t(page, 'ssid').fill('MyWifi')
      await t(page, 'password').fill('secret12')
    },
    result: async (page) => [await t(page, 'ssid').inputValue(), await t(page, 'password').inputValue(), await t(page, 'dl-png').first().isEnabled()],
    want: ['MyWifi', 'secret12', true] },
  { name: '外觀：同時改尺寸和背景，兩項都留著', path: '/text/', wait: '[data-test=transparent]',
    early: async (page) => {
      await page.locator('main textarea').first().fill('你好')
      await t(page, 'transparent').evaluate((el) => el.click())
      await page.locator('main input[type=range]').first().evaluate((el) => {
        el.value = '600'
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })
    },
    result: async (page) => [await value(page, 'main textarea'), await t(page, 'transparent').isChecked(), await value(page, 'main input[type=range]'), await t(page, 'dl-png').first().isEnabled()],
    want: ['你好', true, '600', true] },
  { name: '不是使用者打的字（瀏覽器填回來的）：照舊清掉，打的那一欄留著', path: '/wifi/', wait: '[data-test=password]',
    early: async (page) => {
      await t(page, 'password').evaluate((el) => { el.value = 'old-secret' })
      await t(page, 'ssid').fill('MyWifi')
    },
    result: async (page) => [await t(page, 'ssid').inputValue(), await t(page, 'password').inputValue()],
    want: ['MyWifi', ''] },
  { name: '掃描：選了沒有條碼的圖', path: '/scan/', wait: '#scan-file-input',
    early: (page) => page.locator('#scan-file-input').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG }),
    result: async (page) => [(await page.locator('main').innerText()).includes('沒有在這張圖')],
    want: [true] },
  { name: '什麼都沒做：跟平常一樣是空的', path: '/batch/', wait: '[data-test=batch-paste]',
    early: async () => {},
    result: async (page) => [await value(page, '[data-test=batch-paste]'), await t(page, 'batch-download').isEnabled()],
    want: ['', false] },
]

let passed = 0
let failed = 0
function check(name, ok, detail = '') {
  if (ok) passed += 1
  else failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${detail})`}`)
}

async function run(browser, engine, { name, path, wait, early, late, result, want }) {
  /** 只延後到程式接手為止，之後才載的（讀條碼的程式）照正常速度 */
  let slow = true
  const context = await browser.newContext({ locale: 'zh-TW', serviceWorkers: 'block' })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:') return route.continue()
    if (url.hostname !== HOST || url.pathname.startsWith('/cdn-cgi/')) return route.abort()
    if (slow && url.pathname.endsWith('.js')) await new Promise((done) => setTimeout(done, DELAY))
    return route.fulfill(fromDist(url.pathname)).catch(() => {})
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(`https://${HOST}/qrcode-studio${path}`, { waitUntil: 'commit' })
    await page.locator(wait).first().waitFor({ state: 'attached' })
    // 使用者一定是先點了頁面才打字；測試工具直接塞字不算點過
    await page.mouse.click(5, 5)
    await early(page)
    const before = await page.evaluate(() => !document.querySelector('#app')?.__vue_app__)
    await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, { timeout: 30_000 })
    slow = false
    if (late) await late(page)
    let got
    for (let i = 0; i < 25; i += 1) {
      got = await result(page).catch((e) => [e.message.split('\n')[0]])
      if (JSON.stringify(got) === JSON.stringify(want)) break
      await page.waitForTimeout(200)
    }
    check(`[${engine}] ${name}`, before && !errors.length && JSON.stringify(got) === JSON.stringify(want), JSON.stringify({ before, got, errors }))
  } catch (e) {
    check(`[${engine}] ${name}`, false, e.message.split('\n')[0])
  }
  await context.close()
}

/** 打好字以後重新整理、換到別頁再按上一頁：框裡要是空的 */
async function runAgain(browser, engine) {
  const name = `[${engine}] WiFi 密碼：重新整理、按上一頁都是空的`
  const context = await browser.newContext({ locale: 'zh-TW', serviceWorkers: 'block' })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:') return route.continue()
    if (url.hostname !== HOST || url.pathname.startsWith('/cdn-cgi/')) return route.abort()
    return route.fulfill(fromDist(url.pathname)).catch(() => {})
  })
  const page = await context.newPage()
  const ready = async () => {
    await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, { timeout: 30_000 })
    await page.waitForTimeout(600)
  }
  const type = async () => {
    for (const [id, text] of [['ssid', 'MyWifi'], ['password', 'secret12']]) {
      await t(page, id).click()
      await page.keyboard.type(text)
    }
  }
  const left = async () => [await t(page, 'ssid').inputValue(), await t(page, 'password').inputValue()]
  try {
    await page.goto(`https://${HOST}/qrcode-studio/wifi/`)
    await ready()
    await type()
    const typed = await left()
    await page.reload()
    await ready()
    const reloaded = await left()
    await type()
    await page.goto(`https://${HOST}/qrcode-studio/privacy/`)
    await ready()
    await page.goBack()
    await ready()
    const got = [typed, reloaded, await left()]
    check(name, JSON.stringify(got) === JSON.stringify([['MyWifi', 'secret12'], ['', ''], ['', '']]), JSON.stringify(got))
  } catch (e) {
    check(name, false, e.message.split('\n')[0])
  }
  await context.close()
}

const pw = loadPlaywright()
const launch = { chromium: () => pw.chromium.launch().catch(() => pw.chromium.launch({ channel: 'chrome' })), webkit: () => pw.webkit.launch() }
await Promise.all(['chromium', 'webkit'].map(async (engine) => {
  const browser = await launch[engine]()
  await Promise.all([...CASES.map((c) => run(browser, engine, c)), runAgain(browser, engine)])
  await browser.close()
}))
console.log(`${passed}/${passed + failed} 通過`)
process.exit(failed ? 1 : 0)
