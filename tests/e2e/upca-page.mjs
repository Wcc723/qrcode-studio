#!/usr/bin/env node
/**
 * UPC-A 的驗收（build 之後跑，不綁進 build）：
 *
 *     npm run build && node tests/e2e/upca-page.mjs
 *     UPCA_PAGE_PORT=4611 UPCA_PAGE_SHOTS=/tmp/shots PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/upca-page.mjs
 *
 * - 用 `vite preview` 開建置好的 dist（預設 port 4610，--strictPort），跑完關掉。
 * - Chrome 與 WebKit、手機（390 × 664、觸控）與電腦（1280 × 800）四種組合同時跑，把主要操作從頭走到尾：
 *   條碼產生器輸入 11 位、12 位與打錯的號碼、下載 PNG 與 SVG；批次貼上、下載 ZIP、印成標籤紙；再把下載的圖丟回掃描器。
 * - 下載的每一張圖都用自架的 zxing-wasm 讀回來，號碼要一字不差。
 * - GA 與廣告的請求一律擋掉；不准有 POST、不准把號碼放進網址；console 不准有錯誤。
 *
 * Playwright 不是本 repo 的相依：用 PLAYWRIGHT_MODULE 指定，或裝在旁邊的專案裡。沒有內建的 Chromium 就用電腦上的 Chrome。
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PORT = Number(process.env.UPCA_PAGE_PORT ?? 4610)
const SHOTS = process.env.UPCA_PAGE_SHOTS ?? ''
const ORIGIN = `http://localhost:${PORT}`
const BASE = `${ORIGIN}/qrcode-studio`
const BLOCK = /googletagmanager|google-analytics|doubleclick|googlesyndication|adtrafficquality\.google|static\.cloudflareinsights\.com/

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

/* ---------- 解碼與解壓縮 ---------- */

prepareZXingModule({ overrides: { wasmBinary: readFileSync(join(ROOT, 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm')).buffer } })

/** 只開 UPC-A 的解碼器；讀回來是前面補 0 的 13 位，去掉那個 0 就是條碼底下印的 12 位 */
async function readUpca(file, density) {
  const { data, info } = await sharp(file, density ? { density } : {}).flatten({ background: '#ffffff' }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true })
  const found = await readBarcodes({ data: new Uint8ClampedArray(data), width: info.width, height: info.height, colorSpace: 'srgb' }, { formats: ['UPCA'] })
  return found.map((r) => (r.format === 'UPCA' && r.text.length === 13 && r.text[0] === '0' ? r.text.slice(1) : `${r.format}:${r.text}`)).join('|')
}

/** SVG 裡每一種條高（mm），由矮到高；第一個 rect 是白底 */
function barHeights(svg) {
  const [, w, vw] = /width="([\d.]+)mm"[^>]*viewBox="0 0 ([\d.]+)/.exec(svg)
  const all = [...svg.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="([\d.]+)"/g)].map((m) => Number(m[1]))
  return [...new Set(all)].sort((a, b) => a - b).map((h) => (h * w) / vw)
}

/** 批次的 ZIP 是不壓縮的（STORE），照檔頭一個一個切出來 */
function unzip(buf) {
  const files = []
  for (let at = 0; buf.readUInt32LE(at) === 0x04034b50;) {
    const size = buf.readUInt32LE(at + 18)
    const nameLen = buf.readUInt16LE(at + 26)
    const start = at + 30 + nameLen + buf.readUInt16LE(at + 28)
    files.push({ name: buf.toString('utf8', at + 30, at + 30 + nameLen), data: buf.subarray(start, start + size) })
    at = start + size
  }
  return files
}

/* ---------- 一種瀏覽器、一種尺寸 ---------- */

async function run(browser, engine, device) {
  const tag = `${engine} ${device.name}`
  const context = await browser.newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch && engine === 'chrome', acceptDownloads: true, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const problems = []
  page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text()) && problems.push(`console ${m.text()}`))
  page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`))
  await page.route(BLOCK, (r) => r.abort())
  page.on('request', (r) => {
    if (BLOCK.test(r.url())) return
    if (r.method() !== 'GET') problems.push(`${r.method()} ${r.url()}`)
    if (/\d{8,}/.test(decodeURIComponent(new URL(r.url()).search + new URL(r.url()).hash))) problems.push(`號碼出現在網址 ${r.url()}`)
  })
  const $ = (id) => page.locator(`[data-test="${id}"]`)
  const text = async (id) => ((await $(id).count()) ? (await $(id).innerText()).trim() : '')
  const press = (locator) => (device.touch ? locator.tap() : locator.click())
  const save = async (locator) => {
    const [d] = await Promise.all([page.waitForEvent('download'), press(locator)])
    return { name: d.suggestedFilename(), data: readFileSync(await d.path()) }
  }
  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  const shot = async (name, full = false) => {
    if (!SHOTS) return
    mkdirSync(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `upca-${engine}-${device.name}-${name}.png`), fullPage: full })
  }
  const printedDigits = async () => (await $('bc-svg').locator('text').allTextContents()).join('')
  const inView = (id) => $(id).evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight })

  // 條碼產生器
  await page.goto(`${BASE}/barcode/`, { waitUntil: 'load' })
  await page.waitForTimeout(300)
  await press($('bc-sym-upca'))
  check(`${tag}：點得到 UPC-A，並顯示填寫規則`, await $('bc-radio-upca').isChecked() && (await text('bc-hint')).includes('輸入 11 位會自動補上'))
  const pills = await page.locator('[data-test^="bc-sym-"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.height)]))
  check(`${tag}：六顆類型排兩行以內、每顆至少 44 px 高`, pills.length === 6 && new Set(pills.map((p) => p[0])).size <= 2 && pills.every((p) => p[1] >= 44), JSON.stringify(pills))
  await $('bc-value').fill('61414123456')
  await $('bc-svg').waitFor()
  check(`${tag}：11 位自動補上檢查碼`, (await text('bc-notice')).includes('完整號碼 614141234561'))
  check(`${tag}：條碼底下印 12 位`, (await printedDigits()) === '614141234561')
  check(`${tag}：頁面沒有左右捲動`, await noSideScroll())
  await $('bc-value').scrollIntoViewIfNeeded()
  await page.evaluate(() => { const el = document.querySelector('[data-test="bc-symbology"]'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90) })
  await page.waitForTimeout(150)
  check(`${tag}：選類型、輸入與條碼在同一個畫面裡`, (await inView('bc-value')) && (await inView('bc-svg')))
  await shot('barcode')
  const png = await save($('dl-png'))
  check(`${tag}：下載的 PNG 讀得回來`, (await readUpca(png.data)) === '614141234561', `${png.name} ${png.data.length} bytes`)
  const svg = await save($('dl-svg'))
  check(`${tag}：下載的 SVG 讀得回來，寬 37.29 mm`, (await readUpca(svg.data, 400)) === '614141234561' && svg.data.toString().includes('width="37.29mm"'))
  // 能解碼不代表印出來合規格，另外量條高（標準 22.85 mm）與往下延伸的護線
  const bars = barHeights(svg.data.toString())
  check(`${tag}：SVG 的條高達到標準，護線再長 5 格`, bars[0] >= 22.85 && bars[0] < 23.2 && Math.abs(bars[1] - bars[0] - 1.65) < 0.02 && bars.length === 2, bars.map((b) => b.toFixed(2)).join('、'))

  await $('bc-value').fill('6 14141 23456 2')
  await $('bc-error').waitFor()
  check(`${tag}：檢查碼打錯會說正確的是哪一位，不能下載`, (await text('bc-error')).includes('應該是 1') && await $('dl-png').isDisabled() && await $('dl-svg').isDisabled())
  await press($('bc-sym-ean13'))
  await $('bc-value').fill('036000291452')
  await $('bc-notice').waitFor()
  check(`${tag}：12 位的 UPC-A 打進 EAN-13 會提醒改選`, (await text('bc-caution')).includes('請改選 UPC-A'))
  await page.waitForTimeout(200) // 類型按鈕的顏色有 150 ms 的漸變，太早截圖會拍到上一個還亮著
  await shot('barcode-ean13-reminder')
  await press($('bc-sym-upca'))
  await page.waitForFunction(() => !document.querySelector('[data-test="bc-notice"]'))
  check(`${tag}：改選 UPC-A 後號碼留著、提醒消失`, (await $('bc-value').inputValue()) === '036000291452' && (await printedDigits()) === '036000291452')
  await $('bc-value').fill('36000291452')
  await $('bc-caution').waitFor()
  check(`${tag}：少了開頭的 0 會提醒補回去`, (await text('bc-caution')).includes('請把 0 補回去'))
  if (!device.touch) {
    await $('bc-radio-ean8').focus()
    await page.keyboard.press('ArrowRight')
    check(`${tag}：鍵盤方向鍵選得到 UPC-A`, await $('bc-radio-upca').isChecked())
  }

  // 批次
  await page.goto(`${BASE}/batch/`, { waitUntil: 'load' })
  await page.waitForTimeout(300)
  await $('batch-paste').fill('UPC\t品名\n614141123452\t果汁\n61414123456\t餅乾\n0 36000 29145 2\t紙巾\n614141234562\t打錯的')
  await press(page.locator('label', { has: $('batch-sym-upca') }))
  await page.waitForFunction(() => /UPC-A/.test(document.querySelector('[data-test="batch-issues"]')?.textContent ?? ''))
  check(`${tag}：批次逐列檢查，三筆可以、一筆標紅`, (await text('batch-summary')).includes('3 筆可以產生') && (await text('batch-issues')).includes('應該是 1'), await text('batch-summary'))
  check(`${tag}：批次頁沒有左右捲動`, await noSideScroll())
  await shot('batch-check', true)
  await press($('batch-on-error-skip'))
  const zip = await save($('batch-download'))
  const files = unzip(zip.data)
  const read = await Promise.all(files.map((f) => readUpca(f.data)))
  check(`${tag}：ZIP 裡三張都讀得回來`, read.join() === '614141123452,614141234561,036000291452', files.map((f) => f.name).join('、'))

  await press(page.locator('label', { has: page.locator('[data-test="batch-format-svg"]') }))
  const svgZip = unzip((await save($('batch-download'))).data)
  const svgRead = await Promise.all(svgZip.map((f) => readUpca(f.data, 400)))
  check(`${tag}：改選 SVG，ZIP 裡三張也讀得回來、條高達到標準`, svgZip.every((f) => f.name.endsWith('.svg') && barHeights(f.data.toString())[0] >= 22.85) && svgRead.join() === '614141123452,614141234561,036000291452', svgZip.map((f) => f.name).join('、'))

  await $('batch-paste').fill('36000291452\n36000291469')
  await page.waitForFunction(() => document.querySelector('[data-test="batch-had-check-digit"]'))
  check(`${tag}：整批少了開頭的 0 會提醒`, (await text('batch-had-check-digit')).includes('請把 0 補回去'))
  await $('batch-paste').fill('036000291452\n614141123452')
  await press(page.locator('label', { has: $('batch-sym-ean13') }))
  await page.waitForFunction(() => /UPC-A/.test(document.querySelector('[data-test="batch-had-check-digit"]')?.textContent ?? ''))
  check(`${tag}：整批 UPC-A 選成 EAN-13 會提醒`, (await text('batch-had-check-digit')).includes('2 筆的 12 位數字符合 UPC-A 的檢查碼規則'))
  await shot('batch-reminder')
  await press(page.locator('label', { has: $('batch-sym-upca') }))
  await press(page.getByText('印成 A4 標籤紙', { exact: true }).first())
  const printButton = page.getByRole('button', { name: /列印標籤/ }).first()
  await printButton.waitFor()
  await page.waitForTimeout(400)
  check(`${tag}：UPC-A 可以印成標籤紙`, await printButton.isEnabled())
  const label = await page.evaluate(() => document.querySelector('.label-print-area')?.textContent?.includes('614141123452') ?? false)
  check(`${tag}：標籤上印的是 12 位號碼`, label)
  await shot('batch-labels', true)
  // 切成列印的樣子：碼真的印得出來、窄條不小於 0.264 mm，拍下來讀得回同一個號碼
  await page.setViewportSize({ width: 1280, height: 1200 }) // 紙張比手機寬，太窄右邊那格會被切掉
  await page.emulateMedia({ media: 'print' })
  const printed = page.locator('.label-print-area svg')
  const mm = await printed.first().evaluate((el) => (el.getBoundingClientRect().width / 96) * 25.4)
  const labels = []
  for (let i = 0; i < Math.min(2, await printed.count()); i++) labels.push(await readUpca(await printed.nth(i).screenshot()))
  check(`${tag}：列印的標籤讀得回來，寬度不小於標準的 80%`, labels.join() === '036000291452,614141123452' && mm >= 113 * 0.264 - 0.05, `${labels.join()} ${mm.toFixed(2)} mm`)
  // 號碼也要印得出來：在列印的樣子下，同一格裡看得到的字跟那一格的條碼是同一個號碼
  const shown = await page.locator('.label-print-area .label-cell:has(svg)').evaluateAll((cells) => cells.slice(0, 2).map((cell) => [...cell.querySelectorAll('.label-line')].filter((el) => {
    const box = el.getBoundingClientRect()
    const frame = cell.getBoundingClientRect()
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.width > 5 && box.height > 3 && box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1
  }).map((el) => el.textContent.trim()).join('/')))
  check(`${tag}：列印的標籤上看得到同一個號碼`, shown.length === 2 && shown.every((t, i) => t.split('/').includes(labels[i])), shown.join())
  await page.emulateMedia({ media: null })
  await page.setViewportSize(device.viewport)

  // 掃描器：讀剛剛下載的圖
  await page.goto(`${BASE}/scan/`, { waitUntil: 'load' })
  await page.waitForTimeout(300)
  await $('scan-file-input').setInputFiles({ name: 'upca.png', mimeType: 'image/png', buffer: png.data })
  await $('scan-single').waitFor()
  check(`${tag}：掃描器讀成前面多一個 0 的 EAN-13`, (await text('scan-format')).includes('EAN-13') && (await text('scan-result-text')).includes('0614141234561'), await text('scan-result-text'))

  check(`${tag}：沒有錯誤、沒有上傳`, problems.length === 0, problems.slice(0, 3).join(' / '))
  await context.close()
}

/* ---------- 主程式 ---------- */

const { chromium, webkit } = loadPlaywright()
const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
const browsers = []
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${BASE}/barcode/`).then((r) => r.ok, () => false)
    if (up) break
    if (i > 60) throw new Error('vite preview 沒有起來')
    await new Promise((r) => setTimeout(r, 250))
  }
  const chrome = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
  const safari = await webkit.launch()
  browsers.push(chrome, safari)
  const devices = [
    { name: '390', viewport: { width: 390, height: 664 }, touch: true },
    { name: '1280', viewport: { width: 1280, height: 800 }, touch: false },
  ]
  await Promise.all([['chrome', chrome], ['webkit', safari]].flatMap(([name, b]) => devices.map((d) => run(b, name, d).catch((e) => check(`${name} ${d.name}：走完整個流程`, false, e.message.split('\n')[0])))))
} finally {
  await Promise.all(browsers.map((b) => b.close()))
  server.kill()
}
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} 通過`)
process.exit(failed ? 1 : 0)
