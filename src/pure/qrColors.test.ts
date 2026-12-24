import { describe, expect, it } from 'vitest'
import { defaultStyle } from '@/types'
import { colorIssue, luminance } from './qrColors'

const check = (dotColor: string, bgColor = '#ffffff', gradientColor?: string) =>
  colorIssue({ dotColor, bgColor, useGradient: !!gradientColor, gradientColor: gradientColor ?? '#000000' })

describe('方塊與背景的明暗差', () => {
  it('相對亮度：黑 0、白 1，中間灰照 sRGB 換算（128 是 21.6%）', () => {
    expect(luminance('#000000')).toBe(0)
    expect(luminance('#ffffff')).toBeCloseTo(1, 10)
    expect(luminance('#808080')).toBeCloseTo(0.2159, 4)
    expect(luminance('#ff0000')).toBeCloseTo(0.2126, 4)
  })

  it('預設的顏色與漸層沒有提醒', () => {
    expect(colorIssue(defaultStyle)).toBeNull()
    expect(colorIssue({ ...defaultStyle, useGradient: true })).toBeNull()
  })

  it.each([
    ['黃色方塊白背景（GS1 指南舉的例子）', '#ffff00', '#ffffff', 'faint'],
    ['淺灰方塊白背景', '#d0d0d0', '#ffffff', 'faint'],
    ['黑方塊深藍背景', '#000000', '#1e3a8a', 'faint'],
    ['同一個顏色', '#336699', '#336699', 'faint'],
    ['白方塊淺灰背景：明暗差不夠比反白要緊', '#ffffff', '#e0e0e0', 'faint'],
    ['白方塊黑背景', '#ffffff', '#000000', 'inverted'],
    ['黃方塊深藍背景', '#ffff00', '#1e3a8a', 'inverted'],
    ['紅方塊白背景', '#ff0000', '#ffffff', null],
    ['黑方塊黃背景', '#000000', '#ffff00', null],
    ['深藍方塊透明背景，當成放在白紙上', '#1e3a8a', 'transparent', null],
    ['黃方塊透明背景', '#ffff00', 'transparent', 'faint'],
  ])('%s', (_, dot, bg, issue) => expect(check(dot, bg)).toBe(issue))

  it('門檻是 40%：剛好夠的灰不提醒，再淺一階就提醒', () => {
    // 亮度 60% 上下的灰：#cb 是 59.7%、#cc 是 60.4%
    expect(check('#cbcbcb')).toBeNull()
    expect(check('#cccccc')).toBe('faint')
  })

  it('漸層：任何一端太淡就提醒，兩端都比背景淺才算反白；沒用漸層時不看第二個顏色', () => {
    expect(check('#000000', '#ffffff', '#ffff00')).toBe('faint')
    expect(check('#ffff00', '#ffffff', '#000000')).toBe('faint')
    expect(check('#000000', '#808080', '#ffffff')).toBe('faint')
    expect(check('#ffffff', '#000000', '#ffff00')).toBe('inverted')
    expect(colorIssue({ ...defaultStyle, useGradient: false, gradientColor: '#ffff00' })).toBeNull()
  })
})
