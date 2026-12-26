import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import BatchTool from './BatchTool.vue'
import { readZip } from '../../../test/helpers/zip'

const saved: { blob: Blob; name: string }[] = []
vi.mock('@/utils/save-blob', () => ({
  saveBlob: (blob: Blob, name: string) => { saved.push({ blob, name }) },
}))
// 測試可以讓產生停在半路（hold），看產生途中的畫面；平常直接走真的 exportZip
const gate = vi.hoisted(() => ({ hold: null as Promise<void> | null }))
vi.mock('@/utils/batch-export', async (orig) => {
  const mod = await orig<typeof import('@/utils/batch-export')>()
  return {
    ...mod,
    exportZip: async (...args: Parameters<typeof mod.exportZip>) => {
      if (gate.hold) await gate.hold
      return mod.exportZip(...args)
    },
  }
})

const opts = { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } }
const $ = (w: VueWrapper, t: string) => w.find(`[data-test="${t}"]`)

/** 在框裡改字（不是整份換掉） */
async function edit(w: VueWrapper, text: string) {
  await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'insertText' })
  await paste(w, text)
}
async function paste(w: VueWrapper, text: string) {
  await $(w, 'batch-paste').setValue(text)
  await flushPromises()
}

beforeEach(() => { saved.length = 0; gate.hold = null })
afterEach(() => { Reflect.deleteProperty(window, 'gtag') })

describe('從 Excel 貼上', () => {
  it('認出欄名列、猜內容欄與檔名欄，預覽用編號當檔名', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '編號\t名稱\t網址\r\nA1\t櫻花\thttps://example.com/tree/a1\r\nA2\t楓樹\thttps://example.com/tree/a2\r\n')
    expect(($(w, 'batch-has-header').element as HTMLInputElement).checked).toBe(true)
    expect(($(w, 'batch-content-col').element as HTMLSelectElement).value).toBe('2')
    expect(($(w, 'batch-name-col').element as HTMLSelectElement).value).toBe('0')
    expect($(w, 'batch-summary').text()).toContain('共 2 列')
    expect($(w, 'batch-summary').text()).toContain('2 筆可以產生')
    expect(w.findAll('[data-test="batch-preview-name"]').map(n => n.text())).toEqual(['A1.png', 'A2.png'])
    expect($(w, 'batch-download').attributes('disabled')).toBeUndefined()
    expect($(w, 'batch-download').text()).toContain('2 張 PNG')
  })

  it('取消「第一列是欄名」之後，欄名那一列也做成碼', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '財產編號\nTP-0001\nTP-0002')
    await $(w, 'batch-has-header').setValue(false)
    await flushPromises()
    expect($(w, 'batch-summary').text()).toContain('3 筆可以產生')
  })

  it('貼上的內容一律以文字顯示，不會變成 HTML', async () => {
    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-sym-code39"]').setValue(true)
    await paste(w, '<img src=x onerror="alert(1)">')
    expect(w.find('img').exists()).toBe(false)
    expect($(w, 'batch-issues').text()).toContain('<img src=x onerror="alert(1)">')
  })
})

describe('選哪一欄做成碼', () => {
  const value = (w: VueWrapper, t: string) => ($(w, t).element as HTMLSelectElement).value
  const firsts = (w: VueWrapper) => w.findAll('[data-test="batch-first-item"]').map(li => [
    li.element.children[0]!.textContent!.trim(), li.find('[data-test="batch-first-content"]').text(),
  ])

  it('編號不在第一欄也選得到；前 3 筆列出檔名與掃出來的內容', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '名稱\t財產編號\n筆電\tTP-0001\n投影機\tTP-0002\n螢幕\tTP-0003\n印表機\tTP-0004')
    expect(value(w, 'batch-content-col')).toBe('1')
    expect(firsts(w)).toEqual([['TP-0001.png', 'TP-0001'], ['TP-0002.png', 'TP-0002'], ['TP-0003.png', 'TP-0003']])
    expect($(w, 'batch-count').text()).toBe('貼了 5 列，會做 4 張：第 1 列「名稱、財產編號」是欄名。')
    expect($(w, 'batch-words').exists()).toBe(false)
  })

  it('「活動內容」是說明，真的是網址的那一欄優先', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '活動名稱\t活動內容\t報名網址\n插花\t認識花材\thttps://example.com/e/1\n烘焙\t做餅乾\thttps://example.com/e/2')
    expect(firsts(w)).toEqual([['插花.png', 'https://example.com/e/1'], ['烘焙.png', 'https://example.com/e/2']])
  })

  it('同一頁貼第二份、欄數一樣、欄的順序相反：重新判斷，不沿用上一份的欄', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '官網\thttps://example.com/a\n粉專\thttps://example.com/b')
    expect(value(w, 'batch-content-col')).toBe('1')
    await paste(w, 'https://example.com/c\t門市一\nhttps://example.com/d\t門市二')
    expect(firsts(w)).toEqual([['門市一.png', 'https://example.com/c'], ['門市二.png', 'https://example.com/d']])
  })

  it('使用者選過的欄：改幾個字、貼同一種的另一份都照他選的，換了一份就寫出來', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '名稱\t財產編號\n筆電\tTP-0001\n投影機\tTP-0002')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    expect($(w, 'batch-words').text()).toContain('看起來是名稱（例如「筆電」）')
    await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'insertText' })
    await paste(w, '名稱\t財產編號\n筆電\tTP-0001\n投影機\tTP-0009')
    expect(value(w, 'batch-content-col')).toBe('0')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「名稱」）做成碼：筆電、投影機')
    // 先清空再貼同一種表，也照舊
    await paste(w, '')
    await paste(w, '名稱\t財產編號\n冷氣\tAC-1001\n電風扇\tAC-1002\n除濕機\tAC-1003')
    expect(value(w, 'batch-content-col')).toBe('0')
    const again = '照你上次選的第 1 欄（A 欄「名稱」）做成碼：冷氣、電風扇、除濕機'
    expect($(w, 'batch-used-column').text()).toBe(again)
    expect($(w, 'batch-download-column').text()).toBe(again)
    // 兩份都有欄名、選過的欄名不在這一份：另一種表，重新判斷
    await paste(w, '品名\t貨號\n綠茶\tG-01\n紅茶\tG-02')
    expect($(w, 'batch-used-column').text()).toBe('用第 2 欄（B 欄「貨號」）做成碼：G-01、G-02')
    await paste(w, '學號\t姓名\t座位\n1130101\t王小明\tA-01\n1130102\t李小華\tA-02')
    for (const column of ['1', '2']) {
      await $(w, 'batch-content-col').setValue(column)
      await flushPromises()
      await paste(w, '財產編號\t名稱\t儲位\nTP-0012\t筆電\tB-01\nTP-0013\t投影機\tB-02')
      expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「財產編號」）做成碼：TP-0012、TP-0013')
      await paste(w, '學號\t姓名\t座位\n1130101\t王小明\tA-01\n1130102\t李小華\tA-02')
    }
    await paste(w, '品名\t貨號\n綠茶\tG-01\n紅茶\tG-02')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    // 自己再改就不寫「上次」；欄數不一樣就重新判斷
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    expect($(w, 'batch-used-column').text()).toBe('用第 2 欄（B 欄「貨號」）做成碼：G-01、G-02')
    await paste(w, '貨號\t品名\t價格\nT-01\t奶茶\t50\nT-02\t果汁\t60')
    expect($(w, 'batch-used-column').text()).toContain('照你上次選的第 1 欄（A 欄「貨號」）')
    await paste(w, '票號\t姓名\nC20260001\t王小明\nC20260002\t李小華')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「票號」）做成碼：C20260001、C20260002')
  })

  it('沒有欄名的學號旁邊有座位：請使用者選；選了之後貼下一班，照他選的', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '1130101\t王小明\tA1\n1130102\t李小華\tA2\n1130103\t陳大文\tA3')
    expect($(w, 'batch-ask-column').text()).toContain('這幾欄都有可能是要做成碼的內容：A 欄（例：1130101）、C 欄（例：A1）')
    expect(($(w, 'batch-download').element as HTMLButtonElement).disabled).toBe(true)
    expect($(w, 'batch-used-column').exists()).toBe(false)
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await paste(w, '1130201\t張家豪\tB1\n1130202\t林美玲\tB2\n1130203\t吳雅婷\tB3\n1130204\t周志明\tB4')
    expect($(w, 'batch-ask-column').exists()).toBe(false)
    expect($(w, 'batch-download-column').text()).toBe('照你上次選的第 1 欄（A 欄）做成碼：1130201、1130202、1130203…')
    // 名單自己選了姓名；下一份多了網址欄：不是同一種清單，重新判斷
    await paste(w, '學號\t姓名\n1130101\t王小明\n1130102\t李小華')
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await paste(w, '報名網址\t名稱\nhttps://example.com/a\t插花\nhttps://example.com/b\t烘焙')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「報名網址」）做成碼：https://example.com/a、https://example.com/b')
    // 欄名一樣、其中一欄從編號變成網址：也重新判斷
    await paste(w, '編號\t姓名\n1130101\t王小明\n1130102\t李小華')
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await paste(w, '編號\t姓名\nhttps://example.com/a\t陳大文\nhttps://example.com/b\t林美玲')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「編號」）做成碼：https://example.com/a、https://example.com/b')
    // 只有一欄變成網址、其他字都一樣，清空再貼也一樣：重新判斷
    for (const clear of [false, true]) {
      await paste(w, '編號\t姓名\nA1\t王小明\nA2\t李小華')
      await $(w, 'batch-content-col').setValue('1')
      await flushPromises()
      if (clear) await paste(w, '')
      await paste(w, '編號\t姓名\nhttps://a.tw/1\t王小明\nhttps://a.tw/2\t李小華')
      expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「編號」）做成碼：https://a.tw/1、https://a.tw/2')
    }
    // 在框裡改網址，改到一半暫時不像網址，再復原：選過的欄都不動
    await paste(w, '編號\t網址\nA01\thttps://a.tw/1')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    const edits = [['https:/a.tw/1', 'deleteContentBackward'], ['', 'deleteContentBackward'], ['請洽服務台取得報名網址', 'insertText'], ['https://a.tw/1', 'historyUndo']]
    for (const [url, inputType] of edits) {
      ;($(w, 'batch-paste').element as HTMLTextAreaElement).setSelectionRange(12, 12)
      await $(w, 'batch-paste').trigger('beforeinput', { inputType })
      await paste(w, `編號\t網址\nA01\t${url}`)
      expect($(w, 'batch-used-column').text(), url).toBe('用第 1 欄（A 欄「編號」）做成碼：A01')
    }
    await paste(w, '編號\t姓名\nhttps://a.tw/1\t王小明\nhttps://a.tw/2\t李小華')
    // 復原整份貼上：回到前一份，選的欄也回到那時候
    const input = async (inputType: string, text: string) => {
      ;($(w, 'batch-paste').element as HTMLTextAreaElement).select()
      await $(w, 'batch-paste').trigger('beforeinput', { inputType })
      await paste(w, text)
    }
    await paste(w, '備註\n待確認')
    await input('insertFromPaste', 'A01\thttps://a.tw/1')
    await input('insertFromPaste', 'B01\tC01')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await input('historyUndo', 'A01\thttps://a.tw/1')
    expect($(w, 'batch-used-column').text()).toBe('用第 2 欄（B 欄）做成碼：https://a.tw/1')
    await input('historyRedo', 'B01\tC01')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄）做成碼：B01')
    // 同一份文字出現兩次、選的欄不一樣，連按兩次復原：不還原，重新判斷（兩欄都像編號就請人選）
    await input('insertFromPaste', 'A01\tB01')
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await input('insertFromPaste', 'A02\tB02')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await input('insertFromPaste', 'A01\tB01')
    await input('historyUndo', 'A02\tB02')
    expect(value(w, 'batch-content-col')).toBe('0')
    await input('historyUndo', 'A01\tB01')
    expect($(w, 'batch-ask-column').exists()).toBe(true)
    // 沒有欄名、多了一欄：不是同一種，重新判斷
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await input('insertFromPaste', 'A01\tB01\tC01\n')
    expect($(w, 'batch-ask-column').exists()).toBe(true)
    // 選的那一欄沒寫欄名，換成另一種表：重新判斷
    await input('insertFromPaste', '學號\t\t姓名\n1130101\tA01\t王小明\n1130102\tA02\t李小華')
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await input('insertFromPaste', '財產編號\t儲位\t名稱\nTP-0012\tB01\t筆電\nTP-0013\tB02\t投影機')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「財產編號」）做成碼：TP-0012、TP-0013')
    // 沿用的那一欄後來被刪掉：改用自動判斷的欄，不寫「照你上次選的」
    await input('insertFromPaste', 'A01\tB01')
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await input('insertFromPaste', 'A02\tB02')
    expect($(w, 'batch-used-column').text()).toBe('照你上次選的第 2 欄（B 欄）做成碼：B02')
    await input('deleteContentBackward', 'A02')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄）做成碼：A02')
    // 刪掉中間選過的那一欄，右邊的往左移：不能接著用，重新判斷
    await input('insertFromPaste', 'A01\tB01\tC01')
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await input('insertFromPaste', 'A02\tB02\tC02')
    expect($(w, 'batch-used-column').text()).toBe('照你上次選的第 2 欄（B 欄）做成碼：B02')
    await input('deleteContentBackward', 'A02\tC02')
    expect($(w, 'batch-ask-column').exists()).toBe(true)
    // 有欄名的刪掉別欄：照欄名跟過去
    await input('insertFromPaste', '名稱\t財產編號\t序號\n筆電\tTP-0001\tSN-1\n投影機\tTP-0002\tSN-2')
    await $(w, 'batch-content-col').setValue('2')
    await flushPromises()
    await input('deleteContentBackward', '財產編號\t序號\nTP-0001\tSN-1\nTP-0002\tSN-2')
    expect($(w, 'batch-used-column').text()).toBe('用第 2 欄（B 欄「序號」）做成碼：SN-1、SN-2')
    // 整份換成只差幾個字的：照上次選的，要寫出來
    await input('insertFromPaste', '編號\t網址\nA01\thttps://a.tw/1')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await input('insertFromPaste', '編號\t網址\nB02\thttps://a.tw/2')
    expect($(w, 'batch-used-column').text()).toBe('照你上次選的第 1 欄（A 欄「編號」）做成碼：B02')
    // 只有一列的名單整份換掉（Excel 複製的尾端有換行）：重新判斷，不當成在框裡改字
    const single = [
      ['許雅晴\tA001\t門票\n', '周美玲\thttps://example.com/a\t飲料\n', '用第 2 欄（B 欄）做成碼：https://example.com/a'],
      ['姓名\t編號\t項目\n許雅晴\tA001\t門票\n', '姓名\t編號\t項目\n周美玲\thttps://example.com/a\t飲料\n', '用第 2 欄（B 欄「編號」）做成碼：https://example.com/a'],
    ] as const
    for (const [before, after, used] of single) for (const event of [false, true]) {
      await paste(w, '備註\n待確認')
      await paste(w, before)
      await $(w, 'batch-content-col').setValue('2')
      await flushPromises()
      if (event) {
        ;($(w, 'batch-paste').element as HTMLTextAreaElement).select()
        await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'insertFromPaste' })
      }
      await paste(w, after)
      expect($(w, 'batch-used-column').text()).toBe(used)
    }
    await paste(w, '編號\t姓名\nhttps://a.tw/1\t王小明\nhttps://a.tw/2\t李小華')
    // 上一份有網址、這一份是名單：重新判斷
    await $(w, 'batch-content-col').setValue('1')
    await flushPromises()
    await paste(w, '學號\t姓名\n1130101\t王小明\n1130102\t李小華')
    expect($(w, 'batch-used-column').text()).toBe('用第 1 欄（A 欄「學號」）做成碼：1130101、1130102')
    // 清空再貼幾乎一樣的一份：照上次選的，也要寫出來
    await paste(w, '101\tA1\n102\tA2\n103\tA3')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await paste(w, '')
    await paste(w, '101\tA1\n102\tA2\n103\tA4')
    expect($(w, 'batch-used-column').text()).toBe('照你上次選的第 1 欄（A 欄）做成碼：101、102、103')
    // 同一個位置變成名稱：也重新判斷
    await paste(w, '活動一\t上午\thttps://example.com/1\n活動二\t下午\thttps://example.com/2')
    expect($(w, 'batch-used-column').text()).toBe('用第 3 欄（C 欄）做成碼：https://example.com/1、https://example.com/2')
  })

  it('自己勾過「第一列是欄名」，再貼一份沒有欄名的清單：勾重新判斷，第一筆不會少', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '窗口\tKX-01\n門口\tKX-02\n後門\tKX-03')
    await $(w, 'batch-has-header').setValue(true)
    await flushPromises()
    expect($(w, 'batch-summary').text()).toContain('2 筆可以產生')
    await paste(w, '王小明\tS1120001\n李小華\tS1120002\n陳大文\tS1120003')
    expect(($(w, 'batch-has-header').element as HTMLInputElement).checked).toBe(false)
    expect($(w, 'batch-summary').text()).toContain('3 筆可以產生')
  })

  it('整份換掉但後面幾筆一樣：自己勾過的「第一列是欄名」不會吃掉第一個網址', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, 'X\nhttps://a.tw/1\nhttps://a.tw/2')
    await $(w, 'batch-has-header').setValue(false)
    await $(w, 'batch-has-header').setValue(true)
    await paste(w, 'https://a.tw/0\nhttps://a.tw/1\nhttps://a.tw/2')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')
  })

  it('大標題一樣、欄名不一樣就重新判斷；欄名一樣、大標題不一樣照他選的', async () => {
    const w = mount(BatchTool, opts)
    const content = () => ($(w, 'batch-content-col').element as HTMLSelectElement).value
    await paste(w, '清冊\t\n名稱\t編號\n筆電\tA01\n螢幕\tA02')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await paste(w, '盤點表\t\n名稱\t編號\n會議桌\tB07\n辦公椅\tB08')
    expect(content()).toBe('0')
    await paste(w, '盤點表\t\n編號\t網址\nC01\thttps://b.tw/3\nC02\thttps://b.tw/4')
    expect(content()).toBe('1')
  })

  it('第一列只差兩個字，但換成資料：重新判斷；選過的欄名還在就照他選的', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '通路\tA01\n網路\tA02\n電話\tA03')
    await $(w, 'batch-has-header').setValue(true)
    await flushPromises()
    await paste(w, '門市\tA01\n網路\tA02\n電話\tA03')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')

    await paste(w, '盤點表\t\n編號\t名稱\nA01\thttps://a.tw/1\nA02\thttps://a.tw/2')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await paste(w, '盤點表\t\n編號\t網址\nA01\thttps://a.tw/1\nA02\thttps://a.tw/2')
    expect($(w, 'batch-used-column').text()).toBe('照你上次選的第 1 欄（A 欄「編號」）做成碼：A01、A02')
  })

  it('清到只剩換行再貼欄名一樣的：照他選的', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '編號\t網址\nA01\thttps://a.tw/1\nA02\thttps://a.tw/2')
    await $(w, 'batch-content-col').setValue('0')
    await flushPromises()
    await paste(w, '\n')
    await paste(w, '編號\t網址\nB01\thttps://b.tw/3\nB02\thttps://b.tw/4')
    expect(($(w, 'batch-content-col').element as HTMLSelectElement).value).toBe('0')
  })

  it('有問題的列還沒處理：寫「目前可以做」，改成略過才寫「會做」', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '編號\t網址\nA01\thttps://a.tw/1\nA02\t ')
    expect($(w, 'batch-count').text()).toContain('貼了 3 列，目前可以做 1 張')
    await $(w, 'batch-on-error-skip').setValue(true)
    await flushPromises()
    expect($(w, 'batch-count').text()).toContain('貼了 3 列，會做 1 張')
  })

  it('分不出來就請使用者選：列出有可能的欄、不能下載；選了就能做', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '店名\t官網\t粉專\n中山店\thttps://a.example/1\thttps://b.example/1\n信義店\thttps://a.example/2\thttps://b.example/2')
    expect(value(w, 'batch-content-col')).toBe('-1')
    expect($(w, 'batch-ask-column').text()).toContain('B 欄：官網、C 欄：粉專')
    expect($(w, 'batch-blocker').text()).toContain('請在「內容欄」選一欄')
    expect($(w, 'batch-download').attributes('disabled')).toBeDefined()
    expect(w.findAll('[data-test="batch-preview-name"]')).toHaveLength(0)
    await $(w, 'batch-content-col').setValue('2')
    await flushPromises()
    expect($(w, 'batch-ask-column').exists()).toBe(false)
    expect(firsts(w)).toEqual([['中山店.png', 'https://b.example/1'], ['信義店.png', 'https://b.example/2']])
    expect($(w, 'batch-download').attributes('disabled')).toBeUndefined()
  })

  it('第一列有網址就是資料，一張都不少；欄名不確定時寫出來，按一下就補上', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, `吧台\thttps://example.com/t/bar\n${Array.from({ length: 12 }, (_, i) => `${i + 1}\thttps://example.com/t/${i + 1}`).join('\n')}`)
    expect($(w, 'batch-count').text()).toBe('貼了 13 列，會做 13 張。')
    await paste(w, '外帶\nA1\nA2\nA3')
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 3 張：第 1 列「外帶」是欄名。')
    expect($(w, 'batch-header-unsure').text()).toContain('第 1 列「外帶」當成欄名，沒有做成碼。')
    await $(w, 'batch-keep-first-row').trigger('click')
    await flushPromises()
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 4 張。')
    expect($(w, 'batch-header-unsure').exists()).toBe(false)
  })

  it('第一列可能是欄名、也可能是第一筆：照樣做，問一句；按「是欄名」就拿掉，按「不是」就不再問', async () => {
    const w = mount(BatchTool, opts)
    const LIST = '講師 Speaker\n王小明 Amy\n陳大文 David'
    await paste(w, LIST)
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「講師 Speaker」是欄名嗎？')
    expect($(w, 'batch-header-unsure').exists()).toBe(false)
    await $(w, 'batch-skip-first-row').trigger('click')
    await flushPromises()
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 2 張：第 1 列「講師 Speaker」是欄名。')
    expect($(w, 'batch-header-ask').exists()).toBe(false)

    const again = mount(BatchTool, opts)
    await paste(again, LIST)
    await $(again, 'batch-first-row-is-data').trigger('click')
    await flushPromises()
    expect($(again, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')
    expect($(again, 'batch-header-ask').exists()).toBe(false)
  })

  it('說過第一列是欄名，後來把那一列刪掉：頂上來的那一筆照樣做', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '學號 Student ID\nA區/3F/14\nA區/3F/15')
    await $(w, 'batch-skip-first-row').trigger('click')
    await flushPromises()
    await edit(w, '學號 Student IDs\nA區/3F/14\nA區/3F/15')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 2 張：第 1 列「學號 Student IDs」是欄名。')
    await edit(w, 'A區/3F/14\nA區/3F/15')
    expect($(w, 'batch-count').text()).toBe('貼了 2 列，會做 2 張。')
  })

  it('刪掉欄名後，頂上來的那一筆自己也像欄名、或跟欄名同字：不會默默少做', async () => {
    const start = async (text: string) => {
      const w = mount(BatchTool, opts)
      await paste(w, text)
      await $(w, 'batch-skip-first-row').trigger('click')
      await flushPromises()
      return w
    }
    const store = await start('學號 Student ID\n門市\nA區/3F/14\nA區/3F/15')
    expect($(store, 'batch-header-unsure').exists()).toBe(false)
    await edit(store, '門市\nA區/3F/14\nA區/3F/15')
    expect($(store, 'batch-header-unsure').text()).toContain('第 1 列「門市」當成欄名，沒有做成碼。')
    await $(store, 'batch-keep-first-row').trigger('click')
    await flushPromises()
    expect($(store, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')

    // 刪欄名時連第一筆的字一起改到
    const joined = await start('學號 Student ID\nA區/3F/14\nA區/3F/15')
    await edit(joined, 'B區/3F/14\nA區/3F/15')
    expect($(joined, 'batch-count').text()).toBe('貼了 2 列，會做 2 張。')

    // 列數沒變、第一列整個換成別的字：可能是一筆資料，照樣做，問一句
    const typed = await start('學號 Student ID\nA區/3F/14\nA區/3F/15')
    await edit(typed, 'B區/3F/13\nA區/3F/14\nA區/3F/15')
    expect($(typed, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')
    expect($(typed, 'batch-header-ask').text()).toContain('第 1 列「B區/3F/13」是欄名嗎？')
    await $(typed, 'batch-skip-first-row').trigger('click')
    await flushPromises()
    expect($(typed, 'batch-count').text()).toBe('貼了 3 列，會做 2 張：第 1 列「B區/3F/13」是欄名。')

    // 復原到刪掉欄名的那一步：中間貼過同一份文字，提醒也還在
    const undone = await start('學號 Student ID\n門市\nA01\nA02')
    await edit(undone, '門市\nA01\nA02')
    await paste(undone, '編號\nA01\nA02')
    await paste(undone, '門市\nA01\nA02')
    expect($(undone, 'batch-header-unsure').exists()).toBe(false)
    for (const text of ['編號\nA01\nA02', '門市\nA01\nA02']) {
      await $(undone, 'batch-paste').trigger('beforeinput', { inputType: 'historyUndo' })
      await paste(undone, text)
    }
    expect($(undone, 'batch-header-unsure').text()).toContain('第 1 列「門市」當成欄名，沒有做成碼。')

    // 欄名改過字，再整份換成同一個欄名的清單：沿用他說的，提醒也留著
    const again = await start('學號 Student ID\nA01x\n王小明')
    await edit(again, '學號 Student\nA01x\n王小明')
    await paste(again, '學號 Student\nA03\nA04')
    expect($(again, 'batch-header-unsure').text()).toContain('第 1 列「學號 Student」當成欄名，沒有做成碼。')
    // 還沒回答就整份換掉、第一列一樣：接著問
    await edit(again, 'B00\nA03\nA04')
    await paste(again, 'B00\nA05\nA06')
    expect($(again, 'batch-header-ask').text()).toContain('第 1 列「B00」是欄名嗎？')

    // 按過「這一列也要做」，改別的地方再復原：分不出是哪一次，當成欄名就要寫出來
    const back = mount(BatchTool, opts)
    await paste(back, 'A00\nA01\nA02')
    await $(back, 'batch-has-header').setValue(true)
    await edit(back, '學號\nA01\nA02')
    await $(back, 'batch-keep-first-row').trigger('click')
    await flushPromises()
    await edit(back, '學號\nA01\nA03')
    await paste(back, '編號\nA01')
    await paste(back, '學號\nA01\nA02')
    await paste(back, '編號\nA02')
    await $(back, 'batch-paste').trigger('beforeinput', { inputType: 'historyUndo' })
    await paste(back, '學號\nA01\nA02')
    expect($(back, 'batch-header-unsure').text()).toContain('第 1 列「學號」當成欄名，沒有做成碼。')

    // 刪掉一列，或只清空那一列的字、留一列空白
    for (const text of ['學號 Student ID\nA區/3F/14\nA區/3F/15', '\n學號 Student ID\nA區/3F/14\nA區/3F/15']) {
      const twin = await start('學號 Student ID\n學號 Student ID\nA區/3F/14\nA區/3F/15')
      await edit(twin, text)
      expect($(twin, 'batch-header-ask').text()).toContain('「學號 Student ID」是欄名嗎？')
      expect($(twin, 'batch-count').text()).toContain('會做 3 張')
    }
  })

  it('自己勾過是欄名的那一列，刪掉又打回來、或上面插一列再刪掉：照舊不做成碼，寫出來', async () => {
    const LIST = '商品\n手作皮件\n乾燥花束\n木質餐具\n羊毛圍巾'
    const rest = LIST.slice(3)
    for (const steps of [[rest, `商${rest}`, `商品${rest}`, LIST], [`新的一列\n${LIST}`, LIST]]) {
      const w = mount(BatchTool, opts)
      await paste(w, LIST)
      await $(w, 'batch-has-header').setValue(true)
      await flushPromises()
      expect($(w, 'batch-header-unsure').exists()).toBe(false)
      for (const text of steps) {
        await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'insertText' })
        await paste(w, text)
      }
      expect($(w, 'batch-count').text()).toBe('貼了 5 列，會做 4 張：第 1 列「商品」是欄名。')
      expect($(w, 'batch-header-unsure').text()).toContain('第 1 列「商品」當成欄名，沒有做成碼。')
      expect(($(w, 'batch-has-header').element as HTMLInputElement).checked).toBe(true)
    }
  })

  it('刪掉欄名那一列，再貼回同一份：還是欄名；貼不同的一份：忘掉，不多問', async () => {
    const LIST = '商品\n手作皮件\n乾燥花束\n木質餐具'
    const w = mount(BatchTool, opts)
    await paste(w, LIST)
    await $(w, 'batch-has-header').setValue(true)
    await edit(w, '手作皮件\n乾燥花束\n木質餐具')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')
    await paste(w, LIST)
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 3 張：第 1 列「商品」是欄名。')
    await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'deleteByCut' })
    await paste(w, '')
    await paste(w, LIST)
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 3 張：第 1 列「商品」是欄名。')
    await edit(w, '手作皮件\n乾燥花束\n木質餐具')
    await paste(w, '藍色杯子\n紅色杯子\n白色杯子')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')
    expect($(w, 'batch-header-ask').exists()).toBe(false)
    // 忘掉之後，那個字回到第一列也不再當成欄名
    await edit(w, '商品\n藍色杯子\n紅色杯子\n白色杯子')
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 4 張。')
    // 復原到換之前、欄名已經刪掉的那一份，再打回來：又認得
    await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'historyUndo' })
    await paste(w, '手作皮件\n乾燥花束\n木質餐具')
    await edit(w, LIST)
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 3 張：第 1 列「商品」是欄名。')
  })

  it('上面多了一列時整份剪下再貼回來：不算換了一份，刪掉多的那一列還是欄名', async () => {
    const w = mount(BatchTool, opts)
    const LIST = '商品\n手作皮件\n乾燥花束\n木質餐具'
    await paste(w, LIST)
    await $(w, 'batch-has-header').setValue(true)
    await edit(w, `甲的筆記\n${LIST}`)
    await paste(w, '')
    await paste(w, `甲的筆記\n${LIST}`)
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「甲的筆記」是欄名嗎？')
    await edit(w, LIST)
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 3 張：第 1 列「商品」是欄名。')

    // 欄名搬到第二列（沒有要問的列）時也一樣
    const moved = '手作皮件\n商品\n乾燥花束\n木質餐具'
    await edit(w, '手作皮件\n乾燥花束\n木質餐具')
    await edit(w, moved)
    expect($(w, 'batch-header-ask').exists()).toBe(false)
    await paste(w, '')
    await paste(w, moved)
    await edit(w, '商品\n乾燥花束\n木質餐具')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 2 張：第 1 列「商品」是欄名。')
  })

  it('上面打了一列標題，對著標題再勾一次，後來刪掉標題：原本勾過的那一列用問的', async () => {
    const w = mount(BatchTool, opts)
    const LIST = '商品\n手作皮件\n乾燥花束'
    await paste(w, LIST)
    await $(w, 'batch-has-header').setValue(true)
    await edit(w, `十二月\n${LIST}`)
    await $(w, 'batch-has-header').setValue(true)
    await flushPromises()
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 3 張：第 1 列「十二月」是欄名。')
    await edit(w, LIST)
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「商品」是欄名嗎？')

    // 中間整份剪下再貼回來也一樣
    await edit(w, `十二月\n${LIST}`)
    await $(w, 'batch-has-header').setValue(true)
    await paste(w, '')
    await paste(w, `十二月\n${LIST}`)
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 3 張：第 1 列「十二月」是欄名。')
    await edit(w, LIST)
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「商品」是欄名嗎？')
  })

  it('刪掉欄名的那一份出現過兩次，再復原回去、把欄名打回來：問一句，不默默多做', async () => {
    const w = mount(BatchTool, opts)
    const rest = '手作皮件\n乾燥花束'
    const other = '紅色杯子\n白色杯子\n藍色杯子'
    await paste(w, `商品\n${rest}`)
    await $(w, 'batch-has-header').setValue(true)
    await edit(w, rest)
    await paste(w, other)
    await paste(w, rest)
    for (const text of [other, rest]) {
      await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'historyUndo' })
      await paste(w, text)
    }
    expect($(w, 'batch-count').text()).toBe('貼了 2 列，會做 2 張。')
    expect($(w, 'batch-header-ask').exists()).toBe(false)
    await edit(w, `商品\n${rest}`)
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「商品」是欄名嗎？')
  })

  it('還沒回答就換成另一份、第一列一樣：更早勾過的欄名回來時用問的，不直接拿掉', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '商品\n手作皮件\n乾燥花束')
    await $(w, 'batch-has-header').setValue(true)
    await edit(w, '皮革鑰匙圈\n手作皮件\n乾燥花束')
    await paste(w, '皮革鑰匙圈\n紅色杯子\n白色杯子')
    await edit(w, '商品\n紅色杯子\n白色杯子')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 3 張。')
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「商品」是欄名嗎？')
  })

  it('上面多插的那一列說過不是欄名，刪掉後原本勾過的那一列回來：問一句', async () => {
    const w = mount(BatchTool, opts)
    const LIST = '商品\n手作皮件\n乾燥花束\n木質餐具'
    await paste(w, LIST)
    await $(w, 'batch-has-header').setValue(true)
    await edit(w, `甲的筆記\n${LIST}`)
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「甲的筆記」是欄名嗎？')
    await $(w, 'batch-first-row-is-data').trigger('click')
    await flushPromises()
    expect($(w, 'batch-header-ask').exists()).toBe(false)
    await edit(w, LIST)
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「商品」是欄名嗎？')
  })

  it('還沒勾之前改過字，勾了再復原到那一份：問一句，不默默多做一張', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '商品\n手作皮\n乾燥花束')
    await edit(w, '商品\n手作皮件\n乾燥花束')
    await $(w, 'batch-has-header').setValue(true)
    await flushPromises()
    await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'historyUndo' })
    await paste(w, '商品\n手作皮\n乾燥花束')
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「商品」是欄名嗎？')
    await $(w, 'batch-paste').trigger('beforeinput', { inputType: 'historyRedo' })
    await paste(w, '商品\n手作皮件\n乾燥花束')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 2 張：第 1 列「商品」是欄名。')
  })

  it('說過第一列不是欄名，後來改成另一個可能是欄名的：再問一次', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '日期 Date\nA區/3F/14\nA區/3F/15')
    await $(w, 'batch-first-row-is-data').trigger('click')
    await flushPromises()
    await edit(w, '日期 Date\nA區/3F/14\nA區/3F/16')
    expect($(w, 'batch-header-ask').exists()).toBe(false)
    await edit(w, '學號 Student ID\nA區/3F/14\nA區/3F/16')
    expect($(w, 'batch-header-ask').text()).toContain('第 1 列「學號 Student ID」是欄名嗎？')
  })

  it('剛好 2,000 筆加一列欄名：超過上限時也問得到，按「是欄名」就能做', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, ['學號 Student ID', ...Array.from({ length: 2000 }, (_, i) => `A區/3F/${i}`)].join('\n'))
    expect($(w, 'batch-count').exists()).toBe(false)
    await $(w, 'batch-skip-first-row').trigger('click')
    await flushPromises()
    expect($(w, 'batch-count').text()).toContain('貼了 2,001 列，會做 2,000 張')
  })

  it('兩欄都是中英並列的欄名：當成欄名，寫出沒有做成碼', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '學號 Student ID\t姓名 Name\nA區/3F/14\t王小明\nA區/3F/15\t陳大文')
    expect($(w, 'batch-count').text()).toBe('貼了 3 列，會做 2 張：第 1 列「學號 Student ID、姓名 Name」是欄名。')
    expect($(w, 'batch-header-unsure').text()).toContain('第 1 列「學號 Student ID、姓名 Name」當成欄名，沒有做成碼。')
    expect($(w, 'batch-header-ask').exists()).toBe(false)
  })

  it('空白列、有問題的列都算進「為什麼少做」；混了幾筆不是網址的會列出是哪幾列', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '編號\t網址\nA1\thttps://example.com/1\n\nA2\t\nA3\t待補\nA4\thttps://example.com/4\nA5\thttps://example.com/5')
    expect($(w, 'batch-count').text()).toBe('貼了 7 列，目前可以做 4 張：第 1 列「編號、網址」是欄名、1 列是空白、1 列有問題。')
    expect($(w, 'batch-mixed').text()).toContain('有 1 列看起來不是網址，跟其他的不一樣：第 5 列。')
  })

  it('上面有大標題：標題和欄名都不做成碼，說明裡寫清楚', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '114 年度財產清冊\t\n財產編號\t品名\nF-001\t會議桌\nF-002\t辦公椅')
    expect(firsts(w)).toEqual([['F-001.png', 'F-001'], ['F-002.png', 'F-002']])
    expect($(w, 'batch-count').text()).toBe('貼了 4 列，會做 2 張：欄名上面 1 列是大標題、第 2 列「財產編號、品名」是欄名。')
  })

  it('印標籤紙時前 3 筆寫第幾列，不寫檔名', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, '名稱\t財產編號\n筆電\tTP-0001\n投影機\tTP-0002')
    await w.find('[data-test="batch-output-label"]').setValue(true)
    await flushPromises()
    expect(firsts(w)).toEqual([['第 2 列', 'TP-0001'], ['第 3 列', 'TP-0002']])
  })
})

describe('逐列檢查', () => {
  it('錯誤列標紅寫原因，預設全部修好才產生；改成略過就能下載', async () => {
    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-sym-ean13"]').setValue(true)
    await paste(w, '471008833123\n4710088331237\n\n47100883')
    const issues = $(w, 'batch-issues')
    expect(issues.text()).toContain('第 2 列')
    expect(issues.text()).toContain('應該是 6')
    expect(issues.text()).toContain('第 4 列')
    expect($(w, 'batch-appended').text()).toContain('1 筆只有 12 位')
    expect($(w, 'batch-download').attributes('disabled')).toBeDefined()
    expect($(w, 'batch-blocker').text()).toContain('有 2 列要先修正')
    await $(w, 'batch-on-error-skip').setValue(true)
    await flushPromises()
    expect($(w, 'batch-download').attributes('disabled')).toBeUndefined()
    expect($(w, 'batch-download').text()).toContain('1 張')
  })

  it('內容重複只提醒，照樣可以下載', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, 'A001\nA002\nA001')
    expect($(w, 'batch-duplicates').text()).toContain('第 1、3 列都是「A001」')
    expect($(w, 'batch-download').attributes('disabled')).toBeUndefined()
  })

  it('Code 39 讀不回原樣的列標成有問題；換成 Code 128 或 QR Code 就沒事', async () => {
    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-sym-code39"]').setValue(true)
    await paste(w, 'AB$E1\nTP+G01\nX%U\nA/B\nTP-0001\n1/2')
    expect($(w, 'batch-summary').text()).toContain('2 筆可以產生')
    expect($(w, 'batch-issues').text()).toContain('第 4 列「A/B」：「/B」做成 Code 39')
    expect($(w, 'batch-issues').text()).toContain('改用 Code 128')
    expect($(w, 'batch-download').attributes('disabled')).toBeDefined()
    for (const sym of ['code128', 'qr']) {
      await w.find(`[data-test="batch-sym-${sym}"]`).setValue(true)
      await flushPromises()
      expect($(w, 'batch-issues').exists(), sym).toBe(false)
      expect($(w, 'batch-summary').text(), sym).toContain('6 筆可以產生')
    }
  })

  it('店內碼提醒只在 EAN-13 是 2 開頭時出現', async () => {
    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-sym-ean13"]').setValue(true)
    await paste(w, '200000000001')
    expect($(w, 'batch-store-code').exists()).toBe(true)
    await paste(w, '471008833123')
    expect($(w, 'batch-store-code').exists()).toBe(false)
  })
})

describe('每行一筆與連號', () => {
  it('每行一筆：空白行略過；有 Tab 時建議改用從 Excel 貼上', async () => {
    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-mode-lines"]').setValue(true)
    await $(w, 'batch-lines').setValue('a\n\n b \nc\td')
    await flushPromises()
    expect($(w, 'batch-summary').text()).toContain('共 3 行')
    expect($(w, 'batch-lines-tab').exists()).toBe(true)
  })

  it('連號：即時顯示前三筆與最後一筆；超過上限擋下來', async () => {
    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-mode-sequence"]').setValue(true)
    await $(w, 'seq-prefix').setValue('TP-')
    await $(w, 'seq-count').setValue('500')
    await flushPromises()
    expect($(w, 'seq-preview').text()).toContain('TP-0001、TP-0002、TP-0003 … TP-0500')
    expect($(w, 'seq-preview').text()).toContain('共 500 筆')
    await $(w, 'seq-count').setValue('2001')
    await flushPromises()
    expect($(w, 'seq-preview').text()).toContain('一次最多 2,000 筆')
    expect($(w, 'batch-download').attributes('disabled')).toBeDefined()
  })

  it('EAN-13 的連號提示：要產生 12 位數', async () => {
    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-mode-sequence"]').setValue(true)
    await w.find('[data-test="batch-sym-ean13"]').setValue(true)
    await flushPromises()
    expect($(w, 'seq-gtin-hint').text()).toContain('12 位數字')
  })
})

describe('內容範本', () => {
  it('沒有 {編號} 時說明原因並擋下載；有的話顯示第一張的內容', async () => {
    const w = mount(BatchTool, opts)
    await paste(w, 'TP 0001\nTP 0002')
    await $(w, 'batch-template').setValue('https://example.com/asset/')
    await flushPromises()
    expect($(w, 'batch-template-error').text()).toContain('{編號}')
    expect($(w, 'batch-download').attributes('disabled')).toBeDefined()
    await $(w, 'batch-insert-token').trigger('click')
    await flushPromises()
    expect($(w, 'batch-template-example').text()).toContain('https://example.com/asset/TP%200001')
    expect($(w, 'batch-download').attributes('disabled')).toBeUndefined()
  })
})

describe('下載 ZIP 與隱私', () => {
  it('鍵盤操作：產生途中焦點在「取消」，結束後回到下載鈕，不會掉到頁面最上面', async () => {
    let release!: () => void
    gate.hold = new Promise<void>((r) => { release = r })
    const w = mount(BatchTool, { ...opts, attachTo: document.body })
    await w.find('[data-test="batch-format-svg"]').setValue(true)
    await paste(w, 'A001\nA002')
    const btn = $(w, 'batch-download').element as HTMLButtonElement
    btn.focus()
    await $(w, 'batch-download').trigger('click')
    await flushPromises()
    // 產生途中下載鈕不能按（瀏覽器會把焦點丟到 body），焦點要在「取消」
    expect(btn.disabled).toBe(true)
    expect(document.activeElement).toBe($(w, 'batch-cancel').element)
    release()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    await flushPromises()
    // 「取消」消失之後焦點回到下載鈕
    expect($(w, 'batch-cancel').exists()).toBe(false)
    expect(btn.disabled).toBe(false)
    expect(document.activeElement).toBe(btn)
    w.unmount()
  })

  it('PNG 做到一半記憶體不足：顯示原因、下載鈕恢復可按、「取消」收起來，不會一直停在產生中', async () => {
    const gtag = vi.fn()
    Object.assign(window, { gtag })
    const real = document.createElement.bind(document)
    const failing = { arrayBuffer: () => Promise.reject(new DOMException('out of memory', 'NotReadableError')) } as unknown as Blob
    const canvas = {
      width: 0, height: 0,
      getContext: () => ({ fillStyle: '', font: '', textAlign: 'center', imageSmoothingEnabled: true, fillRect: () => {}, fillText: () => {} }),
      toBlob: (cb: (b: Blob | null) => void) => setTimeout(() => cb(failing), 0),
    }
    const w = mount(BatchTool, opts)
    await paste(w, 'A001\nA002\nA003')
    // 掛載時量字型也會建 canvas，所以掛好之後才換成假的
    const spy = vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? canvas : real(tag))) as typeof document.createElement)
    try {
      await $(w, 'batch-download').trigger('click')
      await vi.waitFor(() => expect($(w, 'batch-status').text()).toContain('記憶體不足'))
      await flushPromises()
      expect($(w, 'batch-cancel').exists()).toBe(false)
      expect($(w, 'batch-progress').exists()).toBe(false)
      expect($(w, 'batch-download').attributes('disabled')).toBeUndefined()
      expect(saved).toHaveLength(0)
      expect(gtag).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
      w.unmount()
    }
  })

  it('SVG：打包全部可以產生的列，檔名去重；GA 只收到級距、碼制、格式；什麼都沒寫進儲存空間或網址', async () => {
    const gtag = vi.fn()
    Object.assign(window, { gtag })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const href = location.href
    const historyLength = history.length

    const w = mount(BatchTool, opts)
    await w.find('[data-test="batch-format-svg"]').setValue(true)
    await paste(w, '會員 0001\n會員 0002\n會員 0001')
    await $(w, 'batch-download').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(saved).toHaveLength(1))

    expect(saved[0]!.name).toBe('qrcode-batch-3.zip')
    const files = readZip(new Uint8Array(await saved[0]!.blob.arrayBuffer()))
    expect(files.map(f => f.name)).toEqual(['會員 0001.svg', '會員 0002.svg', '會員 0001 (2).svg'])
    expect($(w, 'batch-status').text()).toContain('已下載 3 張 SVG')

    expect(gtag).toHaveBeenCalledTimes(1)
    expect(gtag).toHaveBeenCalledWith('event', 'batch_download', { count_range: '1-10', symbology: 'qr', output: 'svg' })
    expect(JSON.stringify(gtag.mock.calls)).not.toContain('會員')

    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')
    expect(location.href).toBe(href)
    expect(history.length).toBe(historyLength)
  })
})
