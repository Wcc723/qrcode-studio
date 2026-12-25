// 此檔由共用頂列正本同步（版本 1.0.0），不要在這裡改。
// 口袋工具共用頂列的建置稽核（契約見共用頂列文件的「建置稽核」）。
// 純 JS、零相依，只 import 同資料夾與共用頁尾的檔；各站的 build 稽核逐頁呼叫。
//
//   import { pocketoolHeaderProblems } from '<這個資料夾>/pocketool-header.audit.mjs'
//   for (const problem of pocketoolHeaderProblems(html, { site: 'office-tools', locale: 'zh-Hant' })) fail(problem)
//
// 檢查（期望值都由 pocketoolHeaderModel 算，跟元件畫的同一份）：
// 1. 整頁剛好一個帶 data-pocketool-header 的元素，是 <nav>、版本等於資料檔、aria-label 與 lang 對
// 2. 在 <main> 與各站自己的 <header> 之前
// 3. 剛好三條連結，順序是字標、所有工具、關於：字、href、hreflang，沒有 target 與 rel；站徽的 src
import { attrsOf, textOf } from '../pocketool-footer/pocketool-footer.audit.mjs'
import { pocketoolHeaderModel } from './pocketool-header-data.mjs'

const clean = (html) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '')
const shown = (value) => (value === undefined ? '（沒有）' : `"${value}"`)

/** 一個預渲染 HTML 的共用頂列有沒有照契約。回傳問題清單，空陣列就是過 */
export function pocketoolHeaderProblems(html, { site, locale }) {
  const want = pocketoolHeaderModel(site, locale)
  const page = clean(html)
  const found = [...page.matchAll(/<([a-z][\w-]*)\b[^>]*\sdata-pocketool-header\b[^>]*>/gi)]
  if (found.length !== 1) return [`共用頂列要剛好一條，實際 ${found.length} 條`]
  const [open, tag] = found[0]
  if (tag.toLowerCase() !== 'nav') return [`共用頂列要是 <nav>，實際是 <${tag}>`]

  const problems = []
  const same = (where, actual, expected) => {
    if (actual !== expected) problems.push(`${where}是 ${shown(actual)}，應該是 ${shown(expected)}`)
  }
  const attrs = attrsOf(open)
  same('共用頂列的版本', attrs.get('data-pocketool-header'), want.version)
  same('共用頂列的 aria-label', attrs.get('aria-label'), want.label)
  same('共用頂列的 lang', attrs.get('lang'), want.lang)

  const start = found[0].index
  for (const later of ['main', 'header']) {
    const at = page.search(new RegExp(`<${later}\\b`, 'i'))
    if (at >= 0 && at < start) problems.push(`共用頂列要在 <${later}> 之前`)
  }

  const inner = page.slice(start + open.length, page.indexOf('</nav>', start))
  const links = [...inner.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ attrs: attrsOf(m[0].slice(0, m[0].indexOf('>') + 1)), inner: m[1] }))
  const expected = [{ ...want.brand, label: want.label, name: want.brand.label }, ...want.links]
  if (links.length !== expected.length) return [...problems, `共用頂列要有 ${expected.length} 條連結，實際 ${links.length} 條`]
  expected.forEach((link, i) => {
    const where = `共用頂列第 ${i + 1} 條連結（${link.label}）`
    same(`${where}的字`, textOf(links[i].inner), link.label)
    same(`${where}的 href`, links[i].attrs.get('href'), link.href)
    same(`${where}的 hreflang`, links[i].attrs.get('hreflang'), link.hreflang)
    same(`${where}的 aria-label`, links[i].attrs.get('aria-label'), link.name)
    if (links[i].attrs.has('target') || links[i].attrs.has('rel')) problems.push(`${where}不加 target 與 rel`)
  })
  const img = links[0].inner.match(/<img\b[^>]*>/i)
  same('共用頂列站徽的 src', img ? attrsOf(img[0]).get('src') : undefined, want.brand.mark)
  return problems
}
