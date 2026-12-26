import { describe, it, expect } from 'vitest'
import { denyHeader, followHeader, mergeHeader, sayHeader, sharesText, type SaidHeader } from './saidHeader'

const rows = (text: string) => text.split('\n').map(line => line.split('\t'))
const top = (text: string) => text.split('\n').find(line => line.trim()) ?? ''
const BODY = '手作皮件\n乾燥花束\n木質餐具'

/** 說過第一列是欄名之後，照順序改成這幾份；header 是最後一次的結果，沒說就沿用上一次的 */
function follow(first: string, ...texts: string[]) {
  let said: SaidHeader = sayHeader(rows(first), top(first))
  let header: true | null = true
  let last = first
  let moved = false
  for (const text of texts) {
    const to = followHeader(said, { rows: rows(last), top: top(last) }, rows(text), top(text))
    said = to.said
    moved ||= to.moved
    if (to.header !== undefined) header = to.header
    last = text
  }
  return { said, header, moved, ask: header === null && said.asking.includes(top(last)) }
}

describe('說過是欄名的那一列離開又回來', () => {
  const back: [string, string[]][] = [
    ['刪掉再貼回來', [BODY, `商品\n${BODY}`]],
    ['刪掉再逐字打回來', [BODY, `商${BODY}`, `商品${BODY}`, `商品\n${BODY}`]],
    ['先空一列再逐字打', [BODY, `\n${BODY}`, `商\n${BODY}`, `商品\n${BODY}`]],
    ['上面插一列再刪掉', [`新的一列\n商品\n${BODY}`, `商品\n${BODY}`]],
    ['上面插一列跟欄名很像的再刪掉', [`商品展\n商品\n${BODY}`, `商品\n${BODY}`]],
    ['在前面打字再換行，再刪掉多的那一列', [`新商品\n${BODY}`, `新的商品\n${BODY}`, `新的\n商品\n${BODY}`, `新\n商品\n${BODY}`, `\n商品\n${BODY}`]],
    ['在前面打的字也像欄名', [`商品架商品\n${BODY}`, `商品架\n商品\n${BODY}`, `商品\n${BODY}`]],
    ['在前面打字換行，再接回來逐字刪掉', [`新商品\n${BODY}`, `新\n商品\n${BODY}`, `新商品\n${BODY}`, `商品\n${BODY}`]],
    ['刪掉之後改過別的地方', [BODY, `${BODY}\n羊毛圍巾`, `商品\n${BODY}\n羊毛圍巾`]],
    ['跟下一列黏在一起再分開', [`商品${BODY}`, `商品\n${BODY}`]],
  ]
  it.each(back)('%s：照舊當欄名，並且寫出來', (_, texts) => {
    const now = follow(`商品\n${BODY}`, ...texts)
    expect(now.header).toBe(true)
    expect(now.moved).toBe(true)
  })

  it('改過欄名的字再離開：記的是改過的字，在第一列改、在底下改都一樣', () => {
    expect(follow(`商品\n${BODY}`, `商品名\n${BODY}`, BODY, `商品名\n${BODY}`).header).toBe(true)
    expect(follow(`商品\n${BODY}`, `新的一列\n商品\n${BODY}`, `新的一列\n商品名\n${BODY}`, `商品名\n${BODY}`).header).toBe(true)
  })

  it('改過字之後，原本的字又打回第一列：是原本那一列，改過的那一列是資料', () => {
    const LIST = '鮭魚握壽司\n玉子燒壽司'
    const both = follow(`壽司\n${LIST}`, `稻荷壽司\n${LIST}`, `壽司\n稻荷壽司\n${LIST}`)
    expect([both.header, both.said.text]).toEqual([true, '壽司'])
    const gone = follow(`壽司\n${LIST}`, `稻荷壽司\n${LIST}`, `壽司\n稻荷壽司\n${LIST}`, `稻荷壽司\n${LIST}`)
    expect([gone.header, gone.ask]).toEqual([null, false])
  })

  it('離開之後，頂上來的一筆照樣做，不問', () => {
    const gone = follow(`商品\n${BODY}`, BODY)
    expect([gone.header, gone.ask]).toEqual([null, false])
    // 接著改那一筆的字，也不問
    expect(follow(`商品\n${BODY}`, BODY, BODY.replace('手作皮件', '手作皮件A')).ask).toBe(false)
  })
})

describe('第一列換成別的字', () => {
  it('只改了幾個字：還是欄名', () => {
    expect(follow(`商品\n${BODY}`, `商品名稱\n${BODY}`).header).toBe(true)
    expect(follow(`編號\t品名\nA01\t茶`, `編號\t名稱\nA01\t茶`).header).toBe(true)
  })

  it('完全不像：不當欄名，問一句', () => {
    for (const text of ['皮革鑰匙圈', '菜名']) {
      const now = follow(`商品\n${BODY}`, `${text}\n${BODY}`)
      expect([now.header, now.ask]).toEqual([null, true])
    }
    // 逐字改過去也一樣
    const typed = follow(`商品\n${BODY}`, `商\n${BODY}`, `\n${BODY}`, `皮\n${BODY}`, `皮革\n${BODY}`)
    expect([typed.header, typed.ask]).toEqual([null, true])
  })

  it('換成網址就是一筆資料，不用問；網址裡還留著欄名的字才問', () => {
    const now = follow('連結\nhttps://example.com/1', 'https://example.com/0\nhttps://example.com/1')
    expect([now.header, now.ask]).toEqual([null, false])
    expect(follow('連結\nhttps://example.com/1', '連結 https://example.com/0\nhttps://example.com/1').header).toBeNull()
  })

  it('跟第一筆併成一列、又少了一列：問', () => {
    const now = follow(`商品\n${BODY}`, `商品${BODY}`)
    expect([now.header, now.ask]).toEqual([null, true])
  })

  it('還沒回答的那一列，在底下改了字、再回到第一列：接著問', () => {
    expect(follow(`商品\n${BODY}`, `菜名\n${BODY}`, `甲\n菜名\n${BODY}`, `甲\n菜單\n${BODY}`, `菜單\n${BODY}`).ask).toBe(true)
  })
})

describe('分不出是哪一列', () => {
  it('一次貼上兩列蓋掉欄名，第二列像欄名：回到第一列時問，不直接當成欄名', () => {
    const now = follow(`商品\n${BODY}`, `紅色杯子\n商品架\n${BODY}`, `商品架\n${BODY}`)
    expect([now.header, now.ask]).toEqual([null, true])
    // 第二列剛好是原本欄名的最後一格
    const tail = follow('品名\t備註\n蘋果\t新鮮', '香蕉\t熟了\n備註\n蘋果\t新鮮', '備註\n蘋果\t新鮮')
    expect([tail.header, tail.ask]).toEqual([null, true])
  })

  it('同一份文字兩次記的是不同的欄名：後一次的照記，前一次的回到第一列時問', () => {
    const [before, now] = ['商品', '菜名'].map(text => ({ ...sayHeader(rows(`${text}\n${BODY}`), text), here: false }))
    const both = mergeHeader(before!, now!)!
    expect([both.text, both.unsure, both.asking]).toEqual(['菜名', true, ['商品']])
    expect(mergeHeader(before!, before!)).toEqual(before)
    expect(mergeHeader(null, null)).toBeNull()
  })

  it('底下有一筆跟欄名同字：少了一列就問，不當成欄名', () => {
    const now = follow(`商品\n商品\n${BODY}`, `商品\n${BODY}`)
    expect([now.header, now.ask]).toEqual([null, true])
    expect(follow(`商品\n商品\n${BODY}`, `商品\n商品\n${BODY}\n羊毛圍巾`).header).toBe(true)
    // 說過之後才多出來的同字一筆，欄名刪掉後頂上來
    const later = follow('商品\n甲\n乙', '商品\n甲\n商品\n乙', '甲\n商品\n乙', '商品\n乙')
    expect([later.header, later.ask]).toEqual([null, true])
  })

  it('對著別的第一列說過不是欄名：記住的那一列回來時問', () => {
    const start = `商品\n${BODY}`
    const said = followHeader(sayHeader(rows(start), '商品'), { rows: rows(start), top: '商品' }, rows(`甲\n${start}`), '甲').said
    const denied = denyHeader(said, '甲')!
    const now = followHeader(denied, { rows: rows(`甲\n${start}`), top: '甲' }, rows(start), '商品')
    expect(now.header).toBeNull()
    expect(now.said.asking).toEqual(['商品'])
    // 說的就是那一列，就忘掉
    expect(denyHeader(said, '商品')).toBeNull()
  })
})

describe('兩列的字像不像', () => {
  it.each([
    ['商品', '商品名稱', true], ['商品', '商', true], ['Exhibit', 'exhibits', true], ['編號\t品名', '編號\t名稱', true], ['ＡＢ', 'ab', true],
    ['商品', '品名', false], ['商品', '商務包', false], ['展品', '菜名', false], ['商品', '', false], ['1', '2', false],
  ])('%s 和 %s：%s', (a, b, want) => {
    expect(sharesText(a, b)).toBe(want)
    expect(sharesText(b, a)).toBe(want)
  })
})
