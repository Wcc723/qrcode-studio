import { describe, it, expect } from 'vitest'
import {
  buildSoftwareAppLd, buildBreadcrumbLd, buildWebPageLd, buildOrganizationLd,
  buildPrimaryLd, canonicalUrl, hreflangLinks,
} from './useSeoHead'
import { site, publisher } from '@/config/site'

// 站群共用的 Organization @id，刻意在測試裡再寫一次（不從 site.ts 讀），改到 site.ts 會被抓到。
const ORG_ID = 'https://www.pocketool.app/#organization'
const PUBLISHER_REF = { '@type': 'Organization', '@id': ORG_ID, name: '口袋工具 Pocketool', url: 'https://www.pocketool.app/' }

describe('品牌', () => {
  it('產品名是 QR Code 製造機（英文 QR Code Maker），舊名只留在 formerNames，QRTool 不再出現', () => {
    expect(site.name).toBe('QR Code 製造機')
    expect(site.nameEn).toBe('QR Code Maker')
    expect(site.siteName).toBe('QR Code 製造機｜口袋工具')
    expect(site.formerNames).toEqual(['QR Code Studio'])
    const { formerNames: _formerNames, ...rest } = site
    expect(JSON.stringify(rest)).not.toContain('QR Code Studio')
    expect(JSON.stringify(site)).not.toContain('QRTool')
  })
  it('名稱含 QR Code，附 DENSO WAVE 的註冊商標聲明', () => {
    expect(site.trademark).toBe('QR Code 是 DENSO WAVE INCORPORATED 在日本及其他國家的註冊商標。')
  })
})

describe('JSON-LD builders', () => {
  it('SoftwareApplication 結構正確', () => {
    const ld = buildSoftwareAppLd({ name: '網址 QR Code 產生器', url: 'https://x.tw/url', description: 'desc' })
    expect(ld['@type']).toBe('SoftwareApplication')
    expect(ld.offers.price).toBe('0')
    expect(ld.applicationCategory).toBe('UtilitiesApplication')
    expect(ld.publisher).toEqual(PUBLISHER_REF)
  })
  it('appType 可改成 WebApplication（/barcode/ 用）', () => {
    const ld = buildSoftwareAppLd({ name: '一維條碼產生器', url: 'https://x.tw/barcode/', description: 'desc', appType: 'WebApplication' })
    expect(ld['@type']).toBe('WebApplication')
    expect(ld.offers.price).toBe('0')
  })
  it('未指定 appType 時維持 SoftwareApplication', () => {
    const ld = buildSoftwareAppLd({ name: 'QR Code 製造機', url: 'https://x.tw/url', description: 'desc' })
    expect(ld['@type']).toBe('SoftwareApplication')
  })
  it('BreadcrumbList 結構正確', () => {
    const ld = buildBreadcrumbLd([
      { name: '首頁', url: 'https://qrtool.example/' },
      { name: 'WiFi QR Code', url: 'https://qrtool.example/wifi/' },
    ])
    expect(ld['@type']).toBe('BreadcrumbList')
    expect(ld.itemListElement[0].position).toBe(1)
    expect(ld.itemListElement[0].name).toBe('首頁')
    expect(ld.itemListElement[0].item).toBe('https://qrtool.example/')
    expect(ld.itemListElement[1].position).toBe(2)
    expect(ld.itemListElement[1].name).toBe('WiFi QR Code')
    expect(ld.itemListElement[1].item).toBe('https://qrtool.example/wifi/')
  })
  it('繁中工具頁：inLanguage zh-Hant-TW、新台幣，WebSite 名稱是 QR Code 製造機，英文名與舊名放在 alternateName', () => {
    const ld = buildSoftwareAppLd({ name: '批次產生 QR Code 與條碼', url: `${site.url}/batch/`, description: 'd', appType: 'WebApplication' })
    expect(ld).toMatchObject({
      inLanguage: 'zh-Hant-TW', offers: { '@type': 'Offer', price: '0', priceCurrency: 'TWD' },
      isPartOf: { '@type': 'WebSite', name: 'QR Code 製造機', alternateName: ['QR Code Maker', 'QR Code Studio'], url: `${site.url}/` },
    })
  })
  it('WebPage 系列可指定 AboutPage', () => {
    const ld = buildWebPageLd({ type: 'AboutPage', name: '關於', url: 'https://x.tw/about/', description: 'd' })
    expect(ld['@type']).toBe('AboutPage')
    expect(ld.isPartOf).toEqual({
      '@type': 'WebSite', name: 'QR Code 製造機', alternateName: ['QR Code Maker', 'QR Code Studio'], url: `${site.url}/`,
    })
  })
  it('WebPage 系列的 publisher 也是共用節點的參照', () => {
    const ld = buildWebPageLd({ type: 'WebPage', name: '隱私權政策', url: 'https://x.tw/privacy/', description: 'd' })
    expect(ld.publisher).toEqual(PUBLISHER_REF)
    expect(ld.inLanguage).toBe('zh-Hant-TW')
  })
  it('Organization 是口袋工具（hub），用站群共用的 @id，logo 是 hub 的品牌圖', () => {
    const ld = buildOrganizationLd()
    expect(ld).toEqual({
      '@context': 'https://schema.org', '@type': 'Organization', '@id': ORG_ID,
      name: '口袋工具 Pocketool', alternateName: ['口袋工具', 'Pocketool'],
      url: 'https://www.pocketool.app/', logo: publisher.logo,
    })
    expect(publisher.logo.startsWith('https://www.pocketool.app/')).toBe(true)
    expect(publisher.logo).not.toContain(site.url)
  })
})

describe('useSeoHead 的頁面類型', () => {
  const url = 'https://x.tw/p/'
  it('預設是工具頁，JSON-LD name 用 appName 而不是 <title>', () => {
    const ld = buildPrimaryLd({ title: '網址轉 QR Code｜長長的 SEO 標題', description: 'd', path: '/url', appName: '網址 QR Code 產生器' }, url)
    expect(ld['@type']).toBe('SoftwareApplication')
    expect('name' in ld && ld.name).toBe('網址 QR Code 產生器')
  })
  it('page 預設 WebPage，可改 AboutPage', () => {
    expect(buildPrimaryLd({ title: 't', description: 'd', path: '/privacy', kind: 'page' }, url)['@type']).toBe('WebPage')
    expect(buildPrimaryLd({ title: 't', description: 'd', path: '/about', kind: 'page', pageType: 'AboutPage' }, url)['@type']).toBe('AboutPage')
  })
  it('hreflang 只有指向自己的 zh-Hant-TW 一條（2026-12 拿掉英文版之後沒有成對的頁）', () => {
    for (const path of ['/', '/batch', '/barcode/', '/wifi']) {
      expect(hreflangLinks(path)).toEqual([{ rel: 'alternate', hreflang: 'zh-Hant-TW', href: canonicalUrl(path) }])
    }
  })
  it('canonical 一律帶尾斜線', () => {
    expect(canonicalUrl('/')).toBe(`${site.url}/`)
    expect(canonicalUrl('/wifi')).toBe(`${site.url}/wifi/`)
    expect(canonicalUrl('/batch/')).toBe(`${site.url}/batch/`)
  })
})
