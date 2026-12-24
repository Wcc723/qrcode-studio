/**
 * 內容來自使用者的連結，按下去統計程式看不到，瀏覽器照常打開。
 *
 * GA 的加強型評估在 document 上聽 click 與 auxclick，從事件的目標往上找 <a>，把 href 送出去；這裡放一個做同樣事情
 * 的替身，兩種階段都聽。真的 gtag.js 由 tests/e2e/private-content-page.mjs 驗。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ScanResultView from '@/components/scan/ScanResultView.vue'
import { toScanOutcome } from '@/pure/scanResult'
import { installPrivateLinks } from './private-links'

enableAutoUnmount(afterEach)

let seen: string[] = []
const spy = (e: Event) => {
  const a = e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement)
  if (a) seen.push(`${e.type} ${a.getAttribute('href')}`)
}
beforeEach(() => {
  seen = []
  // main.ts 只呼叫一次；重複呼叫也不能壞
  installPrivateLinks()
  installPrivateLinks()
  for (const type of ['click', 'auxclick', 'contextmenu']) for (const capture of [true, false]) document.addEventListener(type, spy, capture)
})
afterEach(() => {
  for (const type of ['click', 'auxclick', 'contextmenu']) for (const capture of [true, false]) document.removeEventListener(type, spy, capture)
  document.body.innerHTML = ''
})

/** 送一個事件；回傳瀏覽器會不會照常動作（沒有被 preventDefault） */
const fire = (el: Node, type: string, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, ...init }))

const scanned = (text: string, format = 'QRCode') => mount(ScanResultView, { props: { outcome: toScanOutcome([{ format, text }]) }, attachTo: document.body })

describe('掃到的網址不讓統計程式看到', () => {
  it.each([
    'https://example.com/private/token?code=98765#frag',
    'http://example.com/a',
    'https://example.com/files/report.pdf?token=1',
    'https://maps.google.com/maps?q=25.03,121.56',
  ])('%s：左鍵、Ctrl、中鍵都看不到，照常開新分頁', (url) => {
    const link = scanned(url).get('[data-test="scan-open"]')
    expect(link.element.tagName).toBe('A')
    expect(link.attributes()).toMatchObject({ href: url, target: '_blank', rel: 'noopener noreferrer' })
    expect(fire(link.element, 'click')).toBe(true)
    expect(fire(link.element, 'click', { ctrlKey: true })).toBe(true)
    expect(fire(link.element, 'auxclick', { button: 1 })).toBe(true)
    expect(seen).toEqual([])
    // 長按、右鍵選單照舊
    expect(fire(link.element, 'contextmenu', { button: 2 })).toBe(true)
    expect(seen).toHaveLength(2)
  })

  it('按在連結裡面的元素或字上也一樣', () => {
    document.body.innerHTML = '<a data-private-link href="https://example.com/x"><span><b id="in">開啟</b></span></a>'
    fire(document.getElementById('in')!, 'click')
    fire(document.getElementById('in')!.firstChild!, 'auxclick', { button: 1 })
    expect(seen).toEqual([])
  })

  it.each(['data:image/png;base64,AAAA', 'blob:https://www.pocketool.app/1'])('下載用的連結（%s）也看不到，照常下載', (href) => {
    document.body.innerHTML = `<a id="a" download="qrcode.png" href="${href}"></a>`
    expect(fire(document.getElementById('a')!, 'click')).toBe(true)
    expect(seen).toEqual([])
  })

  it('對照：沒有標的連結，統計程式照樣看得到；標在別的元素上不算', () => {
    document.body.innerHTML = '<div data-private-link><a id="a" href="https://example.com/y">y</a></div>'
    fire(document.getElementById('a')!, 'click')
    fire(document.getElementById('a')!, 'auxclick', { button: 1 })
    expect(seen).toEqual(['click', 'click', 'auxclick', 'auxclick'].map((type) => `${type} https://example.com/y`))
  })

  it.each([
    ['QRCode', 'https://example.com/a'], ['QRCode', 'tel:0912345678'], ['QRCode', 'mailto:ming@example.com?subject=hi'], ['QRCode', 'SMSTO:0912345678:hi'],
    ['QRCode', 'WIFI:T:WPA;S:Home;P:pass;;'], ['QRCode', 'BEGIN:VCARD\nVERSION:3.0\nN:王;小明\nTEL:0912345678\nURL:https://example.com/me\nEND:VCARD'],
    ['QRCode', 'geo:25.03,121.56'], ['QRCode', 'javascript:alert(1)'], ['QRCode', 'hello'], ['Code128', 'https://example.com/b'],
  ])('結果裡用掃到的內容做成的連結都有標（%s %s）', (format, text) => {
    for (const a of scanned(text, format).findAll('a')) expect(a.attributes('data-private-link'), a.html()).toBeDefined()
  })
})
