import { describe, expect, it } from 'vitest'
import { encodeBarcode } from './encodeBarcode'
import { barcodeRasterPlan, paintPlan, type PlanCanvas } from './raster'

/** 記下每次畫字用的字級與參數個數；ratio 是這個字型的字寬對字級的比例 */
function fakeCanvas(ratio: number) {
  const calls: { s: string; size: number; args: number }[] = []
  const ctx: PlanCanvas = {
    fillStyle: '', font: '', textAlign: 'start', imageSmoothingEnabled: true,
    fillRect() {},
    fillText(...a: unknown[]) { calls.push({ s: String(a[0]), size: Number.parseFloat(ctx.font), args: a.length }) },
    measureText: () => ({ width: Number.parseFloat(ctx.font) * ratio }),
  }
  return { ctx, calls }
}

describe('paintPlan 畫號碼', () => {
  const plan = barcodeRasterPlan(encodeBarcode('ean13', '4710088331236'), 4)
  it('一位一位畫，不傳寬度上限（Safari 會整個字不畫）；字寬差一點點時照原字級', () => {
    const { ctx, calls } = fakeCanvas(0.6001)
    paintPlan(ctx, plan)
    expect(calls.map((c) => c.s).join('')).toBe('4710088331236')
    expect(calls.every((c) => c.args === 3 && c.size === 32)).toBe(true)
  })
  it('字型比較寬時縮小字級，寬度不超過預定的', () => {
    const { ctx, calls } = fakeCanvas(0.8)
    paintPlan(ctx, plan)
    for (const c of calls) expect(c.size * 0.8).toBeCloseTo(plan.texts[0]!.width!, 5)
  })
})
