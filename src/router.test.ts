import { describe, it, expect } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'
import { routes, routerOptions } from './router'

describe('routes', () => {
  it('包含首頁與 7 個類型 landing', () => {
    const paths = routes.map(r => r.path)
    expect(paths).toContain('/')
    for (const p of ['/url', '/wifi', '/vcard', '/text', '/email', '/phone', '/sms']) {
      expect(paths).toContain(p)
    }
  })
})

describe('barcode 路由', () => {
  it('包含 /barcode 靜態路由（可被 vite-ssg 預渲染）', () => {
    const paths = routes.map(r => r.path)
    expect(paths).toContain('/barcode')
  })
  it('/barcode 不含動態參數，includedRoutes 才會收它', () => {
    const r = routes.find(r => r.path === '/barcode')
    expect(r).toBeDefined()
    expect(r!.path).not.toContain(':')
  })
  it('/barcode 不加子路徑前綴（前綴由 router base 提供）', () => {
    expect(routes.some(r => r.path === '/qrcode-studio/barcode')).toBe(false)
  })
})

describe('scan 路由', () => {
  it('包含 /scan 靜態路由（可被 vite-ssg 預渲染）', () => {
    const paths = routes.map(r => r.path)
    expect(paths).toContain('/scan')
  })

  it('/scan 走 route-level lazy loading：component 必須是函式', () => {
    const r = routes.find(r => r.path === '/scan')
    expect(typeof r!.component).toBe('function')
  })

  it('/scan 不含動態參數，includedRoutes 才會收它', () => {
    expect(routes.find(r => r.path === '/scan')!.path).not.toContain(':')
  })

  it('/scan 不加子路徑前綴（前綴由 router base 提供）', () => {
    expect(routes.some(r => r.path === '/qrcode-studio/scan')).toBe(false)
  })

  it('路徑集合與預期一致（新增路由要同步改這裡與 scripts/seo/audit.mjs 的 EXPECTED_PATHS）', () => {
    expect(routes.map(r => r.path).sort()).toEqual([
      '/', '/:pathMatch(.*)*', '/about', '/barcode', '/batch', '/email',
      '/phone', '/privacy', '/scan', '/sms', '/text', '/url', '/vcard', '/wifi',
    ])
  })
})

describe('2026-12 拿掉的網址（英文版、常見問題、教學）', () => {
  const REMOVED = [
    '/en/', '/en/batch/', '/en/barcode/', '/faq/',
    '/guide/', '/guide/what-is-qr-code/', '/guide/error-correction/', '/guide/qr-with-logo/', '/guide/scan-qr-code/',
    '/guide/line-qr-code/', '/guide/qr-code-svg/', '/guide/excel-qr-code-barcode/',
  ]

  it.each(REMOVED)('%s 交給 404 頁，網址維持原樣（不轉址）', async (path) => {
    const router = createRouter({ history: createMemoryHistory(), ...routerOptions })
    await router.push(path)
    expect(router.currentRoute.value.name).toBe('notfound')
    expect(router.currentRoute.value.fullPath).toBe(path)
  })

  it('沒有任何路由帶 meta.locale（網站上只有繁中）', () => {
    expect(routes.filter(r => r.meta?.locale).map(r => r.path)).toEqual([])
  })
})

describe('batch 路由', () => {
  it('/batch 是靜態路由、走 route-level lazy loading，不加子路徑前綴', () => {
    const r = routes.find(r => r.path === '/batch')
    expect(r).toBeDefined()
    expect(r!.path).not.toContain(':')
    expect(typeof r!.component).toBe('function')
    expect(routes.some(r => r.path === '/qrcode-studio/batch')).toBe(false)
  })
})

describe('router 行為', () => {
  const makeRouter = () => createRouter({ history: createMemoryHistory(), ...routerOptions })

  it('大小寫不同就是 404（sensitive），不會在 404 回應上畫出產生器', async () => {
    const router = makeRouter()
    await router.push('/WIFI/')
    expect(router.currentRoute.value.name).toBe('notfound')
    await router.push('/wifi/')
    expect(router.currentRoute.value.name).toBe('wifi')
  })
})
