import { describe, it, expect } from 'vitest'
import { parseClipboardTable, columnLetter, isBlankRow } from './table'

describe('parseClipboardTable：Excel 貼上的文字還原成列與欄', () => {
  it('Tab 分欄、CRLF 分列，結尾那一個換行不算一列', () => {
    const t = parseClipboardTable('財產編號\t名稱\r\nTP-0001\t筆電\r\nTP-0002\t投影機\r\n')
    expect(t.rows).toEqual([['財產編號', '名稱'], ['TP-0001', '筆電'], ['TP-0002', '投影機']])
    expect(t.columnCount).toBe(2)
    expect(t.totalRows).toBe(3)
    expect(t.truncated).toBe(false)
  })

  it('LF、單獨的 CR 與 BOM 都吃得下', () => {
    expect(parseClipboardTable('﻿a\tb\nc\td').rows).toEqual([['a', 'b'], ['c', 'd']])
    expect(parseClipboardTable('a\rb\r').rows).toEqual([['a'], ['b']])
  })

  it('空白列保留在原位（第幾列才對得回試算表），多出來的結尾換行是使用者留的空白列', () => {
    const t = parseClipboardTable('a\n\nb\n\n')
    expect(t.rows).toEqual([['a'], [''], ['b'], ['']])
    expect(isBlankRow(t.rows[1]!)).toBe(true)
    expect(isBlankRow(['  ', '\t'.trim()])).toBe(true)
  })

  it('引號包住的儲存格：格內換行、Tab 與兩個雙引號', () => {
    const t = parseClipboardTable('"第一行\n第二行"\tx\n"有""引號""\t也有 Tab"\ty\n')
    expect(t.rows).toEqual([['第一行\n第二行', 'x'], ['有"引號"\t也有 Tab', 'y']])
  })

  it('開頭是雙引號但不成對的格子照字面收', () => {
    expect(parseClipboardTable('"5" 吋\t螢幕').rows).toEqual([['"5" 吋', '螢幕']])
  })

  it('超過上限只計數不解析', () => {
    const t = parseClipboardTable(Array.from({ length: 10 }, (_, i) => `r${i}`).join('\n'), 4)
    expect(t.rows).toHaveLength(4)
    expect(t.totalRows).toBe(10)
    expect(t.truncated).toBe(true)
  })

  it('空字串沒有任何列', () => {
    expect(parseClipboardTable('')).toMatchObject({ rows: [], totalRows: 0, columnCount: 0 })
  })
})

describe('columnLetter', () => {
  it('跟 Excel 一樣：A、Z、AA、AZ', () => {
    expect([0, 25, 26, 51].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AZ'])
  })
})
