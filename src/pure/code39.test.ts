import { describe, it, expect } from 'vitest'
import { code39FullAscii } from './code39'

describe('Code 39 的擴充讀法', () => {
  it.each([
    ['+A+B+C', 'abc'], ['T+E+S+T-1', 'Test-1'], ['112/A01', '112!01'], ['/O', '/'], ['A/ZB', 'A:B'], ['%V', '@'], ['%K%M', '[]'], ['%P%R', '{}'], ['A$I+B', 'A⟨TAB⟩b'], ['ABC$M', 'ABC⟨CR⟩'],
  ])('%s → %s', (text, full) => { expect(code39FullAscii(text)).toBe(full) })

  it.each([
    ['ABC-1234', '沒有符號'], ['1/2', '後面不是字母'], ['NT$500', '後面不是字母'], ['50%', '在結尾'], ['A/B 1/2', '有一個不成對'], ['$A1', '控制字元'], ['/M', '沒有定義'],
  ])('%s 不像擴充模式（%s）', (text) => { expect(code39FullAscii(text)).toBeNull() })

  it.each(['/E7E6888', '/ABC1234', '/A+B-C.1', '/+++++++'])('手機條碼 %s 只有一種讀法', (text) => { expect(code39FullAscii(text)).toBeNull() })
})
