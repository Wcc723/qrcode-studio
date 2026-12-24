#!/usr/bin/env node
/**
 * EAN-13、EAN-8 條高與數字排法的驗收（build 之後跑，不綁進 build）：
 *
 *     npm run build && node tests/e2e/ean-height-page.mjs
 *     EAN_PAGE_PORT=4613 EAN_PAGE_SHOTS=/tmp/shots PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/ean-height-page.mjs
 *
 * - 用 `vite preview` 開建置好的 dist（預設 port 4612，--strictPort），跑完關掉。
 * - Chrome 與 WebKit、手機（390 × 664、觸控）與電腦（1280 × 800）四種組合同時跑，把主要操作從頭走到尾：
 *   條碼產生器輸入號碼、手機橫放（568 × 320）看預覽、下載 PNG 與 SVG；批次貼上、下載 ZIP、印成標籤紙；再把下載的圖丟回掃描器。
 * - 下載的每一張圖都用自架的 zxing-wasm 讀回來，號碼要一字不差；SVG 照檔案寫的毫米、PNG 照寬度的比例量條高與護線。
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
const PORT = Number(process.env.EAN_PAGE_PORT ?? 4612)
const SHOTS = process.env.EAN_PAGE_SHOTS ?? ''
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

const pixelsOf = (file, density) => sharp(file, density ? { density } : {}).flatten({ background: '#ffffff' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

/** 讀回來的號碼；格式不是 EAN-13、EAN-8 的會連格式一起寫出來 */
async function read(file, density) {
  const { data, info } = await pixelsOf(file, density)
  const found = await readBarcodes({ data: new Uint8ClampedArray(data), width: info.width, height: info.height, colorSpace: 'srgb' }, { formats: ['EAN13', 'EAN8'] })
  return found.map((r) => (r.format === (r.text.length === 8 ? 'EAN8' : 'EAN13') ? r.text : `${r.format}:${r.text}`)).join('|')
}

/** PNG 的條高（mm）：圖片寬度就是標準總寬。量第一條護線與它右邊第一條資料線各有多高 */
async function pngHeights(file, sym) {
  const { data, info } = await pixelsOf(file)
  const px = info.width / sym.modules
  const run = (x) => {
    let y = 0
    while (y < info.height && data[(y * info.width + x) * 4] < 128) y++
    return y
  }
  const at = (m) => Math.floor((sym.quiet + m + 0.5) * px)
  let bar = 3
  while (run(at(bar)) === 0) bar++
  const mm = (n) => (n * sym.widthMm) / info.width
  return [mm(run(at(bar))), mm(run(at(0)))]
}

/** SVG 裡每一種條高（mm），由矮到高；第一個 rect 是白底 */
function barHeights(svg) {
  const [, w, vw] = /width="([\d.]+)mm"[^>]*viewBox="0 0 ([\d.]+)/.exec(svg)
  const all = [...svg.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="([\d.]+)"/g)].map((m) => Number(m[1]))
  return [...new Set(all)].sort((a, b) => a - b).map((h) => (h * w) / vw)
}

/**
 * 底下的數字真的畫出來了，不是只有條碼讀得回來：每一位在自己那組直條下面都有墨，
 * 離直條至少半格、離護線兩側留空，也不碰到圖的左右與下緣。回傳哪裡不對，空字串是都對。
 */
async function digitsProblem(file, sym, density) {
  const { data, info } = await pixelsOf(file, density)
  const px = info.width / sym.modules
  const ink = (m0, m1, y0, y1) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(info.height, y1); y++) for (let x = Math.max(0, Math.ceil(m0 * px)); x < Math.min(info.width, m1 * px); x++) if (data[(y * info.width + x) * 4] < 128) return true
    return false
  }
  const from = Math.ceil(sym.barMm / 0.33) * px + 1
  const out = []
  sym.digits.forEach((at, i) => { if (!ink(sym.quiet + at - 2.5, sym.quiet + at + 2.5, from, info.height)) out.push(`第 ${i + 1} 位沒有畫出來`) })
  for (const [a, b] of sym.groups) if (ink(sym.quiet + a + 0.3, sym.quiet + b - 0.3, from, from + px / 2 - 1)) out.push('數字離直條不到半格')
  for (const [a, b] of sym.groups) for (const m of [a, b - 0.25]) if (ink(sym.quiet + m + 0.05, sym.quiet + m + 0.2, from, info.height)) out.push('數字碰到護線')
  if (ink(0, 0.3, 0, info.height) || ink(sym.modules - 0.3, sym.modules, 0, info.height) || ink(0, sym.modules, info.height - px * 0.3, info.height)) out.push('數字碰到圖的邊')
  return out.join('、')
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

/** 標準條高與總寬：GS1 General Specifications Release 26.0 5.2.3（2026-12-24 查核）；quiet 是左邊留白幾格，digits 是每一位數字的中心 */
const cells = (start, count) => Array.from({ length: count }, (_, i) => start + i * 7 + 3.5)
const SYMS = [
  { id: 'ean13', typed: '471008833123', value: '4710088331236', list: ['4710088331236', '2000000000015'], barMm: 22.85, widthMm: 37.29, modules: 113, quiet: 11, digits: [-7, ...cells(3, 6), ...cells(50, 6)], groups: [[3, 45], [50, 92]] },
  { id: 'ean8', typed: '5512345', value: '55123457', list: ['55123457', '96385074'], barMm: 18.23, widthMm: 26.73, modules: 81, quiet: 7, digits: [...cells(3, 4), ...cells(36, 4)], groups: [[3, 31], [36, 64]] },
]
/** 條高達到標準、多不到一格，護線再往下 5 格（1.65 mm） */
const reaches = ([bar, guard], sym) => bar >= sym.barMm && bar < sym.barMm + 0.33 && Math.abs(guard - bar - 1.65) < 0.02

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
    await page.screenshot({ path: join(SHOTS, `ean-${engine}-${device.name}-${name}.png`), fullPage: full })
  }
  const printedDigits = async () => (await $('bc-svg').locator('text').allTextContents()).join('')
  const inView = (id) => $(id).evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight })

  // 條碼產生器
  await page.goto(`${BASE}/barcode/`, { waitUntil: 'load' })
  await page.waitForTimeout(300)
  let png
  for (const sym of SYMS) {
    await press($(`bc-sym-${sym.id}`))
    await $('bc-value').fill(sym.typed)
    await $('bc-notice').waitFor()
    await page.waitForFunction((v) => [...document.querySelectorAll('[data-test="bc-svg"] text')].map((t) => t.textContent).join('') === v, sym.value)
    check(`${tag} ${sym.id}：自動補上檢查碼，底下印完整號碼`, (await text('bc-notice')).includes(`完整號碼 ${sym.value}`) && (await printedDigits()) === sym.value)
    check(`${tag} ${sym.id}：頁面沒有左右捲動`, await noSideScroll())
    await page.evaluate(() => { const el = document.querySelector('[data-test="bc-symbology"]'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90) })
    await page.waitForTimeout(200) // 類型按鈕的顏色有 150 ms 的漸變
    check(`${tag} ${sym.id}：選類型、輸入與條碼在同一個畫面裡`, (await inView('bc-value')) && (await inView('bc-svg')))
    await shot(`barcode-${sym.id}`)
    // 手機橫放時畫面很矮：預覽不小於原圖一倍，數字看得清楚，整張還在同一個畫面裡
    await page.setViewportSize({ width: 568, height: 320 })
    await $('bc-svg').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80))
    await page.waitForTimeout(200)
    const flat = await $('bc-svg').locator('svg').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), natural: el.viewBox.baseVal.width, digit: Math.round((16 * r.width) / el.viewBox.baseVal.width) }
    })
    check(`${tag} ${sym.id}：手機橫放時預覽不小於原圖一倍，數字至少 16 px`, flat.w >= flat.natural && flat.digit >= 16 && flat.h <= 200 && (await noSideScroll()), JSON.stringify(flat))
    await shot(`barcode-flat-${sym.id}`)
    await page.setViewportSize(device.viewport)
    const svg = await save($('dl-svg'))
    const source = svg.data.toString()
    const bars = barHeights(source)
    check(`${tag} ${sym.id}：下載的 SVG 讀得回來，寬 ${sym.widthMm} mm`, (await read(svg.data, 400)) === sym.value && source.includes(`width="${sym.widthMm}mm"`))
    check(`${tag} ${sym.id}：SVG 的條高達到標準 ${sym.barMm} mm，護線再長 5 格`, reaches(bars, sym) && bars.length === 2, bars.map((b) => b.toFixed(2)).join('、'))
    const drawn = await digitsProblem(svg.data, sym, 400)
    check(`${tag} ${sym.id}：SVG 的每一位數字都在自己的位置`, drawn === '', drawn)
    png = await save($('dl-png'))
    const painted = await digitsProblem(png.data, sym)
    check(`${tag} ${sym.id}：PNG 的每一位數字都在自己的位置`, painted === '', painted)
    const pngBars = await pngHeights(png.data, sym)
    check(`${tag} ${sym.id}：下載的 PNG 讀得回來，條高的比例也對`, (await read(png.data)) === sym.value && reaches(pngBars, sym), `${png.name} ${pngBars.map((b) => b.toFixed(2)).join('、')}`)
  }

  // 批次
  for (const sym of SYMS) {
    await page.goto(`${BASE}/batch/`, { waitUntil: 'load' })
    await page.waitForTimeout(300)
    await $('batch-paste').fill(sym.list.join('\n'))
    await press(page.locator('label', { has: $(`batch-sym-${sym.id}`) }))
    await page.waitForFunction(() => /2 筆可以產生/.test(document.querySelector('[data-test="batch-summary"]')?.textContent ?? ''))
    check(`${tag} ${sym.id}：批次頁沒有左右捲動`, await noSideScroll())
    const files = unzip((await save($('batch-download'))).data)
    const got = await Promise.all(files.map((f) => read(f.data)))
    check(`${tag} ${sym.id}：ZIP 裡的 PNG 都讀得回來`, got.join() === sym.list.join(), files.map((f) => f.name).join('、'))
    const wrong = (await Promise.all(files.map((f) => digitsProblem(f.data, sym)))).filter(Boolean)
    check(`${tag} ${sym.id}：ZIP 裡的 PNG 每一位數字都在自己的位置`, wrong.length === 0, wrong[0])
    await press(page.locator('label', { has: page.locator('[data-test="batch-format-svg"]') }))
    const svgs = unzip((await save($('batch-download'))).data)
    const svgRead = await Promise.all(svgs.map((f) => read(f.data, 400)))
    check(`${tag} ${sym.id}：改選 SVG 也讀得回來、條高達到標準`, svgs.every((f) => f.name.endsWith('.svg') && reaches(barHeights(f.data.toString()), sym)) && svgRead.join() === sym.list.join(), svgs.map((f) => f.name).join('、'))
    await shot(`batch-${sym.id}`, true)

    await press(page.getByText('印成 A4 標籤紙', { exact: true }).first())
    const printButton = page.getByRole('button', { name: /列印標籤/ }).first()
    await printButton.waitFor()
    await page.waitForTimeout(400)
    check(`${tag} ${sym.id}：可以印成標籤紙`, await printButton.isEnabled())
    // 夠高的標籤（99 × 57 mm）：條高要到標準的比例；原本的 64 × 33.9 mm 放不下，會比較矮
    await $('label-sheet-select').selectOption('herwood-L5799')
    await page.waitForTimeout(300)
    await page.setViewportSize({ width: 1280, height: 1200 })
    await page.emulateMedia({ media: 'print' })
    const tall = await page.locator('.label-print-area svg').first().evaluate((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height].map((n) => (n / 96) * 25.4) })
    const tallRead = await read(await page.locator('.label-print-area svg').first().screenshot())
    const want = (sym.barMm * tall[0]) / sym.widthMm
    check(`${tag} ${sym.id}：夠高的標籤，條高到標準的比例`, tallRead === sym.list[0] && tall[1] >= want - 0.05 && tall[1] < want * 1.02, `${tall.map((n) => n.toFixed(2)).join(' × ')} mm，標準 ${want.toFixed(2)} mm`)
    await shot(`labels-tall-${sym.id}`)
    await page.emulateMedia({ media: null })
    await page.setViewportSize(device.viewport)
    await $('label-sheet-select').selectOption('herwood-L3464')
    await page.waitForTimeout(300)
    // 切成列印的樣子：碼真的印得出來，拍下來讀得回同一個號碼
    await page.setViewportSize({ width: 1280, height: 1200 }) // 紙張比手機寬，太窄右邊那格會被切掉
    await page.emulateMedia({ media: 'print' })
    const printed = page.locator('.label-print-area svg')
    const size = await printed.first().evaluate((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height].map((n) => (n / 96) * 25.4) })
    const x = size[0] / sym.modules
    const labels = []
    for (let i = 0; i < Math.min(2, await printed.count()); i++) labels.push(await read(await printed.nth(i).screenshot()))
    check(`${tag} ${sym.id}：列印的標籤讀得回來，窄條不小於標準的 80%`, labels.join() === sym.list.join() && x >= 0.264 - 0.001, `${labels.join()} ${size.map((n) => n.toFixed(2)).join(' × ')} mm`)
    check(`${tag} ${sym.id}：標籤的條高不超過標準的比例`, size[1] <= (Math.ceil(sym.barMm / 0.33) + 0.2) * x, `窄條 ${x.toFixed(3)} mm，標準是 ${((sym.barMm * x) / 0.33).toFixed(2)} mm`)
    const shown = await page.locator('.label-print-area .label-cell:has(svg)').evaluateAll((cells) => cells.slice(0, 2).map((cell) => [...cell.querySelectorAll('.label-line')].filter((el) => {
      const box = el.getBoundingClientRect()
      const frame = cell.getBoundingClientRect()
      return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.width > 5 && box.height > 3 && box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1
    }).map((el) => el.textContent.trim()).join('/')))
    check(`${tag} ${sym.id}：列印的標籤上看得到同一個號碼`, shown.length === 2 && shown.every((t, i) => t.split('/').includes(labels[i])), shown.join())
    await shot(`labels-${sym.id}`)
    await page.emulateMedia({ media: null })
    await page.setViewportSize(device.viewport)
  }

  // 掃描器：讀剛剛下載的圖
  await page.goto(`${BASE}/scan/`, { waitUntil: 'load' })
  await page.waitForTimeout(300)
  await $('scan-file-input').setInputFiles({ name: 'ean8.png', mimeType: 'image/png', buffer: png.data })
  await $('scan-single').waitFor()
  check(`${tag}：本站的掃描器也讀得回來`, (await text('scan-format')).includes('EAN-8') && (await text('scan-result-text')).includes(SYMS[1].value), await text('scan-result-text'))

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
