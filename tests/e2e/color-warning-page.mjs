#!/usr/bin/env node
/**
 * 顏色掃不到的提醒：從選顏色走到下載（build 之後跑，不綁進 build）：
 *
 *     npm run build && node tests/e2e/color-warning-page.mjs
 *     COLOR_PAGE_PORT=4691 COLOR_PAGE_SHOTS=/tmp/shots PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/color-warning-page.mjs
 *
 * - 用 `vite preview` 開建置好的 dist（預設 port 4690，--strictPort），跑完關掉。
 * - Chrome 與 WebKit、手機（390 × 664、觸控）與電腦（1280 × 800）四種組合同時跑。
 * - 兩種提醒都照樣可以下載，圖裡真的是選的顏色；改回掃得到的顏色提醒就收掉，下載的圖用自架的 zxing-wasm 讀回來。
 * - GA 與廣告的請求一律擋掉；不准有 POST；console 不准有錯誤。
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PORT = Number(process.env.COLOR_PAGE_PORT ?? 4690)
const SHOTS = process.env.COLOR_PAGE_SHOTS ?? ''
const BASE = `http://localhost:${PORT}/qrcode-studio`
const BLOCK = /googletagmanager|google-analytics|doubleclick|googlesyndication|adtrafficquality\.google|static\.cloudflareinsights\.com/
const CONTENT = 'https://example.com/color'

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

/** 左上角留白的顏色，和圖裡所有出現過的純色（邊緣的過渡色數量少，不算） */
async function colorsIn(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const count = new Map()
  for (let i = 0; i < data.length; i += 4) {
    const key = data[i + 3] === 0 ? 'transparent' : `#${data.subarray(i, i + 3).toString('hex')}`
    count.set(key, (count.get(key) ?? 0) + 1)
  }
  const corner = data[3] === 0 ? 'transparent' : `#${data.subarray(0, 3).toString('hex')}`
  const main = [...count].filter(([, n]) => n > info.width * info.height * 0.05).map(([k]) => k).sort()
  return `${corner} ${main.join()}`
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
  const colors = page.locator('input[type="color"]')
  const warning = page.locator('[data-test^="color-"]')
  const said = async () => ((await warning.count()) ? (await warning.first().getAttribute('data-test')) : '')
  const shot = async (name) => {
    if (!SHOTS) return
    mkdirSync(SHOTS, { recursive: true })
    await warning.first().scrollIntoViewIfNeeded().catch(() => {})
    await page.screenshot({ path: join(SHOTS, `color-${engine}-${device.name}-${name}.png`) })
  }
  const save = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), press(page.locator('[data-test="dl-png"]:visible').first())])
    return readFileSync(await d.path())
  }

  await page.goto(`${BASE}/`, { waitUntil: 'load' })
  await page.locator('input[type="url"]').first().fill(CONTENT)
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__)
  await page.locator('input[type="url"]').first().fill(CONTENT)
  check(`${tag}：預設顏色沒有提醒`, (await said()) === '')

  await colors.nth(0).fill('#ffff00')
  await warning.waitFor()
  check(`${tag}：黃色方塊會提醒明暗太接近`, (await said()) === 'color-faint' && (await warning.innerText()).includes('把方塊調深'), await said())
  const box = await page.evaluate(() => {
    const r = document.querySelector('[data-test^="color-"]').getBoundingClientRect()
    return { inside: r.left >= 0 && r.right <= innerWidth && r.height > 10, wide: document.documentElement.scrollWidth - innerWidth }
  })
  check(`${tag}：提醒看得到、沒有被切掉、頁面沒有橫向捲動`, box.inside && box.wide <= 0, JSON.stringify(box))
  await shot('faint')
  const faint = await colorsIn(await save())
  check(`${tag}：太淡照樣可以下載，圖裡是黃方塊白背景`, faint === '#ffffff #ffff00,#ffffff', faint)

  await colors.nth(0).fill('#ffffff')
  await colors.nth(1).fill('#000000')
  await page.locator('[data-test="color-inverted"]').waitFor()
  check(`${tag}：白方塊黑背景說的是反白`, (await said()) === 'color-inverted' && (await warning.count()) === 1)
  await shot('inverted')
  const inverted = await colorsIn(await save())
  check(`${tag}：反白照樣可以下載，圖裡是白方塊黑背景`, inverted === '#000000 #000000,#ffffff', inverted)

  await colors.nth(0).fill('#1e3a8a')
  await colors.nth(1).fill('#ffffff')
  await warning.waitFor({ state: 'detached' })
  check(`${tag}：改回深色方塊、白背景，提醒收掉`, (await said()) === '')

  await press(page.locator('[data-test="useGradient"]'))
  await colors.nth(2).fill('#ffff00')
  await warning.waitFor()
  check(`${tag}：漸層的另一端太淡也會提醒`, (await said()) === 'color-faint')
  await press(page.locator('[data-test="useGradient"]'))
  await warning.waitFor({ state: 'detached' })
  check(`${tag}：取消漸層，提醒收掉`, (await said()) === '')

  // 深藍方塊配黑背景會提醒；勾了透明，當成放在白紙上，提醒收掉，下載的留白是真的透明
  await colors.nth(1).fill('#000000')
  await warning.waitFor()
  await press(page.locator('[data-test="transparent"]'))
  await warning.waitFor({ state: 'detached' })
  const clear = await save()
  const see = await colorsIn(clear)
  check(`${tag}：改成透明背景，提醒收掉，下載的留白是透明的`, see === 'transparent #1e3a8a,transparent', see)
  const text = await read(clear)
  check(`${tag}：沒有提醒時下載的圖讀得回來`, text === CONTENT, text)

  check(`${tag}：沒有錯誤、沒有上傳`, problems.length === 0, problems.slice(0, 3).join(' / '))
  await context.close()
}

const { chromium, webkit } = loadPlaywright()
const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
const browsers = []
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${BASE}/`).then((r) => r.ok, () => false)) break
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
