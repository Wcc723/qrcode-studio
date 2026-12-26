#!/usr/bin/env node
/**
 * 批次產生：貼上常見的表格，下載 ZIP、拆開、每一張讀回來，跟該做成碼的那一欄逐字比對（build 之後跑，不綁進 build）：
 *
 *     npm run build && node tests/e2e/batch-columns-page.mjs
 *     BATCH_PAGE_TARGET=live PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/batch-columns-page.mjs
 *
 * - 題目是 test/fixtures/batch/tables.json。同一頁連續貼，不重新整理：上一份的選擇不能留到下一份。
 * - 答案只看題目檔，不看畫面選了哪一欄。分不出來的題目要不能下載，選了欄才做得出來。
 * - 桌機跑全部，手機跑三分之一。另外走一遍：使用者自己選過的欄、第一列沒有做成碼、Code 39、太長的條碼、掃描器。
 * - 網頁用正式網址開，內容由這支程式回（預設是 dist，live 是現在線上的版本）；其他網站的請求一律擋掉，不會進統計。
 * - BATCH_PAGE_OUT=資料夾：把每一張 PNG 和對照表（expect.json）存下來，可以再用別的解碼程式讀一次。
 *
 * Playwright 不是本 repo 的相依：用 PLAYWRIGHT_MODULE 指定，或裝在旁邊的專案裡。沒有內建的 Chromium 就用電腦上的 Chrome。
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const LIVE = process.env.BATCH_PAGE_TARGET === 'live'
const OUT = process.env.BATCH_PAGE_OUT
const HOST = 'www.pocketool.app'
const BASE = `https://${HOST}/qrcode-studio`
const TABLES = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/batch/tables.json'), 'utf8'))
const LONG = `https://example.com/forms/${'a'.repeat(99)}`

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

const results = []
function check(name, ok, detail = '') {
  results.push(Boolean(ok))
  if (!ok || !/^\[[^\]]+\] 題目/.test(name)) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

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
async function open(browser, options, path) {
  const context = await browser.newContext({ locale: 'zh-TW', serviceWorkers: 'block', acceptDownloads: true, ...options })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:') return route.continue()
    if (url.hostname !== HOST || url.pathname.startsWith('/cdn-cgi/')) return route.abort()
    return route.fulfill(LIVE ? await download(url.href.split('#')[0]) : fromDist(url.pathname))
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' })
  // 頁面是預先產生的 HTML，程式接手之前貼上不會有反應
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, { timeout: 30_000 })
  return { context, page, errors }
}

/* ---------- ZIP 與讀回 ---------- */

/** 只讀不壓縮的 ZIP（本站只寫這一種） */
function unzip(buf) {
  const eocd = buf.length - 22
  if (buf.readUInt32LE(eocd) !== 0x06054b50) throw new Error('ZIP 結尾不對')
  const out = []
  let p = buf.readUInt32LE(eocd + 16)
  for (let i = 0; i < buf.readUInt16LE(eocd + 10); i++) {
    const size = buf.readUInt32LE(p + 24)
    const nameLength = buf.readUInt16LE(p + 28)
    const local = buf.readUInt32LE(p + 42)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    out.push({ name: buf.toString('utf8', p + 46, p + 46 + nameLength), data: buf.subarray(start, start + size) })
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return out
}
async function read(png, formats) {
  const { data, info } = await sharp(png).flatten({ background: '#ffffff' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const found = await readBarcodes({ data: new Uint8ClampedArray(data), width: info.width, height: info.height }, { formats, tryHarder: true, maxNumberOfSymbols: 4 })
  return found.length === 1 ? found[0].text : `（讀到 ${found.length} 個碼）`
}
const saved = []
/** Chrome 同一頁一秒內下載超過 10 次，後面的會直接丟掉（空白頁也一樣，不是本站的程式）。真人按不到這麼快，測試要隔開 */
const DOWNLOAD_GAP = 120
const lastDownload = new WeakMap()
async function readZip(page, tag, formats = ['QRCode']) {
  if (await t(page, 'batch-download').isDisabled()) throw new Error(`${tag}：不能下載，${await t(page, 'batch-blocker').innerText().catch(() => '沒有寫原因')}`)
  await page.waitForTimeout(Math.max(0, DOWNLOAD_GAP - (Date.now() - (lastDownload.get(page) ?? 0))))
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }).catch(() => null), t(page, 'batch-download').click()])
  lastDownload.set(page, Date.now())
  if (!file) throw new Error(`${tag}：按了下載沒有檔案，${await t(page, 'batch-status').innerText().catch(() => '')}`)
  const files = unzip(readFileSync(await file.path()))
  const texts = await Promise.all(files.map((f) => read(f.data, formats)))
  if (OUT) {
    files.forEach((f, i) => {
      const name = `${tag}-${i + 1}.png`.replace(/[^\w.-]+/g, '_')
      writeFileSync(join(OUT, name), f.data)
      saved.push({ file: name, name: f.name, text: texts[i] })
    })
  }
  return { names: files.map((f) => f.name), texts }
}

/* ---------- 批次 ---------- */

const t = (page, id) => page.locator(`[data-test=${id}]`)
/** 選項的 input 藏在標籤裡，使用者按的是標籤 */
const choose = (page, id) => page.locator('label', { has: t(page, id) }).click()
const cell = (s) => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
const tsv = (rows) => rows.map((r) => r.map(cell).join('\t')).join('\r\n')

async function runTables(browser, name, options, tables) {
  const { context, page, errors } = await open(browser, options, '/batch/')
  await t(page, 'batch-qr-size').selectOption('300')
  let codes = 0
  for (const q of tables) {
    await t(page, 'batch-paste').fill(tsv(q.rows))
    let answers = [q.content, ...q.alsoOk]
    const chosen = Number(await t(page, 'batch-content-col').inputValue())
    if (chosen < 0) {
      const blocked = await t(page, 'batch-download').isDisabled()
      check(`[${name}] 題目 ${q.id} ${q.scene}：請使用者選，選之前不能下載`, answers.includes('ask') && blocked && await t(page, 'batch-ask-column').isVisible())
      // 選最後一個有字的欄
      const last = q.rows.at(-1).findLastIndex((c) => c.trim())
      await t(page, 'batch-content-col').selectOption(String(last))
      answers = [last]
    }
    const data = q.rows.slice(q.header ? q.titles + 1 : 0)
    const wanted = answers.filter((a) => a !== 'ask').map((a) => data.map((r) => (r[a] ?? '').trim()).filter(Boolean))
    // 有空格的表：略過那幾列，其他照做
    if (await t(page, 'batch-on-error-skip').count()) await t(page, 'batch-on-error-skip').check()
    const firsts = await t(page, 'batch-first-content').allTextContents()
    const got = await readZip(page, `${name}-${q.id}`)
    // 欄名認不出來、當成資料的：多做一張可以，少做不行
    const ok = wanted.some((w) => same(w, got.texts) || (q.headerKept && same(w, got.texts.slice(1))))
    check(`[${name}] 題目 ${q.id} ${q.scene}：每一張讀回來都是那一欄`, ok, ok ? '' : `讀到 ${JSON.stringify(got.texts.slice(0, 3))}`)
    check(`[${name}] 題目 ${q.id} ${q.scene}：畫面上的前 3 筆就是做出來的`, firsts.length === Math.min(3, got.texts.length) && firsts.every((f, i) => (f.includes('…') ? got.texts[i].startsWith(f.split('…')[0]) : f === got.texts[i])))
    codes += got.texts.length
    // 自己選過欄之後，下一份同樣欄數的會照用；每一題要驗的是自動判斷，所以先貼一份只有一欄字的，讓它忘掉
    if (chosen < 0) await t(page, 'batch-paste').fill('備註\n待確認')
  }
  check(`[${name}] ${tables.length} 份表格、${codes} 張碼，沒有錯誤`, codes > 0 && errors.length === 0, errors.join('；').slice(0, 160))
  await context.close()
}

async function runSteps(browser, name, options) {
  const { context, page, errors } = await open(browser, options, '/batch/')
  const paste = (text) => t(page, 'batch-paste').fill(text)
  const texts = async (tag, formats) => (await readZip(page, `${name}-${tag}`, formats)).texts
  await t(page, 'batch-qr-size').selectOption('300')

  await paste('名稱\t財產編號\n筆電\tTP-0001\n投影機\tTP-0002')
  check(`[${name}] 名稱在前、編號在後：做成碼的是編號`, same(await texts('asset'), ['TP-0001', 'TP-0002']))
  await paste('活動名稱\t活動內容\t報名網址\n插花\t認識花材\thttps://example.com/e/1\n烘焙\t做餅乾\thttps://example.com/e/2')
  check(`[${name}] 有「活動內容」也有「報名網址」：做成碼的是網址`, same(await texts('event'), ['https://example.com/e/1', 'https://example.com/e/2']))
  await paste('網址\t名稱\nhttps://example.com/c\t門市一\nhttps://example.com/d\t門市二')
  check(`[${name}] 同一頁再貼欄的順序相反的一份：還是網址`, same(await texts('swap'), ['https://example.com/c', 'https://example.com/d']))

  await t(page, 'batch-content-col').selectOption('1')
  check(`[${name}] 自己選了名稱欄：照做，並且提醒`, await t(page, 'batch-words').isVisible() && same(await texts('picked'), ['門市一', '門市二']))
  await paste('網址\t名稱\nhttps://example.com/x\t總店\nhttps://example.com/y\t分店\nhttps://example.com/z\t倉庫')
  check(`[${name}] 再貼欄名一樣的一份：照他選過的`, same(await texts('kept'), ['總店', '分店', '倉庫']))
  await paste('品名\t貨號\n綠茶\tG-01\n紅茶\tG-02')
  check(`[${name}] 換成另一種表（欄名不一樣）：重新判斷`, same(await texts('reset'), ['G-01', 'G-02']))

  // 沒有欄名、旁邊也有像編號的欄：先問；選過之後，下一班照選過的欄，下載鈕上面寫出來
  await paste('1130101\t王小明\tA1\n1130102\t李小華\tA2\n1130103\t陳大文\tA3')
  check(`[${name}] 學號旁邊有座位：請使用者選，選之前不能下載`, await t(page, 'batch-ask-column').isVisible() && await t(page, 'batch-download').isDisabled())
  await t(page, 'batch-content-col').selectOption('0')
  check(`[${name}] 選了學號：做成碼的是學號`, same(await texts('ask'), ['1130101', '1130102', '1130103']))
  await paste('1130201\t張家豪\tB1\n1130202\t林美玲\tB2\n1130203\t吳雅婷\tB3\n1130204\t周志明\tB4')
  const used = (await t(page, 'batch-download-column').innerText()).trim()
  check(`[${name}] 再貼下一班：照上次選的欄，下載鈕上面寫出來`, used === '照你上次選的第 1 欄（A 欄）做成碼：1130201、1130202、1130203…'
    && same(await texts('again'), ['1130201', '1130202', '1130203', '1130204']), used)

  // 只有一筆的清單整份換掉（試算表複製的尾端有換行）：重新判斷，不當成在框裡改字
  const usedNow = async () => (await t(page, 'batch-download-column').innerText()).trim()
  await paste('許雅晴\tA001\t門票\n')
  await t(page, 'batch-content-col').selectOption('2')
  await paste('周美玲\thttps://example.com/a\t飲料\n')
  check(`[${name}] 只有一筆的清單整份換掉：改用網址欄`, same(await texts('single'), ['https://example.com/a']), await usedNow())
  // 選了座位之後換成另一種表，再按復原：各用各的欄
  const students = '學號\t姓名\t座位\n1130101\t王小明\tA-01\n1130102\t李小華\tA-02'
  await paste(students)
  await t(page, 'batch-content-col').selectOption('2')
  await paste('財產編號\t名稱\t儲位\nTP-0012\t筆電\tB-01\nTP-0013\t投影機\tB-02')
  check(`[${name}] 選過座位再換成財產清單：用財產編號`, same(await texts('assets'), ['TP-0012', 'TP-0013']), await usedNow())
  await t(page, 'batch-paste').focus()
  await page.keyboard.press('ControlOrMeta+z')
  if (await t(page, 'batch-paste').inputValue() === students) check(`[${name}] 按復原回到名單：還是選過的座位`, (await usedNow()).startsWith('用第 3 欄（C 欄「座位」）'), await usedNow())
  else console.log(`（${name} 按復原沒有回到前一份，這一項沒驗）`)
  // 用鍵盤在框裡刪字、重打：選過的欄不動，改到一半不像網址也一樣
  await paste('編號\t網址\nA01\thttps://example.com/1')
  await t(page, 'batch-content-col').selectOption('0')
  await t(page, 'batch-paste').evaluate((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length) })
  for (let i = 0; i < 16; i += 1) await page.keyboard.press('Backspace')
  const half = [await t(page, 'batch-paste').inputValue(), await usedNow()]
  await page.keyboard.type('/example.com/9')
  const typed = [await t(page, 'batch-paste').inputValue(), await usedNow()]
  check(`[${name}] 在框裡刪字、重打網址：選過的欄不動`, !half[0].includes('://') && typed[0].endsWith('/example.com/9') && [half[1], typed[1]].every((u) => u === '用第 1 欄（A 欄「編號」）做成碼：A01'), JSON.stringify([half, typed]))

  const tableRows = Array.from({ length: 12 }, (_, i) => `${i + 1}\thttps://example.com/t/${i + 1}`)
  await paste(`吧台\thttps://example.com/t/bar\n${tableRows.join('\n')}`)
  const bar = await texts('bar')
  check(`[${name}] 第一列就有網址：13 列做 13 張，第一列沒有少`, bar.length === 13 && bar[0] === 'https://example.com/t/bar' && (await t(page, 'batch-count').innerText()).trim() === '貼了 13 列，會做 13 張。')
  await paste('外帶\nA1\nA2\nA3')
  const unsure = await t(page, 'batch-header-unsure').innerText()
  await t(page, 'batch-keep-first-row').click()
  check(`[${name}] 不確定的第一列：寫出來，按一下就補上`, unsure.includes('「外帶」當成欄名，沒有做成碼') && same(await texts('first-row'), ['外帶', 'A1', 'A2', 'A3']))
  await paste('學號 Student ID\t姓名 Name\nA區/3F/14\t王小明\nA區/3F/15\t陳大文')
  check(`[${name}] 兩欄都是中英並列的欄名：不做成碼，寫出來`, (await t(page, 'batch-header-unsure').innerText()).includes('「學號 Student ID、姓名 Name」當成欄名，沒有做成碼') && same(await texts('both-header'), ['A區/3F/14', 'A區/3F/15']))
  await paste('學號 Student ID\nA區/3F/14\nA區/3F/15')
  const asked = await t(page, 'batch-header-ask').innerText()
  const kept = await texts('ask-kept')
  await t(page, 'batch-skip-first-row').click()
  check(`[${name}] 可能是欄名的第一列：先照做並問一句，按「是欄名」才拿掉`, asked.includes('「學號 Student ID」是欄名嗎') && same(kept, ['學號 Student ID', 'A區/3F/14', 'A區/3F/15'])
    && same(await texts('ask-skipped'), ['A區/3F/14', 'A區/3F/15']) && !(await t(page, 'batch-header-ask').count()))
  // 自己勾的「第一列是欄名」：用鍵盤刪掉那一列、打回來、上面多打一列、改成別的字，寫的都是當時的第一列
  const goods = ['手作皮件', '乾燥花束', '木質餐具', '羊毛圍巾']
  const caret = (from, to = from) => t(page, 'batch-paste').evaluate((el, at) => { el.focus(); el.setSelectionRange(...at) }, [from, to])
  const box = () => t(page, 'batch-paste').inputValue()
  const told = async (row, made) => (await t(page, 'batch-count').innerText()).includes(`會做 ${made} 張：第 1 列「${row}」是欄名`)
    && (await t(page, 'batch-header-unsure').innerText()).includes(`第 1 列「${row}」當成欄名，沒有做成碼`)
  // 勾選框下面那句整個在畫面裡，沒有捲
  const inView = () => t(page, 'batch-header-unsure').evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })
  for (const list of [['商品', ...goods], ['商品', ...Array.from({ length: 40 }, (_, i) => `手作皮件 ${i + 1} 號`)]]) {
    await paste('')
    await paste(list.join('\n'))
    // 最差的情形：勾選框剛好在畫面最底下
    await t(page, 'batch-has-header').evaluate((el) => scrollBy({ top: el.getBoundingClientRect().bottom - innerHeight + 1, behavior: 'instant' }))
    const at = await t(page, 'batch-has-header').boundingBox()
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
    const ticked = await inView()
    await caret(0, 3)
    await page.keyboard.press('Backspace')
    const cut = await inView()
    await paste([list[1], '香氛蠟燭', '陶瓷杯盤'].join('\n'))
    check(`[${name}] ${list.length - 1} 筆，勾完、刪第一列、換一份：不用捲就看得到哪一列沒做`, ticked && cut && await inView(), JSON.stringify([ticked, cut]))
  }
  // 空間夠的時候，勾了不捲；按「這一列也要做」，焦點回到勾選框
  await paste('')
  await paste(['商品', ...goods].join('\n'))
  await t(page, 'batch-has-header').evaluate((el) => scrollBy({ top: el.getBoundingClientRect().top - innerHeight / 3, behavior: 'instant' }))
  const before = await page.evaluate(() => scrollY)
  await t(page, 'batch-has-header').focus()
  await page.keyboard.press('Space')
  await t(page, 'batch-header-unsure').waitFor()
  const still = await page.evaluate(() => scrollY) === before
  await t(page, 'batch-keep-first-row').focus()
  await page.keyboard.press('Enter')
  const back = await t(page, 'batch-has-header').evaluate((el) => document.activeElement === el && !el.checked)
  check(`[${name}] 空間夠就不捲；按「這一列也要做」，焦點回到勾選框`, still && back, JSON.stringify([still, back]))
  await paste('商品')
  if (!(await t(page, 'batch-has-header').isChecked())) await t(page, 'batch-has-header').check()
  check(`[${name}] 只有欄名那一列：說還沒有資料`, (await t(page, 'batch-blocker').innerText()) === '現在只有欄名，還沒有可以做成碼的資料。')
  await paste(['商品', ...goods].join('\n'))
  await t(page, 'batch-has-header').check()
  await caret(0, 3)
  await page.keyboard.press('Backspace')
  check(`[${name}] 刪掉自己勾的欄名：頂上來的那一筆沒做，寫出來`, await box() === goods.join('\n') && await told('手作皮件', 3) && same(await texts('header-gone'), goods.slice(1)))
  await caret(0) // 下載完，游標不在框裡了
  await page.keyboard.type('商品')
  await page.keyboard.press('Enter')
  check(`[${name}] 把欄名打回來：4 張，寫出來`, await box() === ['商品', ...goods].join('\n') && await told('商品', 4) && same(await texts('header-back'), goods))
  await caret(0)
  await page.keyboard.type('新的一列')
  await page.keyboard.press('Enter')
  const above = await told('新的一列', 5)
  await caret(0, 5)
  await page.keyboard.press('Delete')
  check(`[${name}] 上面多打一列再刪掉：寫的字跟著換，最後還是 4 張`, above && await told('商品', 4) && same(await texts('header-above'), goods))
  await caret(0, 2)
  await page.keyboard.insertText('皮革鑰匙圈')
  const changed = await told('皮革鑰匙圈', 4)
  await t(page, 'batch-keep-first-row').click()
  check(`[${name}] 欄名那一列改成一筆資料：寫出來，按「這一列也要做」就補上`, changed && !(await t(page, 'batch-header-unsure').count())
    && same(await texts('header-data'), ['皮革鑰匙圈', ...goods]))
  // 欄名加字、底下多一列同樣的字、刪掉第一列再分兩次打回來
  await paste(['座位', ...goods].join('\n'))
  await t(page, 'batch-has-header').check()
  await caret(2)
  await page.keyboard.insertText('清單')
  await caret((await box()).length)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('座位清單')
  await caret(0, 5)
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Enter')
  await caret(0)
  await page.keyboard.insertText('座位')
  await page.keyboard.insertText('清單')
  check(`[${name}] 欄名改過字、底下又有同樣的字，刪掉再打回來：5 張，寫出來`, await box() === ['座位清單', ...goods, '座位清單'].join('\n')
    && await told('座位清單', 5) && same(await texts('header-twin'), [...goods, '座位清單']))
  // 整份換成剛好有同樣字的清單：重新判斷，一張都不少
  const rooms = ['教室', '會議室', '圖書室', '辦公室']
  await paste('教室\n林沛晴\n高子昂\n許若涵')
  await t(page, 'batch-has-header').check()
  await paste('辦公室\n教室\n圖書室\n會議室')
  await paste(rooms.join('\n'))
  check(`[${name}] 連換兩份、剛好有原本欄名的字：4 張都做`, same(await texts('header-swap'), rooms) && !(await t(page, 'batch-header-unsure').count()))

  await choose(page, 'batch-sym-code39')
  await paste('112/A01\nTP+G01\nTP-0001')
  check(`[${name}] Code 39 做不到的字：不做，說明原因並建議 Code 128`, await t(page, 'batch-download').isDisabled() && /「\/A」[\s\S]*Code 128/.test(await t(page, 'batch-issues').innerText()))
  await paste('TP-0001\nNT$500\n1/2\n+886-2\n50%')
  check(`[${name}] Code 39 做得到的字：讀回來一樣`, same(await texts('code39', ['Code39']), ['TP-0001', 'NT$500', '1/2', '+886-2', '50%']))
  await choose(page, 'batch-sym-code128')
  await paste('112/A01\nTP+G01\nTP-0001')
  check(`[${name}] 換成 Code 128：讀回來一樣`, same(await texts('code128', ['Code128']), ['112/A01', 'TP+G01', 'TP-0001']))
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`[${name}] 批次頁沒有橫向捲動、沒有錯誤`, wide <= 0 && errors.length === 0, errors.join('；').slice(0, 160))
  await context.close()

  const barcode = await open(browser, options, '/barcode/')
  await choose(barcode.page, 'bc-radio-code128')
  await t(barcode.page, 'bc-value').fill(LONG)
  check(`[${name}] 125 個字的網址做 Code 128：沒有被切短，擋下來寫超過幾個字`, (await t(barcode.page, 'bc-value').inputValue()) === LONG && (await t(barcode.page, 'bc-error').innerText()).includes('超過 45 個') && await t(barcode.page, 'dl-png').isDisabled())
  // 用貼的：以前是瀏覽器在貼上時切掉
  await t(barcode.page, 'bc-value').fill('')
  await t(barcode.page, 'bc-value').focus()
  await barcode.page.keyboard.insertText(LONG)
  check(`[${name}] 用鍵盤輸入法送進去也一樣`, (await t(barcode.page, 'bc-value').inputValue()) === LONG && await t(barcode.page, 'dl-png').isDisabled())
  await barcode.context.close()

  // 掃描器：外面做的 Code 39
  const scan = await open(browser, options, '/scan/')
  await scan.page.locator('#scan-file-input').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: await code39('112/A01') })
  await t(scan.page, 'scan-single').waitFor({ timeout: 20_000 })
  check(`[${name}] 掃 Code 39 的 112/A01：先給條碼上實際的字，另一種讀法寫在下面`, (await t(scan.page, 'scan-result-text').innerText()).trim() === '112/A01' && (await t(scan.page, 'scan-full-ascii').innerText()).includes('112!01'))
  await scan.context.close()
}

/** 自己畫 Code 39，不經過本站的編碼器：每個字 9 條，n 窄 w 寬 */
const CODE39 = { 0: 'nnnwwnwnn', 1: 'wnnwnnnnw', 2: 'nnwwnnnnw', '/': 'nwnwnnnwn', A: 'wnnnnwnnw', '*': 'nwnnwnwnn' }
async function code39(text) {
  let x = 40
  const bars = []
  for (const ch of `*${text}*`) {
    ;[...CODE39[ch]].forEach((c, i) => {
      const w = c === 'w' ? 9 : 3
      if (i % 2 === 0) bars.push(`<rect x="${x}" y="30" width="${w}" height="160"/>`)
      x += w
    })
    x += 3
  }
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${x + 40}" height="220"><rect width="100%" height="100%" fill="#fff"/>${bars.join('')}</svg>`)).png().toBuffer()
}

/* ---------- 跑 ---------- */

if (OUT) mkdirSync(OUT, { recursive: true })
const pw = loadPlaywright()
const DESKTOP = { viewport: { width: 1280, height: 800 } }
const PHONE = { viewport: { width: 390, height: 664 }, hasTouch: true }
const launch = {
  chromium: () => pw.chromium.launch().catch(() => pw.chromium.launch({ channel: 'chrome' })),
  webkit: () => pw.webkit.launch(),
}
const half = Math.ceil(TABLES.length / 2)
await Promise.all((process.env.BATCH_PAGE_BROWSERS ?? 'chromium,webkit').split(',').map(async (engine) => {
  const browser = await launch[engine]()
  try {
    const phone = { ...PHONE, ...(engine === 'chromium' ? { isMobile: true } : {}) }
    await Promise.all([
      runTables(browser, `${engine} 電腦 1`, DESKTOP, TABLES.slice(0, half)),
      runTables(browser, `${engine} 電腦 2`, DESKTOP, TABLES.slice(half)),
      runTables(browser, `${engine} 手機`, phone, TABLES.filter((_, i) => i % 3 === 0)),
      runSteps(browser, `${engine} 電腦`, DESKTOP),
      runSteps(browser, `${engine} 手機`, phone),
    ])
  } catch (e) {
    check(`[${engine}] 跑完`, false, e.message.split('\n')[0])
  } finally {
    await browser.close()
  }
}))
if (OUT) writeFileSync(join(OUT, 'expect.json'), JSON.stringify(saved))
const failed = results.filter((ok) => !ok).length
console.log(`${results.length - failed}/${results.length} 通過`)
process.exit(failed ? 1 : 0)
