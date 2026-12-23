import { describe, it, expect } from 'vitest'
import { buildSms } from './buildSms'

describe('buildSms', () => {
  it('產生 SMSTO: 含訊息', () => {
    expect(buildSms({ number: '0912345678', message: 'hello' })).toBe('SMSTO:0912345678:hello')
  })
  it('只有號碼', () => {
    expect(buildSms({ number: '0912345678', message: '' })).toBe('SMSTO:0912345678:')
  })
  it('號碼為空回傳空字串', () => {
    expect(buildSms({ number: '', message: 'x' })).toBe('')
  })
})

describe('只接受一位收件者的號碼，訊息照字面保留（#28）', () => {
  it.each([
    [{ number: '(09) 12.345-678', message: 'JOIN' }, 'SMSTO:0912345678:JOIN'],
    [{ number: '+886 912 345 678', message: '時間 18:30，a+b 100%' }, 'SMSTO:+886912345678:時間 18:30，a+b 100%'],
    [{ number: '55123', message: '第一行\n第二行 😀' }, 'SMSTO:55123:第一行\n第二行 😀'],
  ])('%j', (data, expected) => {
    expect(buildSms(data)).toBe(expected)
  })

  it.each(['hello', '+886:123', '+1,+2', '0912;0913', '0912?body=x', '++886912', '+', '- -', '.'])('停下來，不產生內容：%j', (number) => {
    expect(buildSms({ number, message: 'JOIN' })).toBe('')
  })
})
