#!/usr/bin/env node
// 建置產物裡不能有這兩種 Safari 16.3 以前不認得的寫法（iPhone 上的 Chrome 也是同一個核心）。
// 建置工具不會提醒，瀏覽器測試用的 WebKit 又是新版，所以在產物上擋。
//
// 1. JS：往回看的正規式 (?<=…)、(?<!…)
//    檔案裡只要有一個直接寫的 /(?<!…)/，整個檔就讀不進去，寫在沒執行到的函式裡也一樣，頁面會按什麼都沒反應；
//    寫成 new RegExp('(?<!…)') 的是執行到才壞。
//    改法：只用 .test 的，(?<![a-z])foo 換成 (?:^|[^a-z])foo。拿來取代、切開、取位置的，前一個字會一起被比到，要用函式看前一個字。
// 2. CSS：@media 用 < > = 寫範圍，例如 (width<=640px)
//    整段 @media 不成立，手機版面就不見了。原始碼寫的是 (max-width: 640px)，是 Vite 照預設的目標縮寫的。
//    改法：vite.config.ts 的 build.cssTarget 把 safari、ios 設到 16.3 以前。@container 從 Safari 16.0 有的那天就認得這種寫法，不用擋。
//
// 用法：node scripts/old-safari-check.mjs [資產根目錄，預設 dist]
// 掃 .js、.mjs、.cjs、.css，和 .html 裡直接寫的 <script>、<style>。只看文字，套件帶進來的、寫成字串的都算。
// 有就列出檔名和前後文，exit 1；一個 JS 檔都沒有也 exit 1（多半是掃錯資料夾）。零相依。

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 往回看的寫法。具名群組 (?<name>…) 舊版 Safari 認得，不算 */
const LOOKBEHIND = /\(\?<[=!]/g

const around = (text, at) => text.slice(Math.max(0, at - 40), at + 60).replace(/\s+/g, ' ')

/** 一段程式裡每一處往回看的寫法，回傳前後文 */
export function findLookbehinds(code) {
  return [...code.matchAll(LOOKBEHIND)].map((m) => around(code, m.index))
}

/** 一段 CSS 裡每一條用 < > = 寫範圍的 @media，回傳那一條的條件 */
export function findMediaRanges(css) {
  // 舊的寫法（min-width: 960px、not all、and）用不到這三個符號，條件裡出現就是
  return [...css.matchAll(/@media\b([^{};]*)\{/gi)].filter((m) => /[<>=]/.test(m[1])).map((m) => `@media ${m[1].trim()}`)
}

/** 瀏覽器會當成程式跑的 type：空的、module，和 JavaScript 的各種寫法（text/javascript、application/x-javascript、text/jscript…） */
const RUNS = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma|j|live)script[\d.]*)?$/i

/** HTML 裡會執行的行內程式。JSON-LD、資料用的 JSON，和有 src 的標籤（裡面的字瀏覽器不看）不算 */
export function inlineScripts(html) {
  const out = []
  for (const [, attrs, code] of html.matchAll(/<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/script\s*>/gi)) {
    // 逐個屬性讀，別的屬性的值裡剛好寫著 type=… 才不會認錯；同名的瀏覽器只看第一個
    const found = new Map()
    for (const a of attrs.matchAll(/([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      const name = a[1].toLowerCase()
      if (!found.has(name)) found.set(name, a[2] ?? a[3] ?? a[4] ?? '')
    }
    if (code.trim() && !found.has('src') && RUNS.test((found.get('type') ?? '').trim())) out.push(code)
  }
  return out
}

/** HTML 裡直接寫的 <style> */
export function inlineStyles(html) {
  return [...html.matchAll(/<style\b(?:"[^"]*"|'[^']*'|[^>"'])*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1])
}

/**
 * 掃一個資料夾：看了幾個 JS、CSS、HTML，有問題的檔、是哪一種、前後文
 * @param {string} root
 * @returns {{ js: number, css: number, html: number, problems: { file: string, kind: 'js' | 'css', snippet: string }[] }}
 */
export function checkDir(root) {
  /** @type {ReturnType<typeof checkDir>} */
  const result = { js: 0, css: 0, html: 0, problems: [] }
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const ext = /\.(?:([cm]?js)|(css)|(html?))$/i.exec(entry.name)
    if (!ext) continue
    const full = join(entry.parentPath, entry.name)
    const text = readFileSync(full, 'utf8')
    result[ext[1] ? 'js' : ext[2] ? 'css' : 'html']++
    const scripts = ext[1] ? [text] : ext[3] ? inlineScripts(text) : []
    const styles = ext[2] ? [text] : ext[3] ? inlineStyles(text) : []
    const file = relative(root, full)
    for (const code of scripts) for (const snippet of findLookbehinds(code)) result.problems.push({ file, kind: 'js', snippet })
    for (const css of styles) for (const snippet of findMediaRanges(css)) result.problems.push({ file, kind: 'css', snippet })
  }
  return result
}

const WHY = {
  js: '往回看的正規式，Safari 16.3 以前整個檔會讀不進去',
  css: '@media 用 < > = 寫範圍，Safari 16.3 以前整段不成立，手機版面會不見',
}

function main() {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist', import.meta.url)))
  const stop = (message) => {
    console.error(`[old-safari-check] ${message}`)
    process.exit(1)
  }
  if (!existsSync(root)) stop(`找不到 ${root}（先建置）`)
  const { js, css, html, problems } = checkDir(root)
  if (js === 0) stop(`${root} 裡沒有 JS 檔，是不是掃錯資料夾`)
  if (problems.length) {
    const parts = []
    for (const kind of /** @type {const} */ (['js', 'css'])) {
      const list = problems.filter((p) => p.kind === kind)
      if (list.length) parts.push(`${list.length} 處${WHY[kind]}：`, ...list.slice(0, 12).map((p) => `  ${p.file}｜…${p.snippet}…`), ...(list.length > 12 ? ['  …'] : []))
    }
    stop(`產物裡有舊版 Safari 不認得的寫法（改法在這支檔的開頭）\n${parts.join('\n')}`)
  }
  console.log(`[old-safari-check] ${js} 個 JS 檔、${css} 個 CSS 檔、${html} 個 HTML：沒有舊版 Safari 不認得的正規式與 @media`)
}

// 比對真正的路徑：資料夾是捷徑時，兩邊的寫法會不同，這支就會什麼都沒檢查就結束
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main()
