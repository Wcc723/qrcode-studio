/** 電話、簡訊與電子名片：號碼不對就不做、說明原因；改對就恢復 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import PhoneInput from './PhoneInput.vue'
import SmsInput from './SmsInput.vue'
import VCardInput from './VCardInput.vue'

const last = (w: { emitted: (n: string) => unknown[][] | undefined }) => w.emitted('update:payload')!.at(-1)![0]

describe('分機黏在號碼後面', () => {
  it.each([
    ['電話', PhoneInput, 'tel:0223456789', '分機放不進去，請印在 QR Code 旁邊'],
    ['簡訊', SmsInput, 'SMSTO:0223456789:', '分機收不到簡訊，請拿掉'],
  ] as const)('%s：停下來說明，改對就收掉', async (_name, component, good, text) => {
    const w = mount(component)
    const input = w.find('input')
    await input.setValue('02-2345-6789 123')
    expect(last(w)).toBe('')
    await input.trigger('blur')
    const message = w.find('[data-test="field-message"]')
    expect(message.text()).toContain(text)
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')!.split(' ')).toContain(message.element.parentElement!.id)
    await input.setValue('02-2345-6789')
    expect(last(w)).toBe(good)
    expect(w.find('[data-test="field-message"]').exists()).toBe(false)
  })

  it('從掃描器帶進來的號碼有問題，一開始就說', () => {
    expect(mount(PhoneInput, { props: { initial: { number: '0912-345-6789' } } }).find('[data-test="field-message"]').text()).toContain('這裡有 11 個')
  })
})

describe('電子名片的電話欄填了兩支', () => {
  it('不產生、說明只能放一支；留一支就恢復，分機照收', async () => {
    const w = mount(VCardInput)
    const phone = w.findAll('label').find(l => l.text() === '電話')!.find('input')
    await w.findAll('label').find(l => l.text() === '姓')!.find('input').setValue('張')
    await phone.setValue('0912-345-678 / 02-2345-6789')
    expect(last(w)).toBe('')
    await phone.trigger('blur')
    const message = w.find('[data-test="field-message"]')
    expect(message.text()).toContain('只能放一支電話')
    expect(phone.attributes('aria-invalid')).toBe('true')
    expect(message.element.parentElement!.id).toBe(phone.attributes('aria-describedby'))
    await phone.setValue('02-2345-6789#123')
    expect(last(w)).toContain('TEL:02-2345-6789#123')
    expect(w.find('[data-test="field-message"]').exists()).toBe(false)
  })
})
