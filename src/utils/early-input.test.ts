import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick, ref, vModelCheckbox, vModelSelect, vModelText, withDirectives } from 'vue'
import { holdEarlyInput } from './early-input'
import html from '../../index.html?raw'

/** 這一頁怎麼打開的 */
const opened = (type: string | null) => {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue(type ? [{ type } as unknown as PerformanceEntry] : [])
}
beforeEach(() => {
  opened('navigate')
  window.__earlyFields = new Set()
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** 跟正式頁面一樣：先有 HTML，使用者動過欄位，程式才接手 */
function page() {
  const text = ref(''), size = ref('300'), skip = ref(false), files = ref(0)
  /** 跟外觀設定一樣：整包一起換，每次都從目前的整包展開 */
  const style = ref({ color: '#c2410c', width: '1000' })
  const Style = defineComponent({
    props: { value: { type: Object, required: true } },
    emits: ['change'],
    setup: (props, { emit }) => () => (['color', 'width'] as const).map(key => h('input', {
      id: key, type: key === 'color' ? 'color' : 'range', min: 200, max: 2000, step: 100, value: props.value[key],
      onInput: (e: Event) => emit('change', { ...props.value, [key]: (e.target as HTMLInputElement).value }),
    })),
  })
  const App = defineComponent(() => () => h('div', [
    withDirectives(h('textarea', { id: 'list', 'onUpdate:modelValue': (v: string) => { text.value = v } }), [[vModelText, text.value]]),
    withDirectives(h('select', { id: 'size', 'onUpdate:modelValue': (v: string) => { size.value = v } }, [h('option', { value: '300' }, '300'), h('option', { value: '600' }, '600')]), [[vModelSelect, size.value]]),
    withDirectives(h('input', { id: 'skip', type: 'checkbox', 'onUpdate:modelValue': (v: boolean) => { skip.value = v } }), [[vModelCheckbox, skip.value]]),
    h('input', { id: 'file', type: 'file', onChange: (e: Event) => { files.value = (e.target as HTMLInputElement).files?.length ?? 0 } }),
    h(Style, { value: style.value, onChange: (v: typeof style.value) => { style.value = v } }),
  ]))
  document.body.innerHTML = '<div id="app"><div><textarea id="list"></textarea><select id="size"><option value="300" selected>300</option><option value="600">600</option></select>'
    + '<input id="skip" type="checkbox"><input id="file" type="file">'
    + '<!--[--><input id="color" type="color" min="200" max="2000" step="100" value="#c2410c"><input id="width" type="range" min="200" max="2000" step="100" value="1000"><!--]--></div></div>'
  const root = document.querySelector('#app')!
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
  /** 使用者在這一欄打字或選了東西 */
  const touch = (id: string, value?: string) => {
    if (value !== undefined) el<HTMLInputElement>(id).value = value
    window.__earlyFields?.add(el(id))
  }
  const take = async () => {
    const giveBack = holdEarlyInput(root)
    createSSRApp(App).mount(root, true)
    await giveBack()
    await nextTick()
  }
  return { text, size, skip, files, style, el, touch, take }
}

describe('程式接手之前就動過的欄位', () => {
  it('打的字留著，程式也拿得到', async () => {
    const p = page()
    p.touch('list', '編號\nA01')
    await p.take()
    expect([p.text.value, p.el<HTMLTextAreaElement>('list').value]).toEqual(['編號\nA01', '編號\nA01'])
  })
  it('下拉選單、勾選', async () => {
    const p = page()
    p.touch('size', '600')
    p.el<HTMLInputElement>('skip').checked = true
    p.touch('skip')
    await p.take()
    expect([p.size.value, p.skip.value]).toEqual(['600', true])
  })
  it('整包一起換的外觀設定，動過兩項：兩項都留著', async () => {
    const p = page()
    p.touch('color', '#0f766e')
    p.touch('width', '600')
    await p.take()
    expect(p.style.value).toEqual({ color: '#0f766e', width: '600' })
  })
  it('選的檔案：補送一次事件', async () => {
    const p = page()
    Object.defineProperty(p.el('file'), 'files', { value: [new File(['x'], 'a.png')], configurable: true })
    p.touch('file')
    await p.take()
    expect(p.files.value).toBe(1)
  })
  it('打字打到一半：游標留在原本的位置', async () => {
    const p = page()
    const list = p.el<HTMLTextAreaElement>('list')
    list.focus()
    p.touch('list', 'A01')
    list.setSelectionRange(1, 1)
    await p.take()
    expect([list.selectionStart, list.selectionEnd]).toEqual([1, 1])
  })
  it('一組單選改過主意：只算最後選的那一個', async () => {
    document.body.innerHTML = '<div id="app"><input type="radio" name="k" value="a"><input type="radio" name="k" value="b"></div>'
    const [a, b] = Array.from(document.querySelectorAll('input'))
    const heard: string[] = []
    document.querySelector('#app')!.addEventListener('change', (e) => { heard.push((e.target as HTMLInputElement).value) })
    b!.checked = true
    a!.checked = true
    window.__earlyFields = new Set([b!, a!])
    await holdEarlyInput(document.querySelector('#app'))()
    expect([heard, a!.checked]).toEqual([['a'], true])
  })
  it('照使用者動的先後放回去，不照畫面上的順序', async () => {
    const p = page()
    const heard: string[] = []
    document.querySelector('#app')!.addEventListener('change', (e) => { heard.push((e.target as HTMLElement).id) })
    p.touch('width', '600')
    p.touch('size', '600')
    p.touch('list', 'A01')
    await p.take()
    expect(heard).toEqual(['width', 'size', 'list'])
  })
  it('前一欄讓後一欄收起來：不對收起來的那一欄送事件', async () => {
    document.body.innerHTML = '<div id="app"><input id="a"><input id="b"></div>'
    const [a, b] = Array.from(document.querySelectorAll('input'))
    const heard = vi.fn()
    a!.addEventListener('input', () => b!.remove())
    b!.addEventListener('input', heard)
    window.__earlyFields = new Set([a!, b!])
    await holdEarlyInput(document.querySelector('#app'))()
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('瀏覽器自己填回來的不留', () => {
  it('只動過一欄：其他欄位裡的舊內容照舊清掉', async () => {
    const p = page()
    p.el<HTMLTextAreaElement>('list').value = '舊的密碼'
    p.touch('width', '600')
    await p.take()
    expect([p.text.value, p.el<HTMLTextAreaElement>('list').value, p.style.value.width]).toEqual(['', '', '600'])
  })
  it.each([['重新整理', 'reload'], ['按上一頁、重開關掉的分頁', 'back_forward'], ['查不到怎麼打開的', null]])('%s', async (_, type) => {
    opened(type)
    const p = page()
    p.touch('list', '舊的密碼')
    await p.take()
    expect([p.text.value, p.el<HTMLTextAreaElement>('list').value]).toEqual(['', ''])
  })

  const script = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), m => m[1]!).find(s => s.includes('__earlyFields'))!
  it.each([['還沒碰過頁面：不記', false, 0], ['點過或按過鍵盤：記', true, 1], ['查不到有沒有碰過的舊瀏覽器：記', undefined, 1]] as const)('index.html 那一小段，%s', (_, active, count) => {
    Object.defineProperty(navigator, 'userActivation', { value: active === undefined ? undefined : { hasBeenActive: active }, configurable: true })
    let listener: (e: Event) => void = () => {}
    vi.spyOn(document, 'addEventListener').mockImplementation((_type, fn) => { listener = fn as typeof listener })
    new Function(script)()
    document.body.innerHTML = '<input>'
    listener({ target: document.querySelector('input') } as unknown as Event)
    expect(window.__earlyFields?.size).toBe(count)
    // 接手後就不再記
    holdEarlyInput(document.body)
    listener({ target: document.querySelector('input') } as unknown as Event)
    expect(window.__earlyFields).toBeNull()
    Reflect.deleteProperty(navigator, 'userActivation')
  })
})
