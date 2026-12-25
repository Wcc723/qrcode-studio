/**
 * 每一頁最上面的口袋工具共用頂列（src/shared/pocketool-header/，同步來的拷貝）：先跑它附的 pocketoolHeaderProblems
 * （剛好一條、在本站頁首與 <main> 之前、三條連結的字與網址），再鎖住本站自己的幾件事：連回口袋工具不在本站頁首重複、
 * 左右緣跟頁首對齊、顏色用元件的預設值。
 * 產物層級（每一個預渲染 HTML，含 404）由 scripts/seo/audit.mjs 驗。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createHead } from '@unhead/vue/server'
import { createI18n } from 'vue-i18n'
import App from './App.vue'
import { routerOptions } from './router'
import zhTW from './locales/zh-TW'
import { publisher, site, FOOTER_SITE } from './config/site'
import { pocketoolHeaderProblems } from './shared/pocketool-header/pocketool-header.audit.mjs'

async function ssr(path: string): Promise<string> {
  const app = createSSRApp(App)
  app.use(createI18n({ legacy: false, locale: 'zh-TW', fallbackLocale: 'zh-TW', messages: { 'zh-TW': zhTW } }))
  app.use(createHead())
  const router = createRouter({ ...routerOptions, history: createMemoryHistory('/qrcode-studio/') })
  app.use(router)
  await router.push(path)
  await router.isReady()
  return renderToString(app)
}
const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8')

describe('共用頂列', () => {
  it.each(['/', '/wifi', '/404'])('%s 的 SSR 輸出照契約', async (path) => {
    const html = await ssr(path)
    expect(pocketoolHeaderProblems(html, { site: FOOTER_SITE, locale: 'zh-Hant' })).toEqual([])
    const root = document.createElement('div')
    root.innerHTML = html
    expect([...root.querySelectorAll('[data-pocketool-header] a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['口袋工具', 'https://www.pocketool.app/'],
      ['所有工具', 'https://www.pocketool.app/tools/'],
      ['關於', 'https://www.pocketool.app/about'],
    ])
  })

  it('本站頁首只有站徽、站名與主選單，不再放第二條連回口袋工具', async () => {
    const root = document.createElement('div')
    root.innerHTML = await ssr('/')
    const header = root.querySelector('header')!
    expect(header.querySelector('[data-test="site-name"]')!.textContent).toBe(site.name)
    const hrefs = [...header.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '')
    expect(hrefs.length).toBeGreaterThan(0)
    expect(hrefs.filter((h) => h.startsWith(publisher.url))).toEqual([])
  })

  it('內容寬與左右留白跟頁首一樣（max-w-screen-lg、px-4），不改顏色', () => {
    const css = read('styles/pocketool-header.css')
    const value = (name: string) => css.match(new RegExp(`--pth-${name}:\\s*([^;]+);`))?.[1]
    expect([value('max-width'), value('gutter'), value('gutter-wide')]).toEqual(['1024px', '16px', '16px'])
    expect(css).not.toMatch(/--pth-(bg|ink|line|link-hover)\s*:/)
    expect(css).not.toMatch(/\.pth\b/)
    expect(read('main.ts')).toContain("import './styles/pocketool-header.css'")
    expect(read('layouts/DefaultLayout.vue')).toMatch(/<header [^>]*>\s*<div class="max-w-screen-lg mx-auto px-4 /)
  })
})
