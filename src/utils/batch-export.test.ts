import { describe, it, expect, vi, afterEach } from 'vitest'
import { exportZip, BatchExportError, type ExportItem } from './batch-export'
import { REDRAW_WAIT_MS } from './drawn-canvas'
import { artifactSvg, type ArtifactSettings } from '@/pure/batch/artifact'
import { readZip } from '../../test/helpers/zip'

const qr: ArtifactSettings = { symbology: 'qr', ec: 'M', qrSize: 300, barcodeScale: 4 }
const items = (n: number): ExportItem[] =>
  Array.from({ length: n }, (_, i) => ({ normalized: `https://example.com/asset/TP-${String(i + 1).padStart(4, '0')}`, name: `TP-${i + 1}.svg` }))

async function unzip(blob: Blob) {
  expect(blob.type).toBe('application/zip')
  return readZip(new Uint8Array(await blob.arrayBuffer()))
}

afterEach(() => { vi.restoreAllMocks() })

describe('exportZip：SVG', () => {
  it('照順序打包，檔名與內容跟 artifactSvg 一樣，進度最後是全部', async () => {
    const list = items(120)
    const progress: number[] = []
    const files = await unzip(await exportZip(list, { ...qr, format: 'svg', onProgress: (done, total) => { progress.push(done); expect(total).toBe(120) } }))
    expect(files.map(f => f.name)).toEqual(list.map(i => i.name))
    const dec = new TextDecoder()
    expect(dec.decode(files[7]!.data)).toBe(artifactSvg(list[7]!.normalized, qr))
    expect(progress.at(-1)).toBe(120)
  })

  it('一維條碼的 SVG 帶毫米尺寸', async () => {
    const files = await unzip(await exportZip([{ normalized: '4710088331236', name: 'a.svg' }], { ...qr, symbology: 'ean13', format: 'svg' }))
    expect(new TextDecoder().decode(files[0]!.data)).toMatch(/<svg[^>]+width="[\d.]+mm"/)
  })

  it('開始前就取消：丟 AbortError，不產生任何東西', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(exportZip(items(5), { ...qr, format: 'svg', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('做到一半取消：停在下一張開始前，不會做完', async () => {
    const controller = new AbortController()
    let stoppedAt = 0
    const run = exportZip(items(600), {
      ...qr, format: 'svg', signal: controller.signal,
      onProgress: (done) => { if (!stoppedAt) { stoppedAt = done; controller.abort() } },
    })
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(stoppedAt).toBeGreaterThan(0)
    expect(stoppedAt).toBeLessThan(600)
  })

  it('做不出來的內容丟出看得懂的錯誤', async () => {
    await expect(exportZip([{ normalized: '中'.repeat(3000), name: 'x.svg' }], { ...qr, format: 'svg' }))
      .rejects.toThrow(BatchExportError)
  })
})

describe('exportZip：PNG', () => {
  afterEach(() => { vi.useRealTimers() })
  /** 假的 canvas：記下每次 toBlob 時畫布的大小與填了幾個矩形，當成檔案內容 */
  function fakeCanvas() {
    let fills = 0
    const ctx = {
      fillStyle: '', font: '', textAlign: 'center', imageSmoothingEnabled: true,
      fillRect: () => { fills++ },
      fillText: () => {},
    }
    const canvas = {
      width: 0, height: 0,
      getContext: () => ctx,
      toBlob(cb: (b: Blob | null) => void) {
        const snapshot = `${this.width}x${this.height}:${fills}`
        fills = 0
        // 編碼在背景完成，順序不保證：故意讓偶數張晚一點回來
        setTimeout(() => cb(new Blob([snapshot], { type: 'image/png' })), snapshot.length % 2 ? 0 : 5)
      },
    }
    return canvas
  }

  it('每張照計畫的大小畫，完成順序打亂也照原本的順序進 ZIP', async () => {
    const real = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? fakeCanvas() : real(tag))) as typeof document.createElement)
    const list = items(9).map(i => ({ ...i, name: i.name.replace('.svg', '.png') }))
    const files = await unzip(await exportZip(list, { ...qr, format: 'png', qrSize: 600 }))
    expect(files.map(f => f.name)).toEqual(list.map(i => i.name))
    for (const f of files) expect(new TextDecoder().decode(f.data)).toMatch(/^600x600:\d+$/)
  })

  /** 照順序決定每一次畫好的圖還在不在 */
  function losing(lost: boolean[]) {
    const real = document.createElement.bind(document)
    let shots = 0
    let canvases = 0
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag !== 'canvas') return real(tag)
      canvases++
      const canvas = fakeCanvas()
      let gone = false
      const ctx = { ...canvas.getContext(), getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(gone ? 0 : 255) }) }
      return Object.assign(canvas, {
        getContext: () => ctx,
        toBlob(cb: (b: Blob | null) => void) { gone = lost[shots++] ?? false; const s = gone ? '空的' : '有圖'; setTimeout(() => cb(new Blob([s])), 0) },
      })
    }) as typeof document.createElement)
    return { shots: () => shots, canvases: () => canvases }
  }

  it('有一張剛畫好就不見了：換一張 canvas 重畫，ZIP 裡沒有空白的圖', async () => {
    const made = losing([false, false, true])
    const files = await unzip(await exportZip(items(5), { ...qr, format: 'png' }))
    expect(files.map(f => new TextDecoder().decode(f.data))).toEqual(Array(5).fill('有圖'))
    expect([made.shots(), made.canvases()]).toEqual([6, 2])
  })

  it('重畫還是空的：整包停下來說明，不給 ZIP', async () => {
    losing([false, true, true])
    await expect(exportZip(items(5), { ...qr, format: 'png' })).rejects.toThrow(/沒有畫出圖片/)
  })

  /** 編碼什麼時候回來由測試決定：shots 是每一次 toBlob 的回呼，lost 是那一次之後畫布還在不在 */
  function manual(lost: boolean[]) {
    const real = document.createElement.bind(document)
    const shots: ((b: Blob | null) => void)[] = []
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag !== 'canvas') return real(tag)
      let gone = false
      const ctx = { ...fakeCanvas().getContext(), getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(gone ? 0 : 255) }) }
      return { width: 0, height: 0, getContext: () => ctx, toBlob(cb: (b: Blob | null) => void) { gone = lost[shots.length] ?? false; shots.push(cb) } }
    }) as typeof document.createElement)
    return shots
  }
  const later = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

  it('重畫也算一個編碼的名額：前四次都還沒回來，不開始第五次', async () => {
    const shots = manual([false, false, false, true])
    vi.useFakeTimers()
    const run = exportZip(items(4), { ...qr, format: 'png' })
    await vi.advanceTimersByTimeAsync(REDRAW_WAIT_MS * 3) // 重畫的時間早就到了，還是要等名額
    vi.useRealTimers()
    expect(shots).toHaveLength(4)
    shots[0]!(new Blob(['1']))
    await vi.waitFor(() => expect(shots).toHaveLength(5))
    for (const cb of shots.slice(1)) cb(new Blob(['x']))
    expect((await unzip(await run)).map(f => new TextDecoder().decode(f.data))).toEqual(['1', 'x', 'x', 'x'])
  })

  it('等重畫的時候前面的圖編碼失敗：馬上停下來說明，不再往下畫', async () => {
    const shots = manual([false, true])
    const run = exportZip(items(3), { ...qr, format: 'png' })
    run.catch(() => {})
    await later(20)
    expect(shots).toHaveLength(2)
    shots[0]!(null)
    await expect(run).rejects.toSatisfy((e: unknown) => e instanceof BatchExportError && /沒有畫出圖片/.test(e.message))
    await later(250)
    expect(shots).toHaveLength(2)
  })

  it('瀏覽器不能畫圖時請使用者改下載 SVG', async () => {
    const real = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? { getContext: () => null } : real(tag))) as typeof document.createElement)
    await expect(exportZip(items(1), { ...qr, format: 'png' })).rejects.toThrow(/SVG/)
  })

  it('toBlob 拿不到圖（記憶體不足）時丟出看得懂的錯誤', async () => {
    const real = document.createElement.bind(document)
    const canvas = { ...fakeCanvas(), toBlob: (cb: (b: Blob | null) => void) => setTimeout(() => cb(null), 0) }
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? canvas : real(tag))) as typeof document.createElement)
    await expect(exportZip(items(6), { ...qr, format: 'png' })).rejects.toThrow(/記憶體不足/)
  })

  it('讀 PNG 內容失敗（記憶體不足）時一樣丟出看得懂的錯誤，不會一直等下去', async () => {
    const real = document.createElement.bind(document)
    const failing = { arrayBuffer: () => Promise.reject(new DOMException('out of memory', 'NotReadableError')) } as unknown as Blob
    const canvas = { ...fakeCanvas(), toBlob: (cb: (b: Blob | null) => void) => setTimeout(() => cb(failing), 0) }
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? canvas : real(tag))) as typeof document.createElement)
    for (const n of [1, 6]) {
      await expect(exportZip(items(n), { ...qr, format: 'png' })).rejects.toSatisfy(
        (e: unknown) => e instanceof BatchExportError && /記憶體不足/.test(e.message),
      )
    }
  })

  it('瀏覽器遲遲不交回 PNG 時，取消照樣馬上停', async () => {
    const real = document.createElement.bind(document)
    const canvas = { ...fakeCanvas(), toBlob: () => {} }
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? canvas : real(tag))) as typeof document.createElement)
    for (const n of [2, 9]) {
      const controller = new AbortController()
      const run = exportZip(items(n), { ...qr, format: 'png', signal: controller.signal })
      setTimeout(() => controller.abort(), 10)
      await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    }
  })
})
