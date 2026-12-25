#!/usr/bin/env node
/**
 * 存出來的圖不能是空白的（build 之後跑，不綁進 build）：
 *
 *     npm run build && PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/blank-image-page.mjs
 *
 * 瀏覽器負責畫圖的行程當掉、或被系統關掉時，畫好的 canvas 會變回整塊透明，網頁收不到通知。等它自己發生不穩定，
 * 所以這裡直接把畫布清空：「放著的那一塊」用清空預覽，「剛畫好就不見」用畫完馬上清掉。
 *
 * - 存出來的每一張都用另一套解碼程式讀回來，內容要跟輸入的一樣。
 * - 複製換成假的剪貼簿，不會動到這台電腦的。
 * - `DIST=<別的 dist>` 可以拿沒修過的產物當對照：清空、不見的那幾項都要失敗才對。`ONLY=webkit` 只跑一種。
 * - 網頁用正式網址開，內容由 dist 回；其他網站的請求一律擋掉，不會進統計。
 */
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DIST = resolve(process.env.DIST ?? join(ROOT, 'dist'))
const HOST = 'www.pocketool.app'

const wasm = readFileSync(join(ROOT, 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'))
prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) } })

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
  let file = join(DIST, decodeURIComponent(pathname))
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html')
    return { status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) }
  } catch {
    return { status: 404, contentType: 'text/plain', body: '' }
  }
}

/** 圖裡的內容；整張透明、或讀不到就說明 */
async function read(bytes) {
  const image = sharp(bytes).ensureAlpha()
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })
  if (!data.some(Boolean)) return '整張空白'
  const { data: flat } = await sharp(bytes).flatten({ background: '#fff' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const found = await readBarcodes({ data: new Uint8ClampedArray(flat), width: info.width, height: info.height }, { tryHarder: true })
  return found.map((f) => f.text).join('|') || '讀不到'
}

/** ZIP 裡的檔案（本站自己打包的，沒有加密；大小從中央目錄拿） */
function unzip(buf) {
  const files = []
  for (let at = buf.indexOf('PK\x01\x02', 0, 'latin1'); at >= 0 && buf.readUInt32LE(at) === 0x02014b50;) {
    const [method, size, nameLen, extra, comment, start] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32), buf.readUInt32LE(at + 42)]
    const from = start + 30 + buf.readUInt16LE(start + 26) + buf.readUInt16LE(start + 28)
    const body = buf.subarray(from, from + size)
    files.push({ name: buf.subarray(at + 46, at + 46 + nameLen).toString('utf8'), data: method ? inflateRawSync(body) : body })
    at += 46 + nameLen + extra + comment
  }
  return files
}

/**
 * 頁面載入前就放進去。`__lose` 是接下來幾次「畫好就不見」（以每一塊畫布算一次），`__wipe` 清空畫面上的預覽。
 * 清空走原本的 clearRect，不經過被換掉的函式。
 */
function plant() {
  const proto = CanvasRenderingContext2D.prototype
  const clear = proto.clearRect
  const wipe = (canvas) => clear.call(canvas.getContext('2d'), 0, 0, canvas.width, canvas.height)
  window.__lose = 0
  window.__wipe = () => {
    const canvas = document.querySelector('[data-test=qr-container] canvas')
    if (!canvas) throw new Error('沒有預覽')
    wipe(canvas)
  }
  window.__previewBlank = () => {
    const canvas = document.querySelector('[data-test=qr-container] canvas')
    return !canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean)
  }
  // 存檔的前一刻不見：每一塊畫布最多算一次，同一張圖存完再看時才會是空的
  const lost = new WeakSet()
  for (const name of ['toDataURL', 'toBlob']) {
    const save = HTMLCanvasElement.prototype[name]
    HTMLCanvasElement.prototype[name] = function (...args) {
      const key = this.getContext('2d')
      if (window.__lose > 0 && !lost.has(key)) { window.__lose -= 1; lost.add(key) }
      if (lost.has(key)) wipe(this)
      return save.apply(this, args)
    }
  }
  window.__copied = null
  window.__writes = 0
  window.ClipboardItem = class { constructor(items) { this.items = items } }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async write([item]) {
    window.__writes += 1
    const blob = await item.items['image/png']
    window.__copied = [...new Uint8Array(await blob.arrayBuffer())]
  } } })
}

const t = (page, id) => page.locator(`[data-test=${id}]`).first()
const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${detail})`}`)
}

async function open(browser, path, options = {}) {
  const context = await browser.newContext({ locale: 'zh-TW', serviceWorkers: 'block', acceptDownloads: true, ...options })
  await context.addInitScript(plant)
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:') return route.continue()
    if (url.hostname !== HOST || url.pathname.startsWith('/cdn-cgi/')) return route.abort()
    return route.fulfill(fromDist(url.pathname)).catch(() => {})
  })
  const page = await context.newPage()
  await page.goto(`https://${HOST}/qrcode-studio${path}`)
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, { timeout: 30_000 })
  return page
}
/** 按下去拿到的檔案；2.5 秒內沒有下載就是 null */
async function save(page, button) {
  const waiting = page.waitForEvent('download', { timeout: 2500 }).catch(() => null)
  await button.click()
  const download = await waiting
  return download && { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) }
}
const content = async (file) => (file ? `${file.name} ${await read(file.bytes)}` : '沒有下載')
/** 顏色是畫上去的，畫布的預覽要等圖載好 */
const drawn = (page) => page.waitForFunction(() => document.querySelector('[data-test=qr-container] canvas') && !window.__previewBlank())

const FAILED = '沒有畫出來，所以沒有下載'
const TEXT = 'https://example.com/a?b=1'

async function fill(page, text = TEXT) {
  await page.locator('main textarea').first().fill(text)
  await drawn(page)
}

const GROUPS = {
  async '預覽那一塊清空之後才按'(browser, say) {
    const page = await open(browser, '/text/')
    await fill(page)
    for (const [id, name] of [['dl-png', 'qrcode.png'], ['dl-jpg', 'qrcode.jpeg']]) {
      await page.evaluate(() => window.__wipe())
      const got = await content(await save(page, t(page, id)))
      say(name, got === `${name} ${TEXT}`, got)
    }
    await page.evaluate(() => window.__wipe())
    // 用程式按：按完那一行還沒讓出去，這時已經呼叫過，才是在點擊的同一個流程裡送出的（iPhone 只收這種）
    say('複製是在點擊當下送出的', await page.evaluate(() => { document.querySelector('[data-test=dl-copy]').click(); return window.__writes === 1 }))
    await page.waitForFunction(() => window.__copied, null, { timeout: 5000 }).catch(() => {})
    const copied = await page.evaluate(() => window.__copied)
    const got = copied ? await read(Buffer.from(copied)) : '沒有複製'
    say('複製', got === TEXT, got)
    await page.waitForTimeout(300)
    say('按完之後預覽也補回來', !(await page.evaluate(() => window.__previewBlank())))
    await t(page, 'transparent').evaluate((el) => el.click())
    await page.waitForTimeout(300)
    await drawn(page)
    for (const [id, name] of [['dl-png', 'qrcode.png'], ['dl-jpg', 'qrcode.jpeg']]) {
      await page.evaluate(() => window.__wipe())
      const file = await save(page, t(page, id))
      const text = await content(file)
      const corner = file && (await sharp(file.bytes).ensureAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer())
      say(`透明背景 ${name}`, text === `${name} ${TEXT}` && corner[3] === (name.endsWith('png') ? 0 : 255), `${text}，左上角 ${corner && [...corner]}`)
    }
    await page.context().close()
  },

  async '剛畫好就不見一次'(browser, say) {
    const page = await open(browser, '/text/')
    await fill(page)
    for (const [id, name] of [['dl-png', 'qrcode.png'], ['dl-jpg', 'qrcode.jpeg']]) {
      await page.evaluate(() => { window.__lose = 1 })
      const got = await content(await save(page, t(page, id)))
      say(name, got === `${name} ${TEXT}`, got)
    }
    await page.goto(`https://${HOST}/qrcode-studio/barcode/`)
    await t(page, 'bc-value').fill('ABC-12345')
    await page.evaluate(() => { window.__lose = 1 })
    const barcode = await content(await save(page, t(page, 'dl-png')))
    say('條碼 PNG', barcode === 'barcode.png ABC-12345', barcode)

    await page.goto(`https://${HOST}/qrcode-studio/batch/`)
    await t(page, 'batch-paste').fill(['編號', ...Array.from({ length: 12 }, (_, i) => `TP-${1001 + i}`)].join('\n'))
    await page.locator('label', { has: page.locator('input[type=radio][value=png]') }).first().click()
    await page.evaluate(() => { window.__lose = 1 })
    const zip = await save(page, t(page, 'batch-download'))
    const files = zip ? unzip(zip.bytes).filter((f) => f.name.endsWith('.png')) : []
    const wrong = []
    for (const f of files) if ((await read(f.data)) !== f.name.replace(/\.png$/, '')) wrong.push(f.name)
    say('批次 ZIP 12 張都讀得回來', files.length === 12 && !wrong.length, `${files.length} 張，不對的 ${wrong.join('、')}`)
    await page.context().close()
  },

  async '一直畫不出來'(browser, say) {
    const page = await open(browser, '/text/')
    await fill(page)
    for (const id of ['dl-png', 'dl-jpg']) {
      await page.evaluate(() => { window.__lose = 99 })
      const file = await save(page, t(page, id))
      say(`${id}：不給檔案，說明原因`, !file && (await t(page, 'copy-status').innerText()).includes(FAILED), await content(file))
    }
    await t(page, 'dl-copy').click()
    await page.waitForTimeout(800)
    say('複製：說明沒有成功', (await t(page, 'copy-status').innerText()).includes('複製沒有成功') && !(await page.evaluate(() => window.__copied)))
    const svg = await save(page, t(page, 'dl-svg'))
    say('SVG 照樣下載', svg?.name === 'qrcode.svg' && (await read(await sharp(svg.bytes).png().toBuffer())) === TEXT)
    await page.evaluate(() => { window.__lose = 0 })
    const again = await content(await save(page, t(page, 'dl-png')))
    say('之後畫得出來：檔案是對的，說明收掉', again === `qrcode.png ${TEXT}` && !(await t(page, 'copy-status').innerText()).trim(), again)

    await page.goto(`https://${HOST}/qrcode-studio/barcode/`)
    await t(page, 'bc-value').fill('ABC-12345')
    await page.evaluate(() => { window.__lose = 99 })
    const barcode = await save(page, t(page, 'dl-png'))
    say('條碼：不給檔案，說明原因', !barcode && (await page.locator('main').innerText()).includes(FAILED), await content(barcode))

    await page.goto(`https://${HOST}/qrcode-studio/batch/`)
    await t(page, 'batch-paste').fill('編號\nTP-1\nTP-2')
    await page.locator('label', { has: page.locator('input[type=radio][value=png]') }).first().click()
    await page.evaluate(() => { window.__lose = 99 })
    const zip = await save(page, t(page, 'batch-download'))
    say('批次：不給 ZIP，說明原因', !zip && (await page.locator('main').innerText()).includes('沒有畫出圖片'), zip?.name)
    await page.context().close()
  },

  async '手機：從背景回來'(browser, say) {
    const page = await open(browser, '/text/', { viewport: { width: 390, height: 844 }, hasTouch: true })
    await fill(page)
    const leave = (hidden) => page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value })
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    await leave(true)
    await page.evaluate(() => window.__wipe())
    await page.waitForTimeout(200)
    say('清空之後預覽真的是空的', await page.evaluate(() => window.__previewBlank()))
    await leave(false)
    await page.waitForTimeout(900)
    say('回來之後預覽畫回來', !(await page.evaluate(() => window.__previewBlank())))
    const got = await content(await save(page, page.locator('[data-test=dock-png]')))
    say('預覽列下載的內容是對的', got === `qrcode.png ${TEXT}`, got)
    await page.context().close()
  },
}

const pw = loadPlaywright()
const launch = {
  webkit: () => pw.webkit.launch(),
  chromium: () => pw.chromium.launch().catch(() => pw.chromium.launch({ channel: 'chrome' })),
}
await Promise.all(Object.keys(launch).filter((e) => !process.env.ONLY || process.env.ONLY === e).map(async (engine) => {
  const browser = await launch[engine]()
  await Promise.all(Object.entries(GROUPS).map(async ([group, run]) => {
    try {
      await run(browser, (name, ok, detail) => check(`[${engine}] ${group}：${name}`, ok, detail))
    } catch (e) {
      check(`[${engine}] ${group}`, false, e.message.split('\n')[0])
    }
  }))
  await browser.close()
}))
const passed = results.filter(Boolean).length
console.log(`${passed}/${results.length} 通過`)
process.exit(passed === results.length ? 0 : 1)
