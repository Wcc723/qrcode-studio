import { describe, it, expect } from 'vitest'
import { buildUrl } from './buildUrl'
import { checkWebUrl } from './webUrl'

describe('buildUrl', () => {
  it('保留已含協定的網址', () => {
    expect(buildUrl({ url: 'https://example.com' })).toBe('https://example.com')
  })
  it('沒有協定時自動補 https://', () => {
    expect(buildUrl({ url: 'example.com' })).toBe('https://example.com')
  })
  it('去除前後空白', () => {
    expect(buildUrl({ url: '  example.com  ' })).toBe('https://example.com')
  })
  it('空字串回傳空字串', () => {
    expect(buildUrl({ url: '' })).toBe('')
  })
})

/** 固定的外部期望值：不從 validator 自己推導 */
describe('只有打得開的 http／https 網址才產生內容（#31）', () => {
  it.each([
    ['example.com/path?utm_source=poster#menu', 'https://example.com/path?utm_source=poster#menu'],
    ['http://example.com', 'http://example.com'],
    ['https://Example.com/A/b%20c?q=%E4%B8%AD&x=1#Frag', 'https://Example.com/A/b%20c?q=%E4%B8%AD&x=1#Frag'],
    ['https://例子.台灣/菜單', 'https://例子.台灣/菜單'],
    ['例子.台灣', 'https://例子.台灣'],
    ['http://localhost:5173/a', 'http://localhost:5173/a'],
    ['localhost:5173', 'https://localhost:5173'],
    ['example.com:8080/a', 'https://example.com:8080/a'],
    ['http://192.168.1.1/setup', 'http://192.168.1.1/setup'],
    ['192.168.1.1', 'https://192.168.1.1'],
    ['http://[::1]:8080/', 'http://[::1]:8080/'],
    ['http://nas:5000/', 'http://nas:5000/'],
    ['https://example.com/?to=a@b.com', 'https://example.com/?to=a@b.com'],
    ['https://example.com/?next=https://a.tw/', 'https://example.com/?next=https://a.tw/'],
  ])('%s', (url, expected) => {
    expect(buildUrl({ url })).toBe(expected)
  })

  it.each([
    'javascript://alert(1)', 'javascript:alert(1)', 'data://text/plain,hello', 'file:///etc/passwd',
    'ftp://example.com/file', 'blob:https://example.com/a', 'intent://scan/#Intent;end', 'htp://example.com',
    'mailto:a@example.com', 'tel:0912345678', 'tel:110', 'sms:123', 'a@example.com',
    'https://', 'https:///path', 'https://?a=1', 'https:example.com', 'https:/example.com', 'http//example.com',
    '/path/only', './path', '//example.com', '?a=1', '#top', '.', 'https://.',
    'https://exa mple.com', 'not a host', 'hello', '你好', '今天很好。明天見', 'https://example.com/a b',
    'https://example.com/\u0007', 'https://example.com/\u0085', 'https://example.com/\u200b', 'https://exa\nmple.com',
    'https://user:pass@example.com', 'https://user@example.com', 'https://example.com\\@evil.tw',
    'https://example.com/%zz', 'https://example.com/?d=50%', 'https://https://example.com', 'https://example.com:99999',
    'https://example..com', '3.14',
  ])('停下來，不產生內容：%j', (url) => {
    expect(buildUrl({ url })).toBe('')
  })
})

describe('不會卡住、也不會沒有原因', () => {
  it('貼進一大串句點或冒號也馬上有答案', () => {
    const start = performance.now()
    for (const text of ['.'.repeat(200_000) + 'x', 'a.'.repeat(100_000), ':'.repeat(200_000), 'a@'.repeat(100_000)]) checkWebUrl(text)
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('開頭剛好是 JavaScript 內建的名字時，不會被當成別的類型', () => {
    for (const name of ['constructor', 'toString', 'valueOf']) {
      expect(checkWebUrl(`${name}:abc`)).toEqual({ status: 'unsupported-scheme', belongsTo: undefined })
    }
  })

  it('全形句點：說寫法不對，不是說網址不完整', () => {
    expect(checkWebUrl('example．com').status).toBe('invalid-syntax')
    expect(checkWebUrl('https://例子。台灣/').status).toBe('invalid-syntax')
  })
})
