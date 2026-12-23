import { describe, it, expect } from 'vitest'
import { buildEmail } from './buildEmail'

describe('buildEmail', () => {
  it('產生含主旨與內文的 mailto', () => {
    expect(buildEmail({ to: 'a@b.com', subject: 'Hi there', body: 'line1 line2' }))
      .toBe('mailto:a@b.com?subject=Hi%20there&body=line1%20line2')
  })
  it('只有收件者', () => {
    expect(buildEmail({ to: 'a@b.com', subject: '', body: '' })).toBe('mailto:a@b.com')
  })
  it('收件者為空回傳空字串', () => {
    expect(buildEmail({ to: '', subject: 'x', body: '' })).toBe('')
  })
})

/** 位址三例出自 RFC 6068 第 6.1 節；兩行內文的 %0D%0A 出自第 5 節與第 6.1 節 */
describe('mailto 依 RFC 6068 編碼（#27）', () => {
  it.each([
    [{ to: 'gorby%kremvax@example.com', subject: '', body: '' }, 'mailto:gorby%25kremvax@example.com'],
    [{ to: 'unlikely?address@example.com', subject: '', body: '' }, 'mailto:unlikely%3Faddress@example.com'],
    [{ to: 'Mike&family@example.org', subject: '', body: '' }, 'mailto:Mike%26family@example.org'],
    [{ to: 'a?b@example.com', subject: 'subject', body: 'body' }, 'mailto:a%3Fb@example.com?subject=subject&body=body'],
    [{ to: 'casper+news@example.com', subject: '', body: '' }, 'mailto:casper+news@example.com'],
    [{ to: ' a@b.com ', subject: 'a+b c', body: '&?=#%' }, 'mailto:a@b.com?subject=a%2Bb%20c&body=%26%3F%3D%23%25'],
    [{ to: 'a@b.com', subject: '', body: '第一行\n2' }, 'mailto:a@b.com?body=%E7%AC%AC%E4%B8%80%E8%A1%8C%0D%0A2'],
    [{ to: 'a@b.com', subject: '', body: 'x\r\ny\rz😀' }, 'mailto:a@b.com?body=x%0D%0Ay%0D%0Az%F0%9F%98%80'],
  ])('%j', (data, expected) => {
    expect(buildEmail(data)).toBe(expected)
  })

  it.each([
    'casper', 'casper@', '@example.com', 'casper@example', 'a@b.com,c@d.com', 'a@b.com;c@d.com', 'a b@c.com', 'a@b@c.com',
    '.a@b.com', 'a..b@c.com', 'a@-b.com', 'a@b..com', '卡斯伯@example.com', 'mailto:a@b.com', 'A <a@b.com>', 'a@b.com?cc=c@d.com',
  ])('收件者不是一個完整的 Email 就停下來：%j', (to) => {
    expect(buildEmail({ to, subject: 'x', body: 'y' })).toBe('')
  })

  it('主旨不能換行；壞掉的字元不會讓程式出錯', () => {
    expect(buildEmail({ to: 'a@b.com', subject: 'a\r\nBcc: c@d.com', body: '' })).toBe('')
    expect(buildEmail({ to: 'a@b.com', subject: '', body: '\ud83d' })).toBe('')
  })
})
