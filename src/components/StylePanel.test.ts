import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import StylePanel from './StylePanel.vue'
import { defaultStyle, type QrStyleOptions } from '@/types'

describe('StylePanel', () => {
  it('改變方塊顏色時 emit 更新後的 style', async () => {
    const wrapper = mount(StylePanel, { props: { modelValue: { ...defaultStyle } } })
    await wrapper.find('[data-test="dotColor"]').setValue('#ff0000')
    const events = wrapper.emitted('update:modelValue')
    expect((events?.at(-1)?.[0] as any).dotColor).toBe('#ff0000')
  })
  it('切換透明背景', async () => {
    const wrapper = mount(StylePanel, { props: { modelValue: { ...defaultStyle } } })
    await wrapper.find('[data-test="transparent"]').setValue(true)
    const events = wrapper.emitted('update:modelValue')
    expect((events?.at(-1)?.[0] as any).bgColor).toBe('transparent')
  })
})

describe('顏色掃不到的提醒', () => {
  const panel = (style: Partial<QrStyleOptions>) => mount(StylePanel, { props: { modelValue: { ...defaultStyle, ...style } } })
  it('太淡、反白各有一句，改回來就收掉；提醒放在一直都在的狀態區裡，報讀器才念得到', async () => {
    const w = panel({})
    const status = () => w.get('[role="status"]')
    const region = status().element
    const pick = async (style: Partial<QrStyleOptions>) => {
      await w.setProps({ modelValue: { ...defaultStyle, ...style } })
      expect(status().element).toBe(region)
    }
    expect(status().text()).toBe('')
    await pick({ dotColor: '#ffff00' })
    const said = status().get('[data-test="color-faint"]')
    expect(said.text()).toContain('把方塊調深')
    // 拖色盤時還是同一種提醒：那句話不重建，報讀器不會一直重念
    await pick({ dotColor: '#d0d0d0' })
    expect(status().get('[data-test="color-faint"]').element).toBe(said.element)
    await pick({ dotColor: '#ffffff', bgColor: '#000000' })
    expect(status().get('[data-test="color-inverted"]').text()).toContain('改成深色方塊')
    expect(status().findAll('p')).toHaveLength(1)
    await pick({})
    expect(status().text()).toBe('')
  })
})

describe('LOGO', () => {
  /** happy-dom 不會真的載入圖片：由測試決定每張圖打不打得開、什麼時候有結果 */
  let images: { src: string; ok: () => void; bad: () => void }[] = []
  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(v: string) { images.push({ src: v, ok: () => this.onload?.(), bad: () => this.onerror?.() }) }
  }
  function mountPanel(style: Partial<QrStyleOptions> = {}) {
    images = []
    vi.stubGlobal('Image', FakeImage)
    const wrapper = mount(StylePanel, {
      props: {
        modelValue: { ...defaultStyle, ...style },
        'onUpdate:modelValue': (v: QrStyleOptions) => wrapper.setProps({ modelValue: v }),
      },
    })
    const input = wrapper.find<HTMLInputElement>('[data-test="logo"]')
    const pick = async (text: string, type = 'image/png') => {
      Object.defineProperty(input.element, 'files', { configurable: true, value: [new File([text], 'logo', { type })] })
      const before = images.length
      await input.trigger('change')
      await vi.waitFor(() => expect(images.length).toBe(before + 1))
      return images.at(-1)!
    }
    const cleared = vi.spyOn(input.element, 'value', 'set')
    return { wrapper, pick, cleared, model: () => wrapper.props('modelValue') as QrStyleOptions }
  }
  const alert = '[data-test="logo-unreadable"]'
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('打得開的圖：確認之後才放上去，容錯等級調成 H', async () => {
    const { wrapper, pick, model } = mountPanel()
    const img = await pick('a')
    expect(model().logoDataUrl).toBeNull()
    img.ok()
    await wrapper.vm.$nextTick()
    expect(model().logoDataUrl).toBe(img.src)
    expect(model().errorCorrectionLevel).toBe('H')
    expect(wrapper.find(alert).exists()).toBe(false)
  })

  it('打不開的圖（HEIC、壞掉的檔）：不放上去、說明原因、清空檔案欄；下一張打得開就收掉說明', async () => {
    const { wrapper, pick, model, cleared } = mountPanel()
    ;(await pick('heic', 'image/heic')).bad()
    await wrapper.vm.$nextTick()
    expect(model()).toEqual(defaultStyle)
    expect(wrapper.find(alert).text()).toBe('這張圖打不開，沒有放上去。請改用 PNG 或 JPG。')
    expect(wrapper.find(alert).attributes('role')).toBe('alert')
    expect(cleared).toHaveBeenCalledWith('')
    ;(await pick('b')).ok()
    await wrapper.vm.$nextTick()
    expect(model().logoDataUrl).toMatch(/^data:/)
    expect(wrapper.find(alert).exists()).toBe(false)
  })

  it('原本已經有 LOGO，換到打不開的圖：原本的留著', async () => {
    const { wrapper, pick, model } = mountPanel({ logoDataUrl: 'data:image/png;base64,OLD' })
    ;(await pick('bad')).bad()
    await wrapper.vm.$nextTick()
    expect(model().logoDataUrl).toBe('data:image/png;base64,OLD')
    expect(wrapper.find('[data-test="remove-logo"]').exists()).toBe(true)
  })

  it('移除：清掉 LOGO 與檔案欄，再選同一個檔也有反應', async () => {
    const { wrapper, pick, model, cleared } = mountPanel({ logoDataUrl: 'data:image/png;base64,OLD' })
    await wrapper.find('[data-test="remove-logo"]').trigger('click')
    expect(model().logoDataUrl).toBeNull()
    expect(cleared).toHaveBeenCalledWith('')
    ;(await pick('OLD')).ok()
    await wrapper.vm.$nextTick()
    expect(model().logoDataUrl).toMatch(/^data:/)
  })

  it('連選兩張、或還在讀就按移除：只有最後一次算數', async () => {
    const { wrapper, pick, model } = mountPanel({ logoDataUrl: 'data:image/png;base64,OLD' })
    const first = await pick('first')
    const second = await pick('second')
    second.ok()
    first.ok()
    first.bad()
    await wrapper.vm.$nextTick()
    expect(model().logoDataUrl).toBe(second.src)
    expect(wrapper.find(alert).exists()).toBe(false)
    const third = await pick('third')
    await wrapper.find('[data-test="remove-logo"]').trigger('click')
    third.ok()
    await wrapper.vm.$nextTick()
    expect(model().logoDataUrl).toBeNull()
  })
})
