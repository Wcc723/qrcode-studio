/**
 * 頁尾換成口袋工具站群共用頁尾（src/shared/pocketool-footer/，同步來的拷貝）：先跑它附的 pocketoolFooterProblems
 * （互連列、網站資訊、版權句、署名的字與網址都照它的資料檔對），再鎖住本站自己的幾件事：互連列十站的順序與網址、
 * 本站標 aria-current、本站專屬區放站內連結與回報問題與商標聲明，跟共用部分重複的東西（連回口袋工具、聯絡、版權句、署名）
 * 不再出現第二份；工具頁有署名列，其他頁沒有。2026-12 拿掉英文版之後只有繁中頁尾，也沒有語系列與頁首的語言切換。
 * 產物層級（每一個有 <footer> 的預渲染 HTML，含 404）由 scripts/seo/audit.mjs 驗。
 */
import { describe, it, expect, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import DefaultLayout from './layouts/DefaultLayout.vue'
import { publisher, site } from './config/site'
import { qrTypes } from './config/qr-types'
import { routes } from './router'
import { ssr } from './test-ssr'
import { pocketoolFooterProblems, signoffProblems } from './shared/pocketool-footer/pocketool-footer.audit.mjs'
import { POCKETOOL_FOOTER_VERSION } from './shared/pocketool-footer/pocketool-footer-data.mjs'

const RouterLinkStub = { props: ['to'], template: '<a :href="to"><slot /></a>' }
const wrappers: VueWrapper[] = []
function mountLayout(props: { tool?: boolean } = {}) {
  const w = mount(DefaultLayout, { props, global: { stubs: { RouterLink: RouterLinkStub } }, attachTo: document.body })
  wrappers.push(w)
  return w
}
afterEach(() => {
  while (wrappers.length) wrappers.pop()!.unmount()
  document.body.innerHTML = ''
})

const footerOf = (w: VueWrapper) => {
  const footers = w.findAll('footer')
  expect(footers).toHaveLength(1)
  return footers[0]!.element as HTMLElement
}
const pairs = (links: Iterable<Element>) => [...links].map((a) => [a.querySelector('.ptf-site__name')?.textContent ?? a.textContent, a.getAttribute('href')])

describe('繁中頁尾', () => {
  it('照共用頁尾的契約：pocketoolFooterProblems 沒有問題，版本跟資料檔一樣', () => {
    const w = mountLayout()
    expect(pocketoolFooterProblems(w.html({ raw: true }), { site: 'qrcode-studio', locale: 'zh-Hant', languages: [] })).toEqual([])
    const footer = footerOf(w)
    expect(footer.getAttribute('data-pocketool-footer')).toBe(POCKETOOL_FOOTER_VERSION)
    // 繁中頁不另標 lang（只有簡中頁會標）
    expect(footer.hasAttribute('lang')).toBe(false)
  })

  it('互連列是十個站，QR Code 製造機標 aria-current="true"（頁尾只有這一個）', () => {
    const footer = footerOf(mountLayout())
    const sites = footer.querySelector('nav[aria-label="口袋工具的站"]')!
    expect(pairs(sites.querySelectorAll('a'))).toEqual([
      ['口袋工具', 'https://www.pocketool.app/'],
      ['口袋時間', 'https://www.pocketool.app/time/zh-tw/'],
      ['社畜人生計算機', 'https://www.pocketool.app/compound-calculator/'],
      ['行政小幫手', 'https://www.pocketool.app/office-tools/'],
      ['台灣郵遞區號查詢', 'https://www.pocketool.app/zipcode/'],
      [site.name, 'https://www.pocketool.app/qrcode-studio/'],
      ['顏文字花園', 'https://www.pocketool.app/kaomoji/zh'],
      ['Pixel Smith', 'https://www.pocketool.app/pixel-smith/'],
      ['Device Tester', 'https://www.pocketool.app/device-tester/zh-tw/'],
      ['口袋單字王', 'https://www.pocketool.app/vocab/zh-tw/'],
    ])
    const current = footer.querySelectorAll('a[aria-current]')
    expect(current).toHaveLength(1)
    expect(current[0]!.getAttribute('aria-current')).toBe('true')
    expect(current[0]!.getAttribute('href')).toBe('https://www.pocketool.app/qrcode-studio/')
    // 沒有語系列，所以連結以外沒有別的 aria-current
    expect(footer.querySelectorAll('[aria-current]:not(a)')).toHaveLength(0)
    // 全繁中頁：互連列都不必標 hreflang、不另開分頁
    for (const a of sites.querySelectorAll('a')) {
      expect(a.hasAttribute('hreflang')).toBe(false)
      expect(a.hasAttribute('target')).toBe(false)
    }
  })

  it('本站專屬區在互連列上面：站內連結、回報問題、隱私那一行與商標聲明', () => {
    const footer = footerOf(mountLayout())
    const local = footer.querySelector('.ptf__local')!
    expect(local).not.toBeNull()
    expect(local.compareDocumentPosition(footer.querySelector('nav[aria-label="口袋工具的站"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect([...local.querySelectorAll('h2')].map((el) => el.textContent)).toEqual(['QR Code 類型', '其他工具', '關於'])
    const hrefs = [...local.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(expect.arrayContaining(['/url/', '/scan/', '/barcode/', '/batch/', '/about/', '/privacy/', publisher.toolsUrl]))
    // 2026-12 拿掉的頁不再連：教學、常見問題、英文版
    expect(hrefs.filter((h) => /^\/(guide|faq|en)\//.test(h ?? ''))).toEqual([])
    expect(local.querySelector('[data-test="report-link"]')!.getAttribute('href')).toBe(publisher.reportUrl)
    // 本站的隱私權頁跟共用部分的口袋工具隱私權政策分得出來；關於頁照舊叫「關於 QR Code 製造機」
    expect(local.querySelector('a[href="/privacy/"]')!.textContent).toBe('本工具隱私權政策')
    expect(local.querySelector('a[href="/about/"]')!.textContent).toBe(`關於 ${site.name}`)
    expect(local.querySelector('[data-test="trademark"]')!.textContent).toBe(site.trademark)
    expect(local.textContent).toContain('瀏覽器內生成，內容不傳雲端')
  })

  it('跟共用部分重複的不再出現第二份：本站專屬區沒有連回口袋工具首頁、聯絡、版權句與署名', () => {
    const local = footerOf(mountLayout()).querySelector('.ptf__local')!
    const hrefs = [...local.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(hrefs).not.toContain(publisher.url)
    expect(hrefs).not.toContain(publisher.contactUrl)
    expect(local.textContent).not.toContain('©')
    expect(local.textContent).not.toContain('出品')
    expect(local.querySelector('[data-owner-line]')).toBeNull()
  })
})

describe('署名列', () => {
  const TEXT = '卡斯伯主導開發與維護（以 AI 開發工具實作）｜說明文字由 AI 協助撰寫'

  it('工具頁：頁尾最上面一行，沒有日期（沒有可靠的內容更新日）', () => {
    const w = mountLayout({ tool: true })
    expect(pocketoolFooterProblems(w.html({ raw: true }), { site: 'qrcode-studio', locale: 'zh-Hant', languages: [], byline: { kind: 'tool' } })).toEqual([])
    const row = footerOf(w).querySelector('.ptf__inner')!.firstElementChild!
    expect(row.className).toBe('ptf__byline')
    expect(row.textContent).toBe(TEXT)
    expect(row.querySelector('time')).toBeNull()
  })

  it('其他頁沒有', () => {
    expect(pocketoolFooterProblems(mountLayout().html({ raw: true }), { site: 'qrcode-studio', locale: 'zh-Hant', languages: [], byline: null })).toEqual([])
  })

  it('有署名列的路由就是產生器首頁、七個類型頁、條碼、掃描與批次', () => {
    const tools = routes.filter((r) => r.meta?.tool === true).map((r) => r.path)
    expect(tools).toEqual(['/', ...qrTypes.map((t) => t.path), '/barcode', '/scan', '/batch'])
    expect(routes.filter((r) => !r.meta?.tool).map((r) => r.name)).toEqual(['about', 'privacy', 'notfound'])
  })

  it.each([['/', true], ['/wifi', true], ['/scan', true], ['/about', false], ['/privacy', false], ['/404', false]])('%s 的 SSR 輸出：署名列 %s', async (path, tool) => {
    const html = await ssr(path)
    expect(pocketoolFooterProblems(html, { site: 'qrcode-studio', locale: 'zh-Hant', languages: [], byline: tool ? { kind: 'tool' } : null })).toEqual([])
    expect(signoffProblems(html)).toEqual([])
  })
})

describe('只有繁中：沒有語系列，也沒有頁首的語言切換', () => {
  it('頁尾沒有語系列（<nav class="ptf__langs">），帶空陣列的稽核也過', () => {
    const w = mountLayout()
    expect(footerOf(w).querySelector('.ptf__langs')).toBeNull()
    expect(pocketoolFooterProblems(w.html({ raw: true }), { site: 'qrcode-studio', locale: 'zh-Hant', languages: [] })).toEqual([])
  })

  it('頁首沒有語言切換，主選單只有四個工具，沒有連到 /en/、/guide/、/faq/', () => {
    const w = mountLayout()
    expect(w.find('[data-test="lang-switch"]').exists()).toBe(false)
    expect(w.find('[data-test="lang-switch-mobile"]').exists()).toBe(false)
    const header = w.find('header')
    const navs = header.findAll('nav[aria-label="主選單"]')
    expect(navs).toHaveLength(2)
    for (const nav of navs) expect(nav.findAll('a').map((a) => a.attributes('href'))).toEqual(['/', '/scan/', '/barcode/', '/batch/'])
    const hrefs = w.findAll('a').map((a) => a.attributes('href') ?? '')
    expect(hrefs.filter((h) => /^\/(en|guide|faq)\//.test(h) || /\/qrcode-studio\/(en|guide|faq)\//.test(h))).toEqual([])
  })
})

describe('樣式', () => {
  const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8')

  it('本站專屬區的連結沒有小於 16px 的字（不用 text-xs、text-sm），任何寬度每個連結都至少 44px 高', () => {
    const layout = read('layouts/DefaultLayout.vue')
    const footer = layout.slice(layout.indexOf('<PocketoolFooter '), layout.indexOf('</PocketoolFooter>'))
    expect(footer).not.toMatch(/\btext-(xs|sm)\b|text-\[\d+px\]/)
    expect(layout).toMatch(/const footLink = '[^']*\bmin-h-11\b/)
    // 寬螢幕也不縮回去（不寫 md:min-h-0 這類覆蓋）
    expect(layout).not.toMatch(/const footLink = '[^']*\b\w+:min-h-/)
    expect((footer.match(/<(RouterLink|a)\b/g) ?? []).length).toBe((footer.match(/:class="(footLink|\[footLink)/g) ?? []).length)
  })

  it('--ptf-* 變數對到本站色票，main.ts 有載入這份樣式', () => {
    const css = read('styles/pocketool-footer.css')
    for (const name of ['bg', 'ink', 'ink-2', 'line', 'border-top', 'line-strong', 'link-hover', 'font', 'font-brand', 'max-width', 'gutter', 'gutter-wide']) {
      expect(css, name).toMatch(new RegExp(`--ptf-${name}:`))
    }
    // 只設變數，不用更高的選擇器去蓋元件自己的樣式
    expect(css).not.toMatch(/\.ptf\b/)
    expect(read('main.ts')).toContain("import './styles/pocketool-footer.css'")
  })
})
