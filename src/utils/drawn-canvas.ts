/**
 * 存圖之前確認圖還在。
 *
 * 瀏覽器負責畫圖的行程當掉、或被系統關掉時，已經畫好的 canvas 會變回整塊透明，網頁收不到任何通知，
 * 存出來就是一張空白的圖（WebKit 實測）。行程重開之後，新畫的一塊是好的。所以存圖一律：
 *
 * 1. 按下去才畫一塊新的，不拿畫面上放著的那一塊。
 * 2. **存完再看**那一塊是不是空的。不見的內容不會自己回來：存完還在，代表存的當下也在。
 *    先看再存的話，中間那一下不見了不會知道。
 * 3. 空的就等一下、換一塊新的再來一次；還是空就回 null，由畫面說明，不給空白的檔案。
 */

/** 畫圖的行程重開要一點時間，馬上重畫可能還是空的 */
export const REDRAW_WAIT_MS = 200

/** 一次讀幾列，免得大圖一口氣要一大塊記憶體 */
const ROWS = 64

/** 整塊都是透明的。本站的圖都有方塊或直條，透明背景的也一樣，不會整塊透明。 */
export function isBlankCanvas(canvas: HTMLCanvasElement): boolean {
  const { width, height } = canvas
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx || !width || !height) return false
    // 有底色的圖看一個點就知道；透明背景的才一段一段往下找
    if (ctx.getImageData(0, 0, 1, 1).data[3]) return false
    for (let y = 0; y < height; y += ROWS) {
      const { data } = ctx.getImageData(0, y, width, Math.min(ROWS, height - y))
      for (let i = 3; i < data.length; i += 4) if (data[i]) return false
    }
    return true
  } catch {
    // 瀏覽器不給讀像素：看不出來就照舊給，不要把好的圖擋下來
    return false
  }
}

/** 畫一塊、存成檔案內容、確認那一塊還在；空的就重畫一次。兩次都沒有就回 null。 */
export async function saveDrawn<T>(
  draw: () => HTMLCanvasElement | null | Promise<HTMLCanvasElement | null>,
  save: (canvas: HTMLCanvasElement) => T | null | Promise<T | null>,
): Promise<T | null> {
  for (let tries = 0; tries < 2; tries++) {
    if (tries) await new Promise(resolve => setTimeout(resolve, REDRAW_WAIT_MS))
    const canvas = await draw()
    const saved = canvas && await save(canvas)
    if (canvas && saved && !isBlankCanvas(canvas)) return saved
  }
  return null
}
