/**
 * 預覽框與縮圖照真的 qr-code-styling 跑（不 mock）。這幾件事只有真的套件才測得出來：
 *
 * - 圖要放進目前的容器。容器被 v-if 換掉，新容器就一直是空的（v1.7.0 以前，超過容量再改短，預覽框空白、縮圖卻有圖）。
 * - 每次變動都換一個新的物件：取消漸層、移除 LOGO 之後不留舊值，舊的那一輪慢慢畫完也碰不到新的圖。
 * - 建構子會馬上畫一次，內容塞不下就丟 'code length overflow'。縮圖在超過容量時才掛上，
 *   以前會在 onMounted 丟例外、之後永遠是空的。
 * - 縮圖在預覽列收著（打字、鍵盤開著）時不重畫，出現時才補畫一次。
 *
 * happy-dom 裡 canvas 不會真的畫出像素，但 canvas／svg 元素會照套件的邏輯放進容器，這裡驗的就是放到哪裡。
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, ref, nextTick } from 'vue'
import QRCodeStyling from 'qr-code-styling'
import QrPreview from './QrPreview.vue'
import QrThumb from './QrThumb.vue'
import { useQrCode } from '@/composables/useQrCode'
import { defaultStyle } from '@/types'

const TOO_LONG = 'a'.repeat(3000) // 超過所有耐髒程度的容量
const qrStyle = { ...defaultStyle, width: 120 }

afterEach(() => { vi.restoreAllMocks() })

describe('預覽框（QrPreview）', () => {
  it('超過容量再改短：預覽框畫回來，而且還是同一個容器', async () => {
    const w = mount(QrPreview, { props: { data: 'https://example.com', style: qrStyle } })
    await flushPromises()
    const box = () => w.find('[data-test="qr-container"]').element as HTMLElement
    const first = box()
    expect(first.querySelector('canvas')).not.toBeNull()

    await w.setProps({ data: TOO_LONG })
    await flushPromises()
    expect(w.find('[data-test="qr-capacity-error"]').exists()).toBe(true)
    expect(box().style.display).toBe('none')

    await w.setProps({ data: 'hello again' })
    await flushPromises()
    expect(w.find('[data-test="qr-capacity-error"]').exists()).toBe(false)
    expect(box()).toBe(first)
    expect(box().style.display).not.toBe('none')
    expect(box().querySelector('canvas')).not.toBeNull()
  })

  it('一開始就超過容量：不丟例外、顯示錯誤；改短之後畫得出來', async () => {
    const w = mount(QrPreview, { props: { data: TOO_LONG, style: qrStyle } })
    await flushPromises()
    expect(w.find('[data-test="qr-capacity-error"]').exists()).toBe(true)
    await w.setProps({ data: 'short' })
    await flushPromises()
    expect(w.find('[data-test="qr-container"] canvas').exists()).toBe(true)
  })
})

describe('useQrCode 的容器換掉時', () => {
  it('畫好的圖搬到新的容器（不管元件用 v-if 還是 v-show 切）', async () => {
    const which = ref<'a' | 'b'>('a')
    const Host = defineComponent({
      setup() {
        const { container } = useQrCode(ref('https://example.com'), ref(qrStyle))
        return () => which.value === 'a'
          ? h('div', { key: 'a', ref: container, 'data-test': 'a' })
          : h('div', { key: 'b', ref: container, 'data-test': 'b' })
      },
    })
    const w = mount(Host)
    await flushPromises()
    expect(w.find('[data-test="a"] canvas').exists()).toBe(true)
    which.value = 'b'
    await flushPromises()
    expect(w.find('[data-test="b"] canvas').exists()).toBe(true)
  })
})

describe('外觀改了再改回來', () => {
  const png = 'data:image/png;base64,AAAA'
  /** 用 svg 畫，圖樣看得到；id 帶流水號，比之前拿掉 */
  async function mountSvg(style: typeof qrStyle) {
    const current = ref(style)
    let api!: ReturnType<typeof useQrCode>
    const Host = defineComponent({
      setup() { api = useQrCode(ref('https://example.com'), current, 'svg'); return () => h('div', { ref: api.container }) },
    })
    const w = mount(Host)
    await flushPromises()
    const svg = () => {
      const all = w.element.querySelectorAll('svg')
      expect(all).toHaveLength(1)
      return all[0]!.outerHTML.replace(/-\d+(?=["')])/g, '')
    }
    return { svg, set: async (s: typeof qrStyle) => { current.value = s; await flushPromises() } }
  }

  it('取消漸層：跟從來沒勾過一模一樣，之後改方塊顏色也有作用', async () => {
    const { svg, set } = await mountSvg(qrStyle)
    const plain = svg()
    await set({ ...qrStyle, useGradient: true })
    expect(svg()).toContain('linearGradient')
    await set(qrStyle)
    expect(svg()).toBe(plain)
    await set({ ...qrStyle, dotColor: '#0b6e4f' })
    expect(svg()).toContain('#0b6e4f')
  })

  it('移除 LOGO：跟從來沒放過一模一樣；慢的那張 LOGO 後來才載入，也不會蓋回來', async () => {
    const images: { onload: (() => void) | null; width: number; height: number }[] = []
    const Real = window.Image
    // happy-dom 不會真的載入圖片：由測試決定什麼時候載完
    vi.stubGlobal('Image', class { onload = null; onerror = null; width = 40; height = 40; src = ''; constructor() { images.push(this) } })
    window.Image = globalThis.Image
    try {
      const { svg, set } = await mountSvg(qrStyle)
      const plain = svg()
      await set({ ...qrStyle, logoDataUrl: png })
      expect(images).toHaveLength(1)
      await set(qrStyle)
      expect(svg()).toBe(plain)
      images[0]!.onload?.()
      await flushPromises()
      expect(svg()).toBe(plain)
      expect(svg()).not.toContain('<image')
    } finally {
      vi.unstubAllGlobals()
      window.Image = Real
    }
  })
})

describe('手機預覽列的縮圖（QrThumb）', () => {
  it('超過容量時才掛上：不丟例外、顯示錯誤圖示；改短之後縮圖畫得出來', async () => {
    const w = mount(QrThumb, { props: { data: TOO_LONG, qrStyle, active: true } })
    await flushPromises()
    expect(w.find('[data-test="dock-qr-error"]').exists()).toBe(true)
    await w.setProps({ data: 'https://example.com' })
    await flushPromises()
    expect(w.find('[data-test="dock-qr-error"]').exists()).toBe(false)
    expect(w.find('[data-test="dock-qr"] svg').exists()).toBe(true)
  })

  it('預覽列收著時不畫也不重畫；出現時用最新的內容補畫一次', async () => {
    const update = vi.spyOn(QRCodeStyling.prototype, 'update')
    const w = mount(QrThumb, { props: { data: 'a', qrStyle, active: false } })
    await flushPromises()
    for (const d of ['ab', 'abc', 'abcd']) {
      await w.setProps({ data: d })
      await nextTick()
    }
    expect(update).not.toHaveBeenCalled()
    expect(w.find('[data-test="dock-qr"] svg').exists()).toBe(false)

    await w.setProps({ active: true })
    await flushPromises()
    expect(update).toHaveBeenCalledOnce() // 建構子裡那一次
    expect((update.mock.contexts[0] as QRCodeStyling)._options.data).toBe('abcd')
    expect(w.find('[data-test="dock-qr"] svg').exists()).toBe(true)

    // 出現之後照常跟著內容重畫；再收起來就停
    await w.setProps({ data: 'abcde' })
    expect(update).toHaveBeenCalledTimes(2)
    await w.setProps({ active: false })
    await w.setProps({ data: 'abcdef' })
    expect(update).toHaveBeenCalledTimes(2)
    // 收著時沒有變動就不必補畫
    await w.setProps({ active: true })
    expect(update).toHaveBeenCalledTimes(3)
    await w.setProps({ active: false })
    await w.setProps({ active: true })
    expect(update).toHaveBeenCalledTimes(3)
  })
})
