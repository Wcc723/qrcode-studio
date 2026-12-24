/**
 * 方塊與背景的顏色掃不掃得到：只提醒，不擋下載。零依賴純函式。
 *
 * 掃描器看的是明暗差（symbol contrast：最亮減最暗的反射率）。ISO/IEC 15415 的分級是 70% 以上 A、55% 以上 B、40% 以上 C，
 * 40% 以下只剩 D 與 F；GS1 的 2D 條碼顏色指南建議 50% 左右、最少 30%（2026-12-25 查核）。取 40%。
 * 這裡用螢幕顏色的相對亮度（sRGB 換回線性）估，不是量到的等級：印出來看油墨、紙和光源，只用紅光的收銀掃描器看紅色、橘色也跟白色差不多。
 */
import type { QrStyleOptions } from '@/types'

export const MIN_SYMBOL_CONTRAST = 0.4

/** `#rrggbb` 的相對亮度：黑 0、白 1 */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** inverted 是方塊比背景淺（反白）；faint 是明暗差不夠；沒問題回 null。透明背景當成放在白色上，漸層的兩端都要合格 */
export function colorIssue(s: Pick<QrStyleOptions, 'dotColor' | 'bgColor' | 'useGradient' | 'gradientColor'>): 'inverted' | 'faint' | null {
  const bg = s.bgColor === 'transparent' ? 1 : luminance(s.bgColor)
  const dots = [s.dotColor, ...(s.useGradient ? [s.gradientColor] : [])].map(luminance)
  if (Math.min(...dots) - bg >= MIN_SYMBOL_CONTRAST) return 'inverted'
  return bg - Math.max(...dots) < MIN_SYMBOL_CONTRAST ? 'faint' : null
}
