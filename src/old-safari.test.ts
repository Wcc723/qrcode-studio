/**
 * 建置最後擋舊版 Safari 不認得的寫法的那支（scripts/old-safari-check.mjs）：該抓的抓得到，不該抓的不誤擋。
 * 往回看的樣本用字串拼出來，這個檔自己才不會有那種寫法。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkDir, findLookbehinds, findMediaRanges, inlineScripts, inlineStyles } from '../scripts/old-safari-check.mjs'

const NOT_AFTER = '(?' + '<!'
const AFTER = '(?' + '<='

describe('findLookbehinds', () => {
  it('兩種往回看都抓，直接寫的和字串裡的都算，一處一筆', () => {
    expect(findLookbehinds(`var a=/${NOT_AFTER}[a-z])oo/i,b=1`)).toHaveLength(1)
    expect(findLookbehinds(`s.split(/${AFTER}[，・])/)`)).toHaveLength(1)
    expect(findLookbehinds(`new RegExp("${NOT_AFTER}[0-9])"+x)`)).toHaveLength(1)
    expect(findLookbehinds(`/${AFTER}a)b/;/${NOT_AFTER}a)b/`)).toHaveLength(2)
  })

  it('具名群組、往前看、比對這串字本身的正規式都不算', () => {
    expect(findLookbehinds(String.raw`/(?<year>\d{4})/;/(?!a)b/;/a(?=b)/;/(?:x)/;/\(\?<[=!]/`)).toEqual([])
  })
})

describe('findMediaRanges', () => {
  it('用 < > = 寫範圍的 @media 都抓：單邊、兩邊、接在別的條件後面、裡面有 calc 的', () => {
    const css = [
      '.a{color:red}@media (width<=959px){.a{color:blue}}',
      '@media (400px<=width<=700px){.b{top:0}}',
      '@media print,(pointer:fine) and (height > 600px){.c{top:0}}',
      '@media (width=calc(10px + 1em)){.d{top:0}}',
    ].join('')
    expect(findMediaRanges(css)).toEqual([
      '@media (width<=959px)',
      '@media (400px<=width<=700px)',
      '@media print,(pointer:fine) and (height > 600px)',
      '@media (width=calc(10px + 1em))',
    ])
  })

  it('舊的寫法、@container、選擇器和網址裡的符號都不算', () => {
    const css = [
      '@media (max-width:959px) and (orientation:landscape){.a>.b{top:0}}',
      '@media (hover:hover){a[href="x=1"]{top:0}}',
      '@container (width<=400px){.c{top:0}}',
      '@import url("a.css?x=1");@media print{.d{background:url(a.png?x=1)}}',
    ].join('')
    expect(findMediaRanges(css)).toEqual([])
  })
})

describe('HTML 裡直接寫的', () => {
  it('程式只拿會執行的：沒有 type、module、text/javascript；JSON-LD、資料用的 JSON、外部檔的標籤不拿', () => {
    const html = [
      '<script>one</script>',
      '<script type="module" crossorigin>two</script>',
      "<SCRIPT type='text/javascript'>three</SCRIPT>",
      '<script type=module>four</script>',
      '<script data-a="x>y">five</script>',
      '<script type="text/jscript">six</script>',
      '<script data-x=" type=application/json ">seven</script>',
      '<script type="application/ld+json">{"no":1}</script>',
      '<script type="application/json">{"no":2}</script>',
      '<script type="application/json+javascript">{"no":3}</script>',
      '<script async type="module" src="/a.js"></script>',
      '<script src="/a.js">瀏覽器不看這裡</script>',
    ].join('\n')
    expect(inlineScripts(html)).toEqual(['one', 'two', 'three', 'four', 'five', 'six', 'seven'])
  })

  it('<style> 全拿', () => {
    expect(inlineStyles('<style>a{}</style><p style="b">c</p><STYLE media="print" data-x=">">d{}</STYLE >')).toEqual(['a{}', 'd{}'])
  })
})

describe('整個資料夾', () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'old-safari-'))
    mkdirSync(join(dir, 'site', 'assets'), { recursive: true })
    writeFileSync(join(dir, 'site', 'assets', 'app.js'), 'var a=/x/;')
    writeFileSync(join(dir, 'site', 'assets', 'app.css'), '@media (max-width:959px){a{top:0}}')
    writeFileSync(join(dir, 'site', 'index.html'), '<style>a{top:0}</style><script>var b=1</script>')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const run = () => {
    try {
      return { code: 0, out: execFileSync(process.execPath, ['scripts/old-safari-check.mjs', dir], { encoding: 'utf8', stdio: 'pipe' }) }
    } catch (e) {
      const err = e as { status: number; stderr: string }
      return { code: err.status, out: err.stderr }
    }
  }

  it('乾淨的產物過，數得出看了幾個檔', () => {
    expect(checkDir(dir)).toEqual({ js: 1, css: 1, html: 1, problems: [] })
    expect(run()).toMatchObject({ code: 0, out: expect.stringContaining('1 個 JS 檔、1 個 CSS 檔、1 個 HTML') })
  })

  it('子資料夾的 JS、HTML 裡直接寫的程式有往回看的寫法：建置停下來，寫出是哪個檔', () => {
    writeFileSync(join(dir, 'site', 'assets', 'lazy.mjs'), `const f=()=>/${NOT_AFTER}a)b/`)
    writeFileSync(join(dir, 'site', 'page.html'), `<script>var r=/${AFTER}a)b/</script>`)
    expect(checkDir(dir).problems.map((p) => p.file).sort()).toEqual([join('site', 'assets', 'lazy.mjs'), join('site', 'page.html')])
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('lazy.mjs')
    expect(out).toContain('page.html')
  })

  it('CSS 檔、HTML 的 <style> 有新的範圍寫法：建置停下來，兩種問題一起列', () => {
    writeFileSync(join(dir, 'site', 'assets', 'page.css'), '@media (width<=479px){a{top:0}}')
    writeFileSync(join(dir, 'site', 'page.html'), '<style>@media (width>=960px){a{top:0}}</style>')
    writeFileSync(join(dir, 'site', 'assets', 'old.js'), `/${NOT_AFTER}a)b/`)
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('@media (width<=479px)')
    expect(out).toContain('@media (width>=960px)')
    expect(out).toContain('old.js')
  })

  it('一個 JS 檔都沒有時不能當成過', () => {
    rmSync(join(dir, 'site', 'assets'), { recursive: true })
    expect(run()).toMatchObject({ code: 1, out: expect.stringContaining('沒有 JS 檔') })
  })
})
