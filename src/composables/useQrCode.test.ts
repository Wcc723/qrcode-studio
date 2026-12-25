import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, ref, h } from 'vue'
import { defaultStyle, type QrStyleOptions } from '@/types'

/**
 * 下載（PNG、JPG）與複製都重新畫一塊、存完確認圖還在：瀏覽器畫圖的行程被關掉時，放著的畫布會變成整塊透明。
 *
 * 透明背景下載 JPG：JPEG 沒有透明，直接把畫布編成 JPEG 時透明的地方會變成黑色，
 * 深色方塊壓在黑底上就掃不出來（實測 Chromium 與 WebKit 都是全黑底），所以要先疊到白底上。
 */
const lib = vi.hoisted(() => ({
  options: [] as Record<string, unknown>[],
  /** 依序是每一塊畫布畫好之後還在不在；沒寫的都在。畫布本身在 canvases */
  lost: [] as boolean[],
  canvases: [] as { lost: boolean }[],
  /** 套件一直沒畫完（LOGO 載入失敗時就是這樣） */
  stuck: false,
}))
vi.mock('qr-code-styling', () => ({
  default: class {
    canvas: HTMLCanvasElement
    constructor(o: Record<string, unknown>) {
      this.canvas = document.createElement('canvas')
      Object.assign(this.canvas, { width: 200, height: 200, lost: lib.lost[lib.options.length] ?? false })
      lib.options.push(o)
      lib.canvases.push(this.canvas as unknown as { lost: boolean })
    }
    append(box: HTMLElement) { box.appendChild(this.canvas) }
    get _canvasDrawingPromise() { return lib.stuck ? new Promise<void>(() => {}) : Promise.resolve() }
    getRawData = (type: string) => lib.stuck ? new Promise(() => {}) : Promise.resolve(new Blob([type === 'svg' ? '<svg>碼</svg>' : 'png']))
  },
}))
const saved = vi.hoisted(() => ({ saveBlob: vi.fn(), saveUrl: vi.fn() }))
vi.mock('@/utils/save-blob', () => saved)

import { useQrCode, mapToQrOptions, SIZE_ERROR } from './useQrCode'

function setup(style: Partial<QrStyleOptions>, draw?: 'canvas' | 'svg', data = 'https://example.com') {
  let api!: ReturnType<typeof useQrCode>
  const Host = defineComponent({
    setup() {
      api = useQrCode(ref(data), ref({ ...defaultStyle, ...style }), draw)
      return () => h('div', { ref: api.container })
    },
  })
  mount(Host)
  return () => api
}

enableAutoUnmount(afterEach)
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  lib.options.length = 0
  lib.lost.length = 0
  lib.canvases.length = 0
  lib.stuck = false
  saved.saveUrl.mockClear()
  const realCreate = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    const el = realCreate(tag)
    if (tag !== 'canvas') return el
    const canvas = el as HTMLCanvasElement & { lost?: boolean }
    const ctx = {
      set fillStyle(v: string) { calls.push(`fillStyle ${v}`) },
      fillRect: () => calls.push('fillRect'),
      drawImage: () => calls.push('drawImage'),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(canvas.lost ? 0 : 255) }),
    }
    return Object.assign(canvas, {
      getContext: () => ctx,
      toBlob: (cb: (b: Blob) => void, type: string) => cb(new Blob([canvas.lost ? '空的' : '有圖'], { type })),
      toDataURL: (type: string) => { calls.push(`toDataURL ${type}`); return `data:${type},${canvas.lost ? '空的' : '有圖'}` },
    })
  }) as typeof document.createElement)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useQrCode 下載', () => {
  const png = 'data:image/png,有圖'
  const jpg = 'data:image/jpeg,有圖'

  it('透明背景下載 JPG：先鋪白底再畫 QR Code，存成 qrcode.jpeg', async () => {
    const api = setup({ bgColor: 'transparent' })
    await flushPromises()
    expect(await api().download('jpeg')).toBe(true)
    expect(calls).toEqual(['fillStyle #ffffff', 'fillRect', 'drawImage', 'toDataURL image/jpeg'])
    expect(saved.saveUrl.mock.calls).toEqual([[jpg, 'qrcode.jpeg']])
  })

  it('透明背景下載 PNG：照常保留透明，不鋪白底；SVG 是套件給的原文', async () => {
    const api = setup({ bgColor: 'transparent' })
    await flushPromises()
    expect(await api().download('png')).toBe(true)
    expect(calls).toEqual(['toDataURL image/png'])
    expect(saved.saveUrl.mock.calls).toEqual([[png, 'qrcode.png']])
    expect(await api().download('svg')).toBe(true)
    expect(saved.saveUrl).toHaveBeenLastCalledWith(`data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg>碼</svg>')}`, 'qrcode.svg')
  })

  it('圖片大小放不下內容加四周 4 模組留白時：不畫、說明原因，三種下載都擋下來', async () => {
    const api = setup({ width: 100, errorCorrectionLevel: 'H' }, undefined, 'https://example.com/' + 'a'.repeat(400))
    await flushPromises()
    expect(api().error.value).toBe(SIZE_ERROR)
    for (const ext of ['png', 'svg', 'jpeg'] as const) expect(await api().download(ext)).toBe(false)
    expect(lib.options).toHaveLength(0)
    expect(saved.saveUrl).not.toHaveBeenCalled()
    expect(await api().copyImage()).toBe(false)
  })

  it('不透明背景下載 JPG：不必另外處理', async () => {
    const api = setup({ bgColor: '#ffffff' })
    await flushPromises()
    await api().download('jpeg')
    expect(calls).toEqual(['toDataURL image/jpeg'])
    expect(saved.saveUrl.mock.calls).toEqual([[jpg, 'qrcode.jpeg']])
  })

  it('預覽那一塊變空了：重新畫一塊來存，預覽也一起補回來', async () => {
    const api = setup({})
    await flushPromises()
    lib.canvases[0]!.lost = true
    expect(await api().download('png')).toBe(true)
    expect(saved.saveUrl.mock.calls).toEqual([[png, 'qrcode.png']])
    expect(lib.options).toHaveLength(3) // 預覽、下載、補畫的預覽
    expect(api().container.value!.querySelectorAll('canvas')).toHaveLength(1)
    expect(api().container.value!.firstChild).toBe(lib.canvases[2])
  })

  it('下載照按下去那一刻的內容：等的時候改了字也不混進來', async () => {
    const text = ref('第一版')
    let api!: ReturnType<typeof useQrCode>
    mount(defineComponent({ setup() { api = useQrCode(text, ref({ ...defaultStyle })); return () => h('div', { ref: api.container }) } }))
    await flushPromises()
    const done = api.download('png')
    text.value = '第二版'
    await done
    const [, drawn] = lib.options
    expect(drawn!.data).toBe(mapToQrOptions('第一版', { ...defaultStyle }).data)
  })

  describe('剛畫好就不見了', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
    afterEach(() => { vi.useRealTimers() })
    async function save(run: () => Promise<unknown>) {
      const result = run()
      await vi.advanceTimersByTimeAsync(2000)
      return result
    }

    it.each([['png', {}], ['jpeg', {}], ['jpeg', { bgColor: 'transparent' }]] as const)('%s %j：第一次是空的就重畫一次，存第二次的', async (ext, style) => {
      lib.lost.push(false, true, false)
      const api = setup(style)
      await flushPromises()
      expect(await save(() => api().download(ext))).toBe(true)
      expect(saved.saveUrl.mock.calls).toEqual([[`data:image/${ext},有圖`, `qrcode.${ext}`]])
      expect(lib.options).toHaveLength(3)
    })

    it('兩次都是空的：不給檔案，回 false 讓畫面說明', async () => {
      lib.lost.push(false, true, true)
      const api = setup({})
      await flushPromises()
      expect(await save(() => api().download('png'))).toBe(false)
      expect(saved.saveUrl).not.toHaveBeenCalled()
    })
  })
})

describe('從背景回來', () => {
  const back = () => document.dispatchEvent(new Event('visibilitychange'))

  it('預覽變空了就重畫；沒有變空的不動', async () => {
    const api = setup({})
    await flushPromises()
    back()
    expect(lib.options).toHaveLength(1)
    lib.canvases[0]!.lost = true
    back()
    expect(lib.options).toHaveLength(2)
    expect(api().container.value!.firstChild).toBe(lib.canvases[1])
  })

  it('剛回來那一下重畫的還是空的：隔一下再試一次，之後就停', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      lib.lost.push(true, true, true)
      setup({})
      await flushPromises()
      back()
      expect(lib.options).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(5000)
      expect(lib.options).toHaveLength(3)
    } finally { vi.useRealTimers() }
  })

  it('還在背景時不畫；離開頁面之後不再聽', async () => {
    let api!: ReturnType<typeof useQrCode>
    const w = mount(defineComponent({ setup() { api = useQrCode(ref('a'), ref({ ...defaultStyle })); return () => h('div', { ref: api.container }) } }))
    await flushPromises()
    lib.canvases[0]!.lost = true
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    back()
    expect(lib.options).toHaveLength(1)
    hidden.mockReturnValue(false)
    w.unmount()
    back()
    expect(lib.options).toHaveLength(1)
  })
})

describe('useQrCode 畫法', () => {
  it('預設畫成 canvas（預覽框，下載與複製都從這一份來）', async () => {
    setup({})
    await flushPromises()
    expect(lib.options.length).toBeGreaterThan(0)
    for (const o of lib.options) expect(o.type).toBe('canvas')
  })

  it('手機預覽列的縮圖畫成 svg：除了畫法，內容與外觀跟預覽框完全一樣', async () => {
    const style = { ...defaultStyle, dotColor: '#c2410c', useGradient: true, width: 600 }
    setup(style, 'svg')
    await flushPromises()
    expect(lib.options.length).toBeGreaterThan(0)
    for (const o of lib.options) {
      expect(o.type).toBe('svg')
      expect({ ...o, type: 'canvas' }).toEqual(mapToQrOptions('https://example.com', style))
    }
  })
})

/**
 * 複製：iOS 上所有瀏覽器（WebKit）只在使用者這一下點擊還有效時允許寫入剪貼簿，先 await 過任何東西
 * （載入套件、輸出 PNG）再寫就會被拒絕（NotAllowedError），而且畫面上什麼都沒說。
 * 所以 clipboard.write 要在呼叫 copyImage 的當下送出，PNG 用 Promise 交給 ClipboardItem。
 */
describe('useQrCode 複製', () => {
  class FakeItem { constructor(public data: Record<string, unknown>) {} }
  function clipboard(write: () => Promise<void> = async () => {}) {
    const spy = vi.fn(write)
    vi.stubGlobal('ClipboardItem', FakeItem)
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ write: spy } as unknown as Clipboard)
    return spy
  }
  const firstItem = (write: ReturnType<typeof clipboard>) => (write.mock.calls[0] as unknown as [FakeItem[]])[0][0]

  it('呼叫的當下就送出 clipboard.write（中間不 await），PNG 用 Promise 交給 ClipboardItem', async () => {
    const write = clipboard()
    const api = setup({})
    await flushPromises()
    const result = api().copyImage()
    expect(write).toHaveBeenCalledOnce()
    const png = firstItem(write).data['image/png']
    expect(png).toBeInstanceOf(Promise)
    const blob = await png
    expect(blob).toBeInstanceOf(Blob)
    expect((blob as Blob).type).toBe('image/png')
    await expect(result).resolves.toBe(true)
  })

  it('剛掛上、套件還沒載完就按：一樣當下送出，PNG 等畫好再填進去', async () => {
    const write = clipboard()
    const api = setup({})
    const result = api().copyImage()
    expect(write).toHaveBeenCalledOnce()
    await expect(firstItem(write).data['image/png']).resolves.toBeInstanceOf(Blob)
    await expect(result).resolves.toBe(true)
  })

  it('預覽那一塊變空了：複製到的是重新畫的', async () => {
    const write = clipboard()
    const api = setup({})
    await flushPromises()
    lib.canvases[0]!.lost = true
    const result = api().copyImage()
    expect(await (await firstItem(write).data['image/png'] as Blob).text()).toBe('有圖')
    await expect(result).resolves.toBe(true)
  })

  it('瀏覽器拒絕寫入（NotAllowedError）時回 false，讓畫面說明改用下載', async () => {
    const write = clipboard(async () => { throw new DOMException('not allowed', 'NotAllowedError') })
    const api = setup({})
    await flushPromises()
    await expect(api().copyImage()).resolves.toBe(false)
    expect(write).toHaveBeenCalledOnce()
  })

  it('沒有 ClipboardItem 的瀏覽器回 false，不丟例外', async () => {
    const write = clipboard()
    vi.stubGlobal('ClipboardItem', undefined)
    const api = setup({})
    await flushPromises()
    await expect(api().copyImage()).resolves.toBe(false)
    expect(write).not.toHaveBeenCalled()
  })

  it('超過容量時回 false，不寫剪貼簿', async () => {
    const write = clipboard()
    const api = setup({}, 'canvas', 'a'.repeat(3000))
    await flushPromises()
    await expect(api().copyImage()).resolves.toBe(false)
    expect(write).not.toHaveBeenCalled()
  })
})

describe('畫不出來的時候不會一直沒有反應', () => {
  afterEach(() => { vi.useRealTimers() })

  it.each(['png', 'svg'] as const)('套件一直沒畫完：等到期限就說沒有下載，之後畫得出來照樣能下載（%s）', async (ext) => {
    const api = setup({})
    await flushPromises()
    vi.useFakeTimers()
    lib.stuck = true
    const run = api().download(ext)
    await vi.advanceTimersByTimeAsync(25_000)
    await expect(run).resolves.toBe(false)
    expect(saved.saveUrl).not.toHaveBeenCalled()
    lib.stuck = false
    await expect(api().download(ext)).resolves.toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('瀏覽器給沒有內容的 data:, 時當成沒有畫出來', async () => {
    const api = setup({})
    await flushPromises()
    const create = document.createElement
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => Object.assign(create.call(document, tag), tag === 'canvas' ? { toDataURL: () => 'data:,' } : {})) as typeof document.createElement)
    await expect(api().download('jpeg')).resolves.toBe(false)
    expect(saved.saveUrl).not.toHaveBeenCalled()
  })
})
