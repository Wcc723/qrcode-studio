import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isBlankCanvas, saveDrawn } from './drawn-canvas'

/** 假的畫布：alpha(x, y) 決定每個點透不透明；reads 記下讀了哪幾塊 */
function canvas(width: number, height: number, alpha: (x: number, y: number) => number) {
  const reads: string[] = []
  const ctx = {
    getImageData(x: number, y: number, w: number, h: number) {
      reads.push(`${x},${y},${w},${h}`)
      const data = new Uint8ClampedArray(w * h * 4)
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) data[(r * w + c) * 4 + 3] = alpha(x + c, y + r)
      return { data }
    },
  }
  return { el: { width, height, getContext: () => ctx } as unknown as HTMLCanvasElement, reads }
}

describe('isBlankCanvas', () => {
  it('整塊透明才算空的', () => {
    expect(isBlankCanvas(canvas(200, 200, () => 0).el)).toBe(true)
    expect(isBlankCanvas(canvas(200, 200, () => 255).el)).toBe(false)
  })

  it('透明背景、只有一個點有東西（不管在哪一段）都不算空的', () => {
    for (const [px, py] of [[199, 0], [0, 63], [100, 64], [0, 199], [199, 199]] as const) {
      expect(isBlankCanvas(canvas(200, 200, (x, y) => (x === px && y === py ? 1 : 0)).el), `${px},${py}`).toBe(false)
    }
  })

  it('有底色的圖只讀一個點；大圖分段讀，不一次全部讀出來', () => {
    const solid = canvas(2000, 2000, () => 255)
    isBlankCanvas(solid.el)
    expect(solid.reads).toEqual(['0,0,1,1'])
    const empty = canvas(300, 150, () => 0)
    isBlankCanvas(empty.el)
    expect(empty.reads).toEqual(['0,0,1,1', '0,0,300,64', '0,64,300,64', '0,128,300,22'])
  })

  it('瀏覽器不給讀像素時不當成空的，免得擋下好的圖', () => {
    const el = (getContext: () => unknown) => ({ width: 10, height: 10, getContext }) as unknown as HTMLCanvasElement
    expect(isBlankCanvas(el(() => null))).toBe(false)
    expect(isBlankCanvas(el(() => ({ getImageData() { throw new DOMException('不給讀', 'SecurityError') } })))).toBe(false)
  })
})

describe('saveDrawn', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const full = () => canvas(10, 10, () => 255).el
  const empty = () => canvas(10, 10, () => 0).el
  async function run<T>(p: Promise<T>) { await vi.advanceTimersByTimeAsync(1000); return p }

  it('畫好的還在：只畫一次', async () => {
    const draw = vi.fn(full)
    expect(await run(saveDrawn(draw, () => '檔案'))).toBe('檔案')
    expect(draw).toHaveBeenCalledOnce()
  })

  it('存完才發現不見了：換一塊重畫，給第二次的', async () => {
    let gone = false
    const first = canvas(10, 10, () => (gone ? 0 : 255)).el
    const draw = vi.fn().mockReturnValueOnce(first).mockImplementation(full)
    const save = vi.fn((c: HTMLCanvasElement) => { if (c === first) { gone = true; return '第一次' } return '第二次' })
    expect(await run(saveDrawn(draw, save))).toBe('第二次')
  })

  it('兩次都是空的、畫不出來、存不出來，都回 null，而且只試兩次', async () => {
    for (const [draw, save] of [[empty, () => '檔案'], [() => null, () => '檔案'], [full, () => null]] as const) {
      const d = vi.fn(draw)
      expect(await run(saveDrawn(d, save))).toBeNull()
      expect(d).toHaveBeenCalledTimes(2)
    }
  })
})
