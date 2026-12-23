/**
 * 內容有問題時：QR Code 當下就不產生，欄位下方說原因；改對就立刻恢復。
 * 訊息等人停下來（或離開欄位）才出現，不會一個字打到一半就跳紅字。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, type Component } from 'vue'
import { inputComponents } from './index'
import type { QrType } from '@/types'

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
afterEach(() => { vi.useRealTimers() })

const open = (type: QrType, initial?: unknown) => mount(inputComponents[type] as Component, { props: { initial } })
type W = ReturnType<typeof open>
const payload = (w: W) => w.emitted('update:payload')?.at(-1)?.[0]
const message = (w: W) => w.findAll('[data-test="field-message"]').map(m => m.text()).join('|')
async function settle() { vi.advanceTimersByTime(1000); await nextTick() }

describe('內容不對就停下來，改對就恢復', () => {
  it.each([
    ['url', 'input[type="url"]', 'javascript://alert(1)', '不是一般網址', 'example.com', 'https://example.com'],
    ['url', 'input[type="url"]', 'https://', '網址不完整', 'https://a.tw', 'https://a.tw'],
    ['url', 'input[type="url"]', 'https://exa mple.com', '有空格', 'https://a.tw', 'https://a.tw'],
    ['url', 'input[type="url"]', 'https://user:pw@a.tw', '帳號或密碼', 'https://a.tw', 'https://a.tw'],
    ['url', 'input[type="url"]', 'mailto:a@b.co', '「Email」類型', 'https://a.tw', 'https://a.tw'],
    ['url', 'input[type="url"]', 'tel:0912345678', '「電話」類型', 'https://a.tw', 'https://a.tw'],
    ['url', 'input[type="url"]', 'sms:0912345678', '「簡訊」類型', 'https://a.tw', 'https://a.tw'],
    ['phone', 'input', '+886 (0)2 1234-5678', '不用再加開頭的 0', '02-1234-5678', 'tel:0212345678'],
    ['sms', 'input', 'hello', '一支電話號碼', '0912345678', 'SMSTO:0912345678:'],
    ['email', 'input[type="email"]', 'a@b.co,c@d.co', '一個完整的 Email', 'a@b.co', 'mailto:a@b.co'],
  ] as const)('%s：%s 填 %j', async (type, selector, bad, reason, good, expected) => {
    const w = open(type)
    const field = w.find(selector)
    await field.setValue(good)
    expect(payload(w)).toBe(expected)

    await field.setValue(bad)
    expect(payload(w), '不能留著上一次的內容').toBe('')
    expect(message(w), '還在打字，先不出聲').toBe('')
    await settle()
    expect(message(w)).toContain(reason)
    expect(field.attributes('aria-invalid')).toBe('true')
    const box = w.find('[data-test="field-message"]').element.parentElement!
    expect(field.attributes('aria-describedby')!.split(' ')).toContain(box.id)
    expect(box.getAttribute('aria-live')).toBe('polite')

    await field.setValue(good)
    expect(payload(w)).toBe(expected)
    expect(message(w)).toBe('')
    expect(field.attributes('aria-invalid')).toBe('false')
  })

  it('離開欄位就馬上說，不用等', async () => {
    const w = open('phone')
    await w.find('input').setValue('hello')
    await w.find('input').trigger('blur')
    expect(message(w)).toContain('一支電話號碼')
  })

  it('主旨有壞字元時，標主旨，不把沒問題的收件者標成錯', async () => {
    const w = open('email', { to: 'a@b.co', subject: '\ud83d', body: '' })
    await settle()
    expect(message(w)).toContain('主旨或內文')
    expect(w.find('input[type="email"]').attributes('aria-invalid')).toBe('false')
    expect(w.findAll('input')[1].attributes('aria-invalid')).toBe('true')
    expect(w.find('textarea').attributes('aria-invalid')).toBe('false')
  })

  it('電子名片：錯在哪一欄，訊息就在哪一欄', async () => {
    const w = open('vcard', { firstName: 'A' })
    const [, , phone, email, , , , website] = w.findAll('input')
    for (const [field, bad, good, reason] of [
      [phone, 'abc', '0912345678', '電話'], [email, 'casper@', 'a@b.co', '完整的 Email'], [website, 'https://', 'https://a.tw', '完整的網址'],
    ] as const) {
      await field.setValue(bad)
      expect(payload(w)).toBe('')
      await settle()
      expect(message(w)).toContain(reason)
      expect(field.attributes('aria-invalid')).toBe('true')
      const box = w.find('[data-test="field-message"]').element.parentElement!
      expect(field.attributes('aria-describedby')).toBe(box.id)
      await field.setValue(good)
      expect(message(w)).toBe('')
      expect(payload(w)).not.toBe('')
    }
  })

  it('一直在打字就一直不出聲', async () => {
    const w = open('email')
    for (const v of ['c', 'ca', 'cas', 'casper', 'casper@', 'casper@b', 'casper@b.']) {
      await w.find('input').setValue(v)
      vi.advanceTimersByTime(400)
      await nextTick()
      expect(message(w), v).toBe('')
    }
    await w.find('input').setValue('casper@b.co')
    await settle()
    expect(message(w)).toBe('')
  })

  it('從掃描器帶進來的內容有問題，一開始就說', () => {
    expect(message(open('phone', { number: 'hello' }))).toContain('一支電話號碼')
  })

  it('還沒填最重要的那一欄：提醒，不標成錯誤', async () => {
    const mail = open('email')
    await mail.findAll('input')[1].setValue('主旨')
    await settle()
    expect(message(mail)).toBe('還沒填收件者。')
    expect(mail.find('input[type="email"]').attributes('aria-invalid')).toBe('false')
    const sms = open('sms')
    await sms.find('textarea').setValue('JOIN')
    await settle()
    expect(message(sms)).toBe('還沒填號碼。')
  })

  it('WiFi 選了要密碼卻沒填：不產生，選「不用密碼」就好了', async () => {
    const w = open('wifi')
    await w.find('[data-test="ssid"]').setValue('Cafe')
    expect(payload(w)).toBe('')
    await settle()
    expect(message(w)).toContain('還沒填密碼')
    await w.find('select').setValue('nopass')
    expect(payload(w)).toBe('WIFI:T:nopass;S:Cafe;P:;H:false;;')
    expect(message(w)).toBe('')
  })

  it('電子名片的網站欄有空格就停下來', async () => {
    const w = open('vcard')
    const inputs = w.findAll('input')
    await inputs[0].setValue('小明')
    await inputs.at(-1)!.setValue('LINE: abc')
    expect(payload(w)).toBe('')
    await settle()
    expect(message(w)).toContain('一個完整的網址')
    await inputs.at(-1)!.setValue('https://line.me/ti/p/abc')
    expect(payload(w)).toContain('URL:https://line.me/ti/p/abc')
    expect(message(w)).toBe('')
  })

  it('都沒填的時候安安靜靜', async () => {
    for (const type of Object.keys(inputComponents) as QrType[]) {
      const w = open(type)
      await settle()
      expect(message(w), type).toBe('')
    }
  })
})
