#!/usr/bin/env node
/**
 * 電子名片的中文姓名（#32，build 之後跑，不綁進 build）：
 *
 *     npm run build && node tests/e2e/vcard-name-page.mjs
 *     VCARD_PAGE_PORT=4693 PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/vcard-name-page.mjs
 *
 * - 用 `vite preview` 開建置好的 dist（預設 port 4692，--strictPort），跑完關掉。
 * - Chrome 與 WebKit、手機（390 × 664、觸控）與電腦（1280 × 800）四種組合同時跑。
 * - 填姓名、下載、用自架的 zxing-wasm 讀回來比對 N 與 FN；再把圖丟進掃描頁，帶回表單，姓和名要在原來的欄位。
 * - 1.15.2 以前做的名片（顯示名稱是「小明 王」）掃了也要帶得回來。
 * - GA 與廣告的請求一律擋掉；不准有 POST；console 不准有錯誤。
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import qrcode from 'qrcode-generator'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PORT = Number(process.env.VCARD_PAGE_PORT ?? 4692)
const BASE = `http://localhost:${PORT}/qrcode-studio`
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

prepareZXingModule({ overrides: { wasmBinary: readFileSync(join(ROOT, 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm')).buffer } })
async function read(file) {
  const { data, info } = await sharp(file).flatten({ background: '#ffffff' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const found = await readBarcodes({ data: new Uint8ClampedArray(data), width: info.width, height: info.height, colorSpace: 'srgb' }, { formats: ['QRCode'] })
  return found.map((r) => r.text).join('|')
}

/** 1.14 版一字不差的輸出：顯示名稱是名在前、中間空一格 */
const OLD_CARD = ['BEGIN:VCARD', 'VERSION:3.0', 'N:王;小明;;;', 'FN:小明 王', 'TEL:0987123456', 'END:VCARD'].join('\n')
async function qrPng(text) {
  const qr = qrcode(0, 'M')
  qr.addData(String.fromCharCode(...new TextEncoder().encode(text)), 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const cells = Array.from({ length: n * n }, (_, i) => (qr.isDark(Math.floor(i / n), i % n) ? `<rect x="${(i % n) + 4}" y="${Math.floor(i / n) + 4}" width="1" height="1"/>` : '')).join('')
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${(n + 8) * 8}" height="${(n + 8) * 8}" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/>${cells}</svg>`)).png().toBuffer()
}

async function run(browser, engine, device) {
  const tag = `${engine} ${device.name}`
  const context = await browser.newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch && engine === 'chrome', acceptDownloads: true, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const problems = []
  page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text()) && problems.push(`console ${m.text()}`))
  page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`))
  await page.route(BLOCK, (r) => r.abort())
  page.on('request', (r) => !BLOCK.test(r.url()) && r.method() !== 'GET' && problems.push(`${r.method()} ${r.url()}`))
  const press = (locator) => (device.touch ? locator.tap() : locator.click())
  const first = page.getByRole('textbox', { name: '名', exact: true })
  const last = page.getByRole('textbox', { name: '姓', exact: true })
  const save = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), press(page.locator('[data-test="dl-png"]:visible').first())])
    return readFileSync(await d.path())
  }
  const ready = () => page.waitForFunction(() => document.querySelector('#app')?.__vue_app__)
  const line = (card, name) => card.split(/\r?\n/).find((l) => l.startsWith(`${name}:`)) ?? ''
  /** 把圖丟進掃描頁，按「帶回表單」，回傳表單裡的姓和名 */
  const scanBack = async (png) => {
    await page.goto(`${BASE}/scan/`, { waitUntil: 'load' })
    await ready()
    await page.locator('[data-test="scan-file-input"]').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: png })
    await press(page.locator('[data-test="scan-regenerate"]'))
    await first.waitFor()
    return `${await last.inputValue()}|${await first.inputValue()}`
  }

  await page.goto(`${BASE}/vcard/`, { waitUntil: 'load' })
  await ready()
  const spell = await page.locator('input:visible').evaluateAll((els) => els.filter((e) => !['color', 'checkbox', 'range', 'file'].includes(e.type)).map((e) => e.spellcheck))
  check(`${tag}：欄位都不做拼字檢查`, spell.length >= 8 && spell.every((v) => v === false), `${spell.length} 欄`)

  let chinese
  for (const [family, given, shown] of [['王', '小明', '王小明'], ['山田', '太郎', '山田太郎'], ['Wang', 'Ming', 'Ming Wang'], ['王', 'Kevin', 'Kevin 王']]) {
    await last.fill(family)
    await first.fill(given)
    await page.waitForTimeout(300)
    const png = await save()
    const card = await read(png)
    chinese ??= png
    check(`${tag}：姓「${family}」名「${given}」，存進通訊錄顯示「${shown}」`, line(card, 'FN') === `FN:${shown}` && line(card, 'N').startsWith(`N:${family};${given};`), `${line(card, 'N')} ${line(card, 'FN')}`)
  }
  const back = await scanBack(chinese)
  check(`${tag}：掃剛做的中文名片，姓和名回到原來的欄位`, back === '王|小明', back)
  const old = await scanBack(await qrPng(OLD_CARD))
  check(`${tag}：掃以前做的名片也帶得回來`, old === '王|小明', old)
  await page.waitForTimeout(300)
  const again = await read(await save())
  check(`${tag}：以前的名片重做一張，顯示名稱改成「王小明」`, line(again, 'FN') === 'FN:王小明', line(again, 'FN'))

  check(`${tag}：沒有錯誤、沒有上傳`, problems.length === 0, problems.slice(0, 3).join(' / '))
  await context.close()
}

const { chromium, webkit } = loadPlaywright()
const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
const browsers = []
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${BASE}/vcard/`).then((r) => r.ok, () => false)) break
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
