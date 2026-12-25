import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick, ref, vModelCheckbox, vModelSelect, vModelText, withDirectives } from 'vue'
import { holdEarlyInput } from './early-input'

/** 跟正式頁面一樣：先有 HTML，使用者動過欄位，程式才接手 */
function page() {
  const text = ref(''), size = ref('300'), skip = ref(false), color = ref('#C2410C'), files = ref(0)
  const onColor = vi.fn((e: Event) => { color.value = (e.target as HTMLInputElement).value })
  const App = defineComponent(() => () => h('div', [
    withDirectives(h('textarea', { id: 'list', 'onUpdate:modelValue': (v: string) => { text.value = v } }), [[vModelText, text.value]]),
    withDirectives(h('select', { id: 'size', 'onUpdate:modelValue': (v: string) => { size.value = v } }, [h('option', { value: '300' }, '300'), h('option', { value: '600' }, '600')]), [[vModelSelect, size.value]]),
    withDirectives(h('input', { id: 'skip', type: 'checkbox', 'onUpdate:modelValue': (v: boolean) => { skip.value = v } }), [[vModelCheckbox, skip.value]]),
    h('input', { id: 'color', type: 'color', value: color.value, onInput: onColor }),
    h('input', { id: 'file', type: 'file', onChange: (e: Event) => { files.value = (e.target as HTMLInputElement).files?.length ?? 0 } }),
  ]))
  document.body.innerHTML = '<div id="app"><div><textarea id="list"></textarea><select id="size"><option value="300" selected>300</option><option value="600">600</option></select>'
    + '<input id="skip" type="checkbox"><input id="color" type="color" value="#C2410C"><input id="file" type="file"></div></div>'
  const root = document.querySelector('#app')!
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
  const take = async (hold = true) => {
    const giveBack = hold ? holdEarlyInput(root) : () => {}
    createSSRApp(App).mount(root, true)
    giveBack()
    await nextTick()
  }
  return { text, size, skip, color, files, onColor, el, take }
}
/** 這一頁怎麼打開的、使用者動過沒有 */
function opened(type: string | null, active?: boolean) {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue(type ? [{ type } as unknown as PerformanceEntry] : [])
  Object.defineProperty(navigator, 'userActivation', { value: active === undefined ? undefined : { hasBeenActive: active }, configurable: true })
}
beforeEach(() => { opened('navigate', true) })
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'userActivation')
})

describe('程式接手之前就動過的欄位', () => {
  it('打的字留著，程式也拿得到；不處理的話會被清空', async () => {
    const before = page()
    before.el<HTMLTextAreaElement>('list').value = '編號\nA01'
    await before.take(false)
    expect(before.el<HTMLTextAreaElement>('list').value).toBe('')

    const p = page()
    p.el<HTMLTextAreaElement>('list').value = '編號\nA01'
    await p.take()
    expect(p.text.value).toBe('編號\nA01')
    expect(p.el<HTMLTextAreaElement>('list').value).toBe('編號\nA01')
  })
  it('下拉選單、勾選、顏色', async () => {
    const p = page()
    p.el<HTMLSelectElement>('size').value = '600'
    p.el<HTMLInputElement>('skip').checked = true
    p.el<HTMLInputElement>('color').value = '#0f766e'
    await p.take()
    expect([p.size.value, p.skip.value, p.color.value]).toEqual(['600', true, '#0f766e'])
  })
  it('選的檔案：補送一次事件', async () => {
    const p = page()
    Object.defineProperty(p.el('file'), 'files', { value: [new File(['x'], 'a.png')], configurable: true })
    await p.take()
    expect(p.files.value).toBe(1)
  })
  it('打字打到一半：游標留在原本的位置', async () => {
    const p = page()
    const list = p.el<HTMLTextAreaElement>('list')
    list.focus()
    list.value = 'A01'
    list.setSelectionRange(1, 1)
    await p.take()
    expect([list.selectionStart, list.selectionEnd]).toEqual([1, 1])
  })
  it('沒動過的欄位不送事件（顏色屬性的大小寫不同，不算動過）', async () => {
    const p = page()
    const heard = vi.fn()
    document.body.addEventListener('input', heard)
    document.body.addEventListener('change', heard)
    await p.take()
    document.body.removeEventListener('input', heard)
    document.body.removeEventListener('change', heard)
    expect(heard).not.toHaveBeenCalled()
    expect(p.onColor).not.toHaveBeenCalled()
  })
  it.each([
    ['重新整理', 'reload', true],
    ['按上一頁、重開關掉的分頁', 'back_forward', true],
    ['使用者還沒動過頁面', 'navigate', false],
    ['查不到怎麼打開的', null, true],
  ] as const)('瀏覽器自己填回來的不留：%s', async (_, type, active) => {
    opened(type, active)
    const p = page()
    p.el<HTMLTextAreaElement>('list').value = '舊的內容'
    await p.take()
    expect([p.text.value, p.el<HTMLTextAreaElement>('list').value]).toEqual(['', ''])
  })
  it('舊的瀏覽器查不到使用者動過沒有：新打開的頁面照樣留', async () => {
    opened('navigate')
    const p = page()
    p.el<HTMLTextAreaElement>('list').value = 'A01'
    await p.take()
    expect(p.text.value).toBe('A01')
  })
  it('整個重畫的頁面：用 id 找新的欄位；找不到就算了', () => {
    document.body.innerHTML = '<div id="app"><input id="a" type="text"><input type="text"></div>'
    const root = document.querySelector('#app')!
    root.querySelectorAll('input').forEach((el) => { el.value = '王小明' })
    const giveBack = holdEarlyInput(root)
    root.innerHTML = '<input id="a" type="text"><input type="text">'
    giveBack()
    expect(Array.from(root.querySelectorAll('input'), el => el.value)).toEqual(['王小明', ''])
  })
})
