#!/usr/bin/env node
/**
 * 使用者的內容不會進統計（build 之後跑，不綁進 build，需要連網下載 gtag.js）：
 *
 *     npm run build && node tests/e2e/private-content-page.mjs
 *     PRIVATE_PAGE_TARGET=live PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/private-content-page.mjs
 *
 * GA 的加強型評估會自己記外連點擊與檔案下載，單元測試裡沒有它，所以這裡載入真的 gtag.js：
 *
 * - 網頁用正式網址開，內容由這支程式回（預設是 dist，live 是現在線上的版本）。瀏覽器的網路指到一個只會拒絕的
 *   代理，送往 GA、廣告、Cloudflare 的請求都在本機攔下來記錄。真的會連網的只有下載 gtag.js 與 live 的網頁檔，
 *   網址裡有測試內容的一律不轉送。
 * - 掃描器：網址用左鍵、Ctrl 或 ⌘、中鍵、Enter 各開一次（手機是點一下）；其他內容掃一次、複製、再做一張、下載。
 * - 產生器的網址、條碼（Code 128）、批次（預設格式）：填內容、下載。英文頁用同一套元件，不另外跑。
 * - 除了使用者自己打開的那個新分頁，任何請求的網址、標頭、內文裡都不准有填進去、掃出來的內容、檔名與圖。
 *   每一步查一次，離開頁面之後再把整場查一次。
 * - 對照：同一頁放一個沒有標記的外部連結，左鍵和中鍵 GA 都要記到，不然就是這支測試自己沒在量。
 *
 * Playwright 不是本 repo 的相依：用 PLAYWRIGHT_MODULE 指定，或裝在旁邊的專案裡。沒有內建的 Chromium 就用電腦上的 Chrome。
 */
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer, setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import qrcode from 'qrcode-generator'
import sharp from 'sharp'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const LIVE = process.env.PRIVATE_PAGE_TARGET === 'live'
const HOST = 'www.pocketool.app'
const BASE = `https://${HOST}/qrcode-studio`
/** 每一份內容裡都有這個字，電話號碼另外認 */
const MARK = 'zqsecret'
const PHONE = '0987123456'
const ROWS = 37
/** 圖也算：下載用的 data:、blob: 網址 */
const SECRET = new RegExp(`${MARK}|${PHONE}|batch-${ROWS}|data:image|blob:http`, 'i')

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const only = (list) => [...new Set(list)]

/* ---------- 掃描用的圖 ---------- */

qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8']
const tmp = mkdtempSync(join(tmpdir(), 'private-page-'))
let made = 0
async function qrPng(text) {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  // 檔名也是使用者的東西
  const file = join(tmp, `${MARK}-photo-${++made}.png`)
  await sharp(Buffer.from(q.createSvgTag(8, 32))).flatten({ background: '#ffffff' }).png().toFile(file)
  return file
}

/**
 * 背景開的新分頁（Ctrl、⌘、中鍵）不經過 Playwright 的攔截，會直接找代理：用 http 才看得到它要開哪裡。
 * 用說明文件專用的位址（RFC 5737），Chrome 不會自己改成 https
 */
const PLAIN = `http://192.0.2.10/plain/${MARK}?code=${MARK}-24680`
const LINKS = [
  ['網址', `https://example.com/private/${MARK}?code=${MARK}-98765&n=%E5%8F%B0%E5%8C%97#${MARK}`],
  ['檔案網址', `https://example.com/files/${MARK}-report.pdf?token=${MARK}`],
  ['地圖', `https://maps.google.com/maps?q=${MARK}+%E5%8F%B0%E5%8C%97`],
]
const NOT_LINKS = [
  ['電話', `tel:${PHONE}`],
  ['Email', `mailto:${MARK}@example.com?subject=${MARK}&body=hi`],
  ['簡訊', `SMSTO:${PHONE}:${MARK}`],
  ['WiFi', `WIFI:T:WPA;S:${MARK}-home;P:${MARK}-pass;;`],
  ['電子名片', `BEGIN:VCARD\nVERSION:3.0\nN:${MARK};小明\nFN:小明 ${MARK}\nTEL:${PHONE}\nEMAIL:${MARK}@example.com\nURL:https://example.com/${MARK}\nEND:VCARD`],
  ['座標', `geo:25.03,121.56?q=${MARK}`],
  ['純文字', `你好 ${MARK}`],
  ['其他開頭', `javascript:alert('${MARK}')`],
]

/* ---------- 網路：全部由這裡回 ---------- */

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }
// 預設每個位址只等 0.25 秒，同時下載很多檔時會誤判成連不上
setDefaultAutoSelectFamilyAttemptTimeout(3000)
const cache = new Map()
async function download(url) {
  const load = async () => {
    for (let left = 3; ; left--) {
      try {
        const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) })
        return { status: r.status, contentType: r.headers.get('content-type') ?? 'application/octet-stream', body: Buffer.from(await r.arrayBuffer()) }
      } catch (e) {
        if (left <= 1) throw e
        await sleep(500)
      }
    }
  }
  if (!cache.has(url)) cache.set(url, load())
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

/** 代理：只回使用者自己打開的 http 網站，其他一律拒絕。有請求繞過上面的攔截也出不去，而且會被數到 */
async function deadProxy() {
  const tried = []
  const server = createServer((socket) => {
    socket.on('error', () => {})
    socket.once('data', (d) => {
      const head = d.toString('latin1')
      tried.push(head.split('\r\n')[0])
      if (/^GET http:\/\/192\.0\.2\.10\//.test(head)) socket.end('HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n<!doctype html><title>x</title>')
      else socket.destroy()
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { server, tried, url: `http://127.0.0.1:${server.address().port}` }
}

function readable(text) {
  let out = text
  for (let i = 0; i < 3; i++) {
    try {
      out = decodeURIComponent(out.replace(/\+/g, ' '))
    } catch {
      break
    }
  }
  return `${text}\n${out}`
}

const leaky = (s) => SECRET.test(readable(`${s.url}\n${s.body}\n${s.headers}`))

async function newSession(browser, options) {
  const context = await browser.newContext({ locale: 'zh-TW', serviceWorkers: 'block', acceptDownloads: true, ...options })
  /** 整場的請求，不清掉；每一步從 mark 之後看 */
  const sent = []
  let mark = 0
  let page = null
  /** 使用者自己打開的新分頁：只有它的主文件算，原本那頁載入同一個網站的東西照樣要查 */
  const isOpenedTab = (req) => {
    if (!req.isNavigationRequest()) return false
    try {
      return req.frame().page() !== page
    } catch {
      // 新分頁剛開、還沒有 frame
      return true
    }
  }
  await context.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const stub = (title) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><title>${title}</title>` })
    // WebKit 把頁面自己的 blob: 圖也算請求，這些不會連網
    if (url.protocol === 'blob:') return route.continue()
    const visited = /^(example\.(com|org)|maps\.google\.com|192\.0\.2\.10)$/.test(url.hostname)
    if (visited && isOpenedTab(req)) return stub('打開的網站')
    // 記下每一個請求：自己網站的也算，內容不該出現在任何網址、標頭或內文裡
    const item = { host: url.hostname, url: req.url(), body: req.postData() ?? '', headers: Object.entries(req.headers()).map((h) => h.join(': ')).join('\n') }
    sent.push(item)
    if (/(^|\.)(google-analytics\.com|analytics\.google\.com)$/.test(url.hostname)) return route.fulfill({ status: 204, body: '' })
    // 有測試內容的不轉送：真的漏了也不會從這裡連出去
    if (leaky(item)) return route.abort()
    if (url.hostname === HOST) {
      if (url.pathname.startsWith('/cdn-cgi/')) return route.fulfill({ status: 204, body: '' })
      return route.fulfill(LIVE ? await download(req.url().split('#')[0]) : fromDist(url.pathname))
    }
    if (url.hostname === 'www.googletagmanager.com' && /^\/gtag\/(js|destination)$/.test(url.pathname)) return route.fulfill(await download(req.url()))
    return route.abort()
  })
  page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const events = () => sent.slice(mark).filter((s) => /google-analytics\.com$|analytics\.google\.com$/.test(s.host)).flatMap((s) => {
    const q = [...new URL(s.url).searchParams]
    return (s.body.trim() ? s.body.trim().split(/\r?\n/) : ['']).map((line) => Object.fromEntries([...q, ...new URLSearchParams(line)]))
  })
  /** 讓 GA 把排著的事件送出來：自己排一個，等到它出現 */
  let flushes = 0
  const flush = async () => {
    const name = `probe_flush_${++flushes}`
    await page.evaluate((n) => window.gtag('event', n), name)
    for (let i = 0; i < 60 && !events().some((e) => e.en === name); i++) await sleep(250)
    return events().some((e) => e.en === name)
  }
  const leaks = () => sent.slice(mark).filter(leaky)
  const leakText = () => only(leaks().map((l) => `${l.host} ${readable(`${l.url}\n${l.body}`).match(/[^\s&]*(?:zqsecret|0987123456|batch-37)[^\s&]*/i)?.[0].slice(0, 90) ?? '圖'}`)).slice(0, 4).join('；')
  const next = () => { mark = sent.length }
  /** 離開頁面（排著的事件這時才送），再把整場查一次 */
  const finish = async (name) => {
    await page.goto('about:blank')
    await sleep(1500)
    mark = 0
    check(`[${name}] 離開之後，整場 ${sent.length} 個請求都沒有這些內容`, leaks().length === 0, leakText())
    // 請求標頭看不到 Cookie，直接查這個視窗留下來的 Cookie 與 localStorage
    check(`[${name}] Cookie 與 localStorage 裡沒有這些內容`, !SECRET.test(readable(JSON.stringify(await context.storageState()))))
    check(`[${name}] 沒有錯誤`, errors.length === 0, errors.join('；').slice(0, 160))
    await context.close()
  }
  return { context, page, events, flush, leaks, leakText, next, finish }
}

/* ---------- 掃描器 ---------- */

/** GA 排進去了、頁面的程式也接手了（之前填的字不算數），才開始操作 */
const ready = () => typeof window.gtag === 'function' && Boolean(document.querySelector('#app')?.__vue_app__)

async function scan(page, file) {
  await page.locator('#scan-file-input').setInputFiles(file)
  await page.locator('[data-test=scan-single]').waitFor({ timeout: 20_000 })
}

async function runScan(browser, name, options, links, others) {
  const s = await newSession(browser, options)
  const { page, context } = s
  await page.goto(`${BASE}/scan/`)
  await page.waitForFunction(ready)
  check(`[${name}] GA 真的有在量（page_view）`, await s.flush() && s.events().some((e) => e.en === 'page_view'))

  const link = page.getByRole('link', { name: '在新分頁開啟' })
  /** 做一件事，等它開出新分頁；回傳新分頁的網址、來源網址、能不能碰到原本那頁 */
  const opens = async (act) => {
    const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 10_000 }).catch(() => null), act()])
    if (!tab) return null
    await tab.waitForLoadState().catch(() => {})
    const got = { url: tab.url(), ...(await tab.evaluate(() => ({ referrer: document.referrer, opener: window.opener === null }))) }
    await tab.close()
    return got
  }
  for (const [kind, text] of links) {
    await scan(page, await qrPng(text))
    check(`[${name}] ${kind}：是連結，網址完整（長按、按右鍵可以複製）`, (await link.getAttribute('href')) === text)
    const menu = await link.evaluate((a) => a.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })))
    check(`[${name}] ${kind}：右鍵選單沒有被擋`, menu)
    const ways = options.hasTouch
      ? [['點一下', () => link.tap()]]
      : [['按一下', () => link.click()], ['鍵盤 Enter', async () => { await link.focus(); await page.keyboard.press('Enter') }],
          ...(text === PLAIN ? [['Ctrl 或 ⌘', () => link.click({ modifiers: ['ControlOrMeta'] })], ['中鍵', () => link.click({ button: 'middle' })]] : [])]
    for (const [way, act] of ways) {
      const got = await opens(act)
      check(`[${name}] ${kind}，${way}：開新分頁到那個網址，不帶來源`, got?.url === text && got.referrer === '' && got.opener, got ? `${got.url.slice(0, 60)}${got.referrer ? `，來源 ${got.referrer}` : ''}` : '沒有開')
      check(`[${name}] ${kind}，${way}：沒有送出掃到的內容`, (await s.flush()) && s.leaks().length === 0, s.leakText())
      s.next()
    }
    check(`[${name}] ${kind}：原本那頁還在掃描結果`, page.url() === `${BASE}/scan/` && (await link.count()) === 1)
  }
  for (const [kind, text] of others) {
    await scan(page, await qrPng(text))
    check(`[${name}] ${kind}：結果裡沒有連結`, (await page.locator('[data-test=scan-single] a').count()) === 0)
    await page.locator('[data-test=scan-copy]').click()
    const again = page.locator('[data-test=scan-regenerate]')
    if (await again.count()) {
      await again.click()
      await page.waitForURL((u) => !u.pathname.endsWith('/scan/'))
      await downloads(page, `[${name}] ${kind}，再做一張`, QR_FILES)
      check(`[${name}] ${kind}，再做一張：沒有送出內容與圖`, (await s.flush()) && s.leaks().length === 0, s.leakText())
      await page.goto(`${BASE}/scan/`)
      await page.waitForFunction(ready)
    }
    check(`[${name}] ${kind}：沒有送出掃到的內容`, (await s.flush()) && s.leaks().length === 0, s.leakText())
    s.next()
  }
  // 對照：沒有標記的外部連結，GA 要記到
  await page.evaluate(() => {
    const a = document.createElement('a')
    a.href = 'https://example.org/control-link'
    a.target = '_blank'
    a.rel = 'noopener'
    a.id = 'control'
    a.textContent = '對照'
    document.querySelector('main').prepend(a)
  })
  for (const button of options.hasTouch ? ['left'] : ['left', 'middle']) {
    s.next()
    await opens(() => page.locator('#control').click({ button }))
    await s.flush()
    check(`[${name}] 對照：一般的外部連結（${button}），GA 照樣記到`, s.events().some((e) => e.en === 'click' && /control-link/.test(e['ep.link_url'] ?? '')))
  }
  await s.finish(name)
}

/* ---------- 產生器、條碼、批次 ---------- */

const QR_FILES = ['dl-png', 'dl-svg', 'dl-jpg']
async function downloads(page, name, ids) {
  for (const id of ids) {
    const button = page.locator(`[data-test=${id}]`).first()
    await page.waitForFunction((sel) => document.querySelector(sel)?.disabled === false, `[data-test=${id}]`)
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }).catch(() => null), button.click()])
    check(`${name}：${id} 有下載`, Boolean(file), file?.suggestedFilename() ?? '')
  }
}

async function runMake(browser, name, options) {
  const s = await newSession(browser, options)
  const { page } = s
  const go = async (path) => {
    await page.goto(`${BASE}${path}`)
    await page.waitForFunction(ready)
  }
  const done = async (what) => {
    check(`[${name}] ${what}：GA 有送`, await s.flush())
    check(`[${name}] ${what}：沒有送出填的內容與檔名`, s.leaks().length === 0, s.leakText())
    s.next()
  }
  await go('/')
  await page.locator('main input[type=url]').first().fill(LINKS[0][1])
  await downloads(page, `[${name}] 網址`, QR_FILES)
  await done('網址')
  await go('/barcode/')
  await page.locator('[data-test=bc-radio-code128]').check({ force: true })
  await page.locator('[data-test=bc-value]').fill(`${MARK}-128`)
  await downloads(page, `[${name}] 條碼`, ['dl-png', 'dl-svg'])
  await done('條碼')
  await go('/batch/')
  await page.locator('[data-test=batch-paste]').fill(Array.from({ length: ROWS }, (_, i) => `https://example.com/${MARK}/${i}\t${MARK}-${i}`).join('\n'))
  const zip = page.locator('[data-test=batch-download]').first()
  await page.waitForFunction(() => !document.querySelector('[data-test=batch-download]')?.disabled)
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), zip.click()])
  check(`[${name}] 批次有下載`, Boolean(file), file?.suggestedFilename() ?? '')
  await done('批次')
  await s.finish(`${name}，產生器`)
}

/* ---------- 跑 ---------- */

const pw = loadPlaywright()
const proxy = await deadProxy()
const DESKTOP = { viewport: { width: 1280, height: 800 } }
const PHONE_VIEW = { viewport: { width: 390, height: 664 }, hasTouch: true }
const launch = {
  chromium: () => pw.chromium.launch({ proxy: { server: proxy.url } }).catch(() => pw.chromium.launch({ channel: 'chrome', proxy: { server: proxy.url } })),
  webkit: () => pw.webkit.launch({ proxy: { server: proxy.url } }),
}
try {
  await Promise.all((process.env.PRIVATE_PAGE_BROWSERS ?? 'chromium,webkit').split(',').map(async (engine) => {
    const browser = await launch[engine]()
    try {
      // 同一個瀏覽器裡各自獨立的視窗，同時跑
      const phone = { ...PHONE_VIEW, ...(engine === 'chromium' ? { isMobile: true } : {}) }
      await Promise.all([
        ...[['電腦', DESKTOP], ['手機', phone]].flatMap(([device, options]) => [
          runScan(browser, `${engine} ${device}`, options, [...LINKS, ['http 網址', PLAIN]], []),
          runScan(browser, `${engine} ${device}，其他內容 1`, options, [], NOT_LINKS.slice(0, 4)),
          runScan(browser, `${engine} ${device}，其他內容 2`, options, [], NOT_LINKS.slice(4)),
        ]),
        runMake(browser, `${engine} 電腦`, DESKTOP),
      ])
    } catch (e) {
      check(`[${engine}] 跑完`, false, e.message.split('\n')[0])
    } finally {
      await browser.close()
    }
  }))
} finally {
  proxy.server.close()
}
// 瀏覽器自己的背景連線（空白頁也有，自動填入是有輸入框時）與使用者打開的網站要圖示，只看得到主機名，都被拒絕。
// http 的那個網站只認要打開的那一頁和它的圖示。其他的都算沒過
const OWN = /^(GET http:\/\/|CONNECT )(clients2\.google\.com|accounts\.google\.com|www\.google\.com|www\.gstatic\.com|content-autofill\.googleapis\.com|www\.pocketool\.app|example\.com|example\.org|maps\.google\.com)[:/]/
const VISITED = [`GET ${PLAIN} HTTP/1.1`, 'GET http://192.0.2.10/favicon.ico HTTP/1.1']
const escaped = proxy.tried.filter((t) => !VISITED.includes(t) && (!OWN.test(t) || SECRET.test(readable(t))))
check('沒有請求繞過攔截', escaped.length === 0, only(escaped).join('；').slice(0, 200))
const failed = results.filter((ok) => !ok).length
console.log(`${results.length - failed}/${results.length} 通過`)
process.exit(failed ? 1 : 0)
