import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import GeneratorTool from './GeneratorTool.vue'
import QrPreview from './QrPreview.vue'
import { putScanHandoff, takeScanHandoff, clearScanHandoff } from '@/utils/scan-handoff'
import StylePanel from './StylePanel.vue'
import { COPY_MESSAGES, SIZE_ERROR } from '@/composables/useQrCode'
import { defaultStyle } from '@/types'
import { uiCopyZh } from '@/locales/ui'

// 記下每個 QR Code 物件的畫法與下載呼叫：預覽框畫 canvas、手機預覽列的縮圖畫 svg，每次變動各建一個新的
// 圖存成 data: 網址時帶著畫法，認得出下載的是哪一種；empty 是「畫好的圖不見了」
type Made = { type: string }
const qr = vi.hoisted(() => ({ made: [] as Made[], empty: false }))
vi.mock('qr-code-styling', () => ({
  default: class {
    rec: Made
    constructor(o: { type: string }) { this.rec = { type: o.type }; qr.made.push(this.rec) }
    append(box: HTMLElement) {
      const canvas = document.createElement('canvas')
      const ctx = { getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(qr.empty ? 0 : 255) }) }
      Object.assign(canvas, { getContext: () => ctx, toDataURL: (type: string) => `data:${type},${this.rec.type}` })
      box.appendChild(canvas)
    }
    async getRawData() { return new Blob(['png'], { type: 'image/png' }) }
  },
}))

describe('GeneratorTool', () => {
  it('依 defaultType 預選類型並顯示對應輸入', () => {
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'wifi' } })
    expect(wrapper.find('[data-test="ssid"]').exists()).toBe(true)
  })
  it('預設 url 類型', () => {
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    expect(wrapper.find('input[type="url"]').exists()).toBe(true)
  })
  it('再按一次已經選著的類型：內容、預覽與下載都不變；換到別種才清掉', async () => {
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await wrapper.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    const tab = (name: string) => wrapper.findAll('button').find(b => b.text() === name)!
    await tab('網址').trigger('click')
    await flushPromises()
    expect(wrapper.find<HTMLInputElement>('input[type="url"]').element.value).toBe('https://example.com')
    expect(wrapper.findComponent(QrPreview).props('data')).toBe('https://example.com')
    expect(wrapper.find('[data-test="dl-png"]').attributes('disabled')).toBeUndefined()
    await tab('純文字').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(QrPreview).props('data')).toBe('')
    expect(wrapper.find('[data-test="dl-png"]').attributes('disabled')).toBeDefined()
  })
  it('超過容量時下載按鈕應停用', async () => {
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'text' } })
    const textarea = wrapper.find('textarea')
    expect(textarea.exists()).toBe(true)
    // Type a string exceeding the max L-level capacity (2953 bytes)
    await textarea.setValue('a'.repeat(2954))
    await nextTick()
    expect(wrapper.find('[data-test="dl-png"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-test="dl-svg"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-test="dl-jpg"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-test="dl-copy"]').attributes('disabled')).toBeDefined()
  })
  it('圖片放不下內容加四周留白時，下載與複製也停用，錯誤會被念出來（滑桿範圍內不會發生）', async () => {
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await wrapper.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    expect(wrapper.find('[data-test="dl-png"]').attributes('disabled')).toBeUndefined()
    // 25 個模組加兩側各 4 個要 33 像素，30 像素連 1 像素的模組都放不下
    wrapper.findComponent(StylePanel).vm.$emit('update:modelValue', { ...defaultStyle, width: 30 })
    await flushPromises()
    const err = wrapper.find('[data-test="qr-capacity-error"]')
    expect(err.text()).toBe(SIZE_ERROR)
    expect(err.attributes('role')).toBe('alert')
    for (const t of ['dl-png', 'dl-svg', 'dl-jpg', 'dl-copy']) {
      expect(wrapper.find(`[data-test="${t}"]`).attributes('disabled'), t).toBeDefined()
    }
  })
})

describe('內容改成不能用的那一刻（#31）', () => {
  it('預覽、四顆按鈕一起失效，不留上一筆可以下載；改對就恢復', async () => {
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    const field = w.find('input[type="url"]')
    const disabled = () => ['dl-png', 'dl-svg', 'dl-jpg', 'dl-copy', 'dock-png', 'dock-copy'].map(t => w.find(`[data-test="${t}"]`).attributes('disabled') !== undefined)
    await field.setValue('https://example.com')
    await flushPromises()
    expect(disabled()).toEqual([false, false, false, false, false, false])
    await field.setValue('javascript://alert(1)')
    await flushPromises()
    expect(w.findComponent(QrPreview).props('data')).toBe('')
    expect(disabled()).toEqual([true, true, true, true, true, true])
    await field.setValue('https://example.com/ok')
    await flushPromises()
    expect(w.findComponent(QrPreview).props('data')).toBe('https://example.com/ok')
    expect(disabled()).toEqual([false, false, false, false, false, false])
  })
})

describe('從 /scan/ 交棒過來的內容', () => {
  beforeEach(() => clearScanHandoff())

  it('切到對應類型，並把欄位填回去', async () => {
    putScanHandoff({
      kind: 'qr', type: 'wifi',
      data: { ssid: 'Cafe', password: 'pw', encryption: 'WPA', hidden: false },
    })
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await nextTick()
    await nextTick()
    expect((wrapper.find('[data-test="ssid"]').element as HTMLInputElement).value).toBe('Cafe')
    expect((wrapper.find('[data-test="password"]').element as HTMLInputElement).value).toBe('pw')
  })

  it('還原出來的 payload 與掃到的字串一模一樣', async () => {
    putScanHandoff({
      kind: 'qr', type: 'wifi',
      data: { ssid: 'Cafe', password: 'pw', encryption: 'WPA', hidden: false },
    })
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await nextTick()
    await nextTick()
    expect(wrapper.findComponent(QrPreview).props('data')).toBe('WIFI:T:WPA;S:Cafe;P:pw;H:false;;')
  })

  it('同型別（例如在 /url/ 收到網址交棒）也要填得進去', async () => {
    putScanHandoff({ kind: 'qr', type: 'url', data: { url: 'https://example.com/a' } })
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await nextTick()
    await nextTick()
    expect((wrapper.find('input[type="url"]').element as HTMLInputElement).value).toBe('https://example.com/a')
  })

  it('只吃一次：第二個產生器不會再拿到同一筆', async () => {
    putScanHandoff({ kind: 'qr', type: 'url', data: { url: 'https://example.com/a' } })
    mount(GeneratorTool, { props: { defaultType: 'url' } })
    await nextTick()
    const second = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await nextTick()
    await nextTick()
    expect((second.find('input[type="url"]').element as HTMLInputElement).value).toBe('')
  })

  it('沒有交棒時維持原本的空白行為', async () => {
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await nextTick()
    expect((wrapper.find('input[type="url"]').element as HTMLInputElement).value).toBe('')
  })

  it('交棒內容不會落到網址或瀏覽器儲存空間', async () => {
    putScanHandoff({
      kind: 'qr', type: 'wifi',
      data: { ssid: 'Cafe', password: 'secret', encryption: 'WPA', hidden: false },
    })
    mount(GeneratorTool, { props: { defaultType: 'wifi' } })
    await nextTick()
    await nextTick()
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('一維碼的交棒不歸它管，會被丟掉而不是硬塞', async () => {
    putScanHandoff({ kind: 'barcode', symbology: 'ean13', value: '4710088331236' })
    const wrapper = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await nextTick()
    await nextTick()
    expect((wrapper.find('input[type="url"]').element as HTMLInputElement).value).toBe('')
    expect(takeScanHandoff()).toBeNull()
  })
})

describe('手機底部預覽列（#11）', () => {
  /**
   * 手機寬度、預覽區在視窗下方。IntersectionObserver 由測試決定什麼時候通知。
   * 螢幕寬度先是桌機、掛上之後才轉成手機（narrow() 發 change）：預覽框與縮圖同時動態 import
   * 被 vi.mock 的套件時，vitest 會把後到的那個解析成真的套件，所以讓縮圖晚一步才建。
   */
  function phone() {
    const listeners = new Set<() => void>()
    const mq = { matches: false, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) }
    vi.stubGlobal('matchMedia', vi.fn((q: string) => (q.includes('prefers-reduced-motion') ? { ...mq, matches: false } : mq)))
    let cb: IntersectionObserverCallback | null = null
    vi.stubGlobal('IntersectionObserver', class {
      constructor(f: IntersectionObserverCallback) { cb = f }
      observe() {}
      disconnect() {}
    })
    return {
      below: (v: boolean) => cb?.([{ isIntersecting: !v } as IntersectionObserverEntry], {} as IntersectionObserver),
      narrow: async () => { await flushPromises(); mq.matches = true; for (const f of listeners) f(); await flushPromises() },
    }
  }
  const dockShown = (w: ReturnType<typeof mount>) => (w.find('[data-test="preview-dock"]').element as HTMLElement).style.display !== 'none'

  beforeEach(() => { qr.made.length = 0 })
  afterEach(() => { vi.unstubAllGlobals(); document.documentElement.classList.remove('has-preview-dock') })

  it('結構：預覽區可以接焦點、零高度的「預覽區的底」排在下載鈕後面、預覽列在工具卡裡（不用 Teleport）', () => {
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    const zone = w.find('[data-test="preview-zone"]')
    expect(zone.attributes('tabindex')).toBe('-1')
    expect(zone.element.lastElementChild?.getAttribute('data-test')).toBe('preview-end')
    expect(zone.find('[data-test="dl-png"]').exists()).toBe(true)
    expect(w.find('.card [data-test="preview-dock"]').exists()).toBe(true)
  })

  it('預覽框與下載鈕、狀態列在同一個黏著的框裡，預覽框自己不黏（只黏它會往下滑、蓋住下載鈕）', () => {
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    const sticky = w.find('[data-test="preview-sticky"]')
    expect(sticky.classes()).toContain('preview-sticky')
    for (const t of ['qr-container', 'dl-png', 'dl-svg', 'dl-jpg', 'dl-copy', 'copy-status']) expect(sticky.find(`[data-test="${t}"]`).exists(), t).toBe(true)
    expect(w.findAll('[data-test="preview-zone"] .sticky')).toHaveLength(0)
  })

  it('桌機寬度（預設的 happy-dom 1024px）：輸入後也不出現，也不多建一份 QR Code', async () => {
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    expect(dockShown(w)).toBe(false)
    expect(qr.made.map((m) => m.type)).toEqual(['canvas'])
  })

  it('手機：輸入前不出現；輸入後、預覽區還在下方時出現；捲到預覽區就收起來', async () => {
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await io.narrow()
    io.below(true)
    await nextTick()
    expect(dockShown(w)).toBe(false)
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    expect(dockShown(w)).toBe(true)
    io.below(false)
    await nextTick()
    expect(dockShown(w)).toBe(false)
  })

  it('預覽列的「下載 PNG」走預覽框（canvas）那一份，不是縮圖', async () => {
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await io.narrow()
    io.below(true)
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    expect(new Set(qr.made.map((m) => m.type))).toEqual(new Set(['canvas', 'svg']))
    const files: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { files.push(`${this.download} ${this.href}`) })
    await w.find('[data-test="dock-png"]').trigger('click')
    await flushPromises()
    expect(files).toEqual(['qrcode.png data:image/png,canvas'])
    click.mockRestore()
  })

  it('圖畫不出來：不給檔案，預覽列與狀態列都說明；再按一次先收掉，畫得出來就不再說', async () => {
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await io.narrow()
    io.below(true)
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    const files: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { files.push(this.download) })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      qr.empty = true
      await w.find('[data-test="dock-png"]').trigger('click')
      await vi.advanceTimersByTimeAsync(1000)
      expect(files).toEqual([])
      expect(w.find('[data-test="copy-status"]').text()).toBe(uiCopyZh.preview.downloadFailed)
      expect(w.find('[data-test="dock-copy-failed"]').text()).toBe(uiCopyZh.preview.downloadFailed)
      qr.empty = false
      await w.find('[data-test="dl-jpg"]').trigger('click')
      expect(w.find('[data-test="copy-status"]').text()).toBe('')
      await vi.advanceTimersByTimeAsync(1000)
      expect(files).toEqual(['qrcode.jpeg'])
      expect(w.find('[data-test="copy-status"]').text()).toBe('')
    } finally {
      qr.empty = false
      vi.useRealTimers()
      click.mockRestore()
    }
  })

  it('超過容量時預覽列的下載與複製也停用', async () => {
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'text' } })
    await io.narrow()
    io.below(true)
    await w.find('textarea').setValue('a'.repeat(2954))
    await flushPromises()
    expect(w.find('[data-test="dock-png"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-test="dock-copy"]').attributes('disabled')).toBeDefined()
  })

  it('點縮圖：焦點移到預覽區，再捲過去', async () => {
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' }, attachTo: document.body })
    await io.narrow()
    io.below(true)
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    const zone = w.find('[data-test="preview-zone"]').element as HTMLElement
    const scroll = vi.fn()
    zone.scrollIntoView = scroll
    await w.find('[data-test="dock-expand"]').trigger('click')
    expect(document.activeElement).toBe(zone)
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }))
    w.unmount()
  })

  it('預覽列收著（打字中、鍵盤開著）時縮圖不跟著每個字重畫；出現時才畫', async () => {
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'text' } })
    await io.narrow()
    io.below(false) // 預覽列收著
    for (const v of ['h', 'he', 'hel', 'hell', 'hello']) {
      await w.find('textarea').setValue(v)
      await nextTick()
    }
    await flushPromises()
    expect(dockShown(w)).toBe(false)
    expect(qr.made.filter((m) => m.type === 'svg')).toHaveLength(0)
    expect(qr.made.filter((m) => m.type === 'canvas').length).toBeGreaterThanOrEqual(5) // 預覽框照常跟著每個字畫

    io.below(true)
    await flushPromises()
    expect(dockShown(w)).toBe(true)
    const thumbs = () => qr.made.filter((m) => m.type === 'svg').length
    expect(thumbs()).toBe(1) // 只畫一次，沒有多畫
    await w.find('textarea').setValue('hello!')
    await nextTick()
    expect(thumbs()).toBe(2) // 出現之後照常跟著內容變
  })

  it('輸入的內容不會落到網址或瀏覽器儲存空間', async () => {
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await io.narrow()
    io.below(true)
    await w.find('input[type="url"]').setValue('https://example.com/secret')
    await flushPromises()
    expect(dockShown(w)).toBe(true)
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
})

/**
 * 複製：iOS 上所有瀏覽器（WebKit）只在使用者這一下點擊還有效時允許寫入剪貼簿，按鈕的 click 一路到
 * clipboard.write 中間不能 await 任何東西，否則被拒絕而且畫面上什麼都沒說。結果一定要讓人看到。
 */
describe('複製圖片', () => {
  class FakeItem { constructor(public data: Record<string, unknown>) {} }
  function clipboard(write: () => Promise<void> = async () => {}) {
    const spy = vi.fn(write)
    vi.stubGlobal('ClipboardItem', FakeItem)
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ write: spy } as unknown as Clipboard)
    return spy
  }
  function phone() {
    const listeners = new Set<() => void>()
    const mq = { matches: false, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) }
    vi.stubGlobal('matchMedia', vi.fn(() => mq))
    let cb: IntersectionObserverCallback | null = null
    vi.stubGlobal('IntersectionObserver', class {
      constructor(f: IntersectionObserverCallback) { cb = f }
      observe() {}
      disconnect() {}
    })
    return {
      below: (v: boolean) => cb?.([{ isIntersecting: !v } as IntersectionObserverEntry], {} as IntersectionObserver),
      narrow: async () => { await flushPromises(); mq.matches = true; for (const f of listeners) f(); await flushPromises() },
    }
  }
  const status = (w: ReturnType<typeof mount>) => w.find('[data-test="copy-status"]')

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.documentElement.classList.remove('has-preview-dock')
  })

  it('按下的當下就寫剪貼簿；成功後按鈕改成「已複製」，狀態列寫出結果（螢幕報讀器會唸）', async () => {
    const write = clipboard()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    expect(status(w).attributes('role')).toBe('status')
    expect(status(w).text()).toBe('')
    const clicked = w.find('[data-test="dl-copy"]').trigger('click')
    expect(write).toHaveBeenCalledOnce() // 同一個同步流程裡就呼叫了
    await clicked
    await flushPromises()
    expect(w.find('[data-test="dl-copy"]').text()).toBe('已複製')
    expect(status(w).text()).toBe(COPY_MESSAGES.copied)
  })

  it('「已複製」過幾秒自動收回；內容一改也馬上收回', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    clipboard()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    await w.find('[data-test="dl-copy"]').trigger('click')
    await flushPromises()
    expect(status(w).text()).toBe(COPY_MESSAGES.copied)
    vi.advanceTimersByTime(3000)
    await nextTick()
    expect(status(w).text()).toBe('')
    expect(w.find('[data-test="dl-copy"]').text()).toBe('複製')

    await w.find('[data-test="dl-copy"]').trigger('click')
    await flushPromises()
    expect(status(w).text()).toBe(COPY_MESSAGES.copied)
    await w.find('input[type="url"]').setValue('https://example.com/other')
    await nextTick()
    expect(status(w).text()).toBe('')
  })

  it('手機預覽列的「複製」被拒絕（iOS 以前就是這樣）：預覽列與狀態列都說明改用下載 PNG', async () => {
    const write = clipboard(async () => { throw new DOMException('not allowed', 'NotAllowedError') })
    const io = phone()
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await io.narrow()
    io.below(true)
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    const clicked = w.find('[data-test="dock-copy"]').trigger('click')
    expect(write).toHaveBeenCalledOnce()
    await clicked
    await flushPromises()
    expect(w.find('[data-test="dock-copy-failed"]').text()).toBe(COPY_MESSAGES.failed)
    expect(status(w).text()).toBe(COPY_MESSAGES.failed)
    expect(w.find('[data-test="dock-copy"]').text()).toBe('複製')
  })

  it('不支援複製圖片的瀏覽器：一樣說明改用下載 PNG，不是什麼都沒發生', async () => {
    vi.stubGlobal('ClipboardItem', undefined)
    const w = mount(GeneratorTool, { props: { defaultType: 'url' } })
    await w.find('input[type="url"]').setValue('https://example.com')
    await flushPromises()
    await w.find('[data-test="dl-copy"]').trigger('click')
    await flushPromises()
    expect(status(w).text()).toBe(COPY_MESSAGES.failed)
  })
})
