import { ref, watch, toValue, onMounted, onBeforeUnmount, type Ref, type MaybeRefOrGetter } from 'vue'
import type { Options as QrOptions } from 'qr-code-styling'
import type { QrStyleOptions } from '@/types'
import { exceedsQrCapacity } from '@/pure/qrCapacity'
import { toQrByteString } from '@/pure/qrByteString'
import { qrModuleCount, quietZoneGeometry, type QrGeometry } from '@/pure/qrGeometry'
import { isBlankCanvas, saveDrawn } from '@/utils/drawn-canvas'
import { saveUrl } from '@/utils/save-blob'
import { previewCopy } from '@/locales/ui'

/** 等圖畫完最多等這麼久（毫秒）。套件載入圖片（LOGO）失敗時不會通知，沒有期限的話按了會一直沒有反應 */
const DRAW_LIMIT_MS = 10_000

/** 失敗或等太久都是 null */
function inTime<T>(task: Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), DRAW_LIMIT_MS)
    task.then(resolve, () => resolve(null)).finally(() => clearTimeout(timer))
  })
}

/** 套件畫完了沒 */
async function drawn(qr: QrInstance): Promise<boolean> {
  // 套件只有這個內部的 Promise 說畫完了；哪天沒有了就改用 getRawData，它會先等畫完，只是多編碼一次
  return !!await inTime(Promise.resolve(qr._canvasDrawingPromise ?? qr.getRawData('png')).then(() => true))
}

/** 存成 data: 網址；太大或記憶體不足時瀏覽器給的是沒有內容的 `data:,`，當成沒有 */
function dataUrl(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg', quality?: number): string | null {
  const url = canvas.toDataURL(type, quality)
  return url.startsWith('data:image/') ? url : null
}

/**
 * 透明背景的圖疊到白底上，輸出 JPEG 的 data: 網址。JPEG 沒有透明，直接編碼時透明的地方會變成黑色，
 * 深色的方塊壓在黑底上就掃不出來。白底那一塊畫好又不見了就回 null；原圖還在不在由 saveDrawn 看。
 */
function jpegOnWhite(source: HTMLCanvasElement): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0)
  const url = dataUrl(canvas, 'image/jpeg', 0.92)
  return isBlankCanvas(canvas) ? null : url
}

/**
 * 下載檔的幾何：整張圖是使用者選的「圖片大小」，碼縮進四周至少 4 個模組的留白（靜區）裡。
 * 預覽框、縮圖與 PNG／SVG／JPG 三種下載都吃 mapToQrOptions，所以全部是同一份幾何。
 * 圖片太小、連 1 像素的模組都放不下時回 null（下載要擋下來）。
 */
export function qrGeometry(data: string, s: QrStyleOptions): QrGeometry | null {
  const encoded = toQrByteString(data || ' ')
  return quietZoneGeometry(s.width, qrModuleCount(encoded, s.errorCorrectionLevel))
}

export function mapToQrOptions(data: string, s: QrStyleOptions): QrOptions {
  const bg = s.bgColor === 'transparent' ? 'rgba(0,0,0,0)' : s.bgColor
  const geometry = qrGeometry(data, s)
  // 放不下時不要退回固定像素的留白：寧可畫不出來，也不輸出不合規格的圖（useQrCode 會先擋下並說明）。
  if (!geometry) throw new Error(SIZE_ERROR)
  const opts: QrOptions = {
    width: s.width,
    height: s.width,
    type: 'canvas',
    // 非 ASCII（中文、emoji）要先轉成 UTF-8 位元組字串，原因見 qrByteString.ts。
    data: toQrByteString(data || ' '),
    // qr-code-styling 的 margin 單位是像素；用模組算好的值，四周才會留足 4 個模組。
    margin: geometry.margin,
    qrOptions: { errorCorrectionLevel: s.errorCorrectionLevel },
    dotsOptions: { color: s.dotColor, type: 'square' },
    backgroundOptions: { color: bg },
  }
  if (s.useGradient) {
    opts.dotsOptions!.gradient = {
      type: s.gradientType,
      rotation: 0,
      colorStops: [
        { offset: 0, color: s.dotColor },
        { offset: 1, color: s.gradientColor },
      ],
    }
  }
  if (s.logoDataUrl) {
    opts.image = s.logoDataUrl
    opts.imageOptions = { crossOrigin: 'anonymous', margin: 4, imageSize: s.logoSize, hideBackgroundDots: true }
  }
  return opts
}

/** 複製圖片的結果，和圖畫不出來、沒有下載：GeneratorTool 記著，預覽框下的按鈕列與手機預覽列都顯示 */
export type CopyStatus = 'idle' | 'copied' | 'failed' | 'download-failed'
// 繁中的訊息（字串的正本在 src/locales/ui.ts，英文版也在那裡）
export const COPY_MESSAGES = {
  copied: previewCopy.copiedMessage,
  failed: previewCopy.copyFailed,
} as const

/** 內容超過容量時預覽框與縮圖顯示的錯誤 */
export const CAPACITY_ERROR = previewCopy.capacity

/** 圖片大小放不下內容加四周留白時的錯誤（下載會擋下來） */
export const SIZE_ERROR = previewCopy.size

type QrLib = typeof import('qr-code-styling')
type QrInstance = InstanceType<QrLib['default']>

/** 套件全頁只載一次，預覽框與縮圖共用；載入失敗就清掉，下次再試 */
let lib: Promise<QrLib> | null = null
function loadLib(): Promise<QrLib> {
  return (lib ??= import('qr-code-styling').catch((e) => { lib = null; throw e }))
}

/**
 * @param draw 畫在頁面上的形式。預設 canvas（預覽框）；手機底部預覽列的縮圖用 svg，
 *   縮成多小都清楚。兩者吃同一份 mapToQrOptions，只差這一欄，內容與外觀一模一樣。
 * @param active false 時不畫（手機預覽列收起來的時候），變動先記著，再變回 true 時補畫一次。
 *   縮圖在打字時（鍵盤開著、預覽列收著）不跟著每個字重畫，輸入才不會卡。
 *
 * 每次有變動都建一個新的 qr-code-styling，不用它的 update()：
 * - update() 把新設定併進舊設定，沒寫的欄位留著舊值，取消漸層、移除 LOGO 之後畫面與下載的圖都還是舊的。
 * - 畫圖是非同步的，畫完才去讀物件上「目前的」畫布：慢的舊圖（要等 LOGO 載入）會畫到新的那塊上，下載也可能拿到畫一半的。
 *   各建各的，每一輪只碰得到自己的畫布。
 *
 * 四件事改錯都不會有錯誤訊息，只會讓畫面或存出來的圖空白：
 * - 下載（PNG、JPG）與複製都照按下去那一刻的內容重新畫一塊，不拿預覽那一塊，存完再確認圖還在（見 drawn-canvas.ts）。
 * - qr-code-styling 的建構子會馬上畫一次，內容超過容量就丟例外。所以超過容量時不建，等內容變短再建；
 *   套件自己丟的例外也當成超過容量，下次輸入再試。
 * - 圖要自己放進容器。容器元素換掉（v-if 重建）時要把圖搬過去，否則新容器一直是空的；
 *   元件那邊也盡量讓容器一直留著（錯誤用 v-show 或另一個元素蓋上去）。
 * - 複製見 copyImage：剪貼簿要在點擊的同一個同步流程裡寫入。
 */
/** 預覽框與縮圖顯示的兩種錯誤；英文版傳 src/locales/ui.ts 的英文那一份 */
export interface QrErrorMessages { capacity: string; size: string }

export function useQrCode(
  data: Ref<string>,
  style: Ref<QrStyleOptions>,
  draw: 'canvas' | 'svg' = 'canvas',
  active: MaybeRefOrGetter<boolean> = true,
  messages: QrErrorMessages = { capacity: CAPACITY_ERROR, size: SIZE_ERROR },
) {
  const container = ref<HTMLElement | null>(null)
  const error = ref<string | null>(null)
  let Ctor: QrLib['default'] | null = null
  let instance: QrInstance | null = null
  let mounted = false
  /** 停用期間有變動還沒畫 */
  let stale = true
  const options = (): QrOptions => ({ ...mapToQrOptions(data.value, style.value), type: draw })

  async function load() {
    if (Ctor || typeof window === 'undefined') return
    Ctor = (await loadLib()).default
  }

  /** 照目前的內容與外觀畫一次。同步執行；套件載入之前只更新錯誤狀態。 */
  function update() {
    if (!toValue(active)) { stale = true; return }
    stale = false
    if (exceedsQrCapacity(data.value, style.value.errorCorrectionLevel)) {
      error.value = messages.capacity
      return
    }
    if (!qrGeometry(data.value, style.value)) {
      error.value = messages.size
      return
    }
    error.value = null
    if (!Ctor || !mounted) return
    try {
      instance = new Ctor(options())
      if (container.value) {
        container.value.replaceChildren()
        instance.append(container.value)
      }
    } catch {
      // 容量檢查之外，套件只會因為塞不下而丟例外（code length overflow）
      error.value = messages.capacity
    }
  }

  onMounted(async () => {
    mounted = true
    await load()
    if (mounted) update()
  })

  watch([data, style], () => update(), { deep: true })
  watch(() => toValue(active), (on) => { if (on && stale) update() })
  watch(container, (el) => { if (el && instance) instance.append(el) })

  onBeforeUnmount(() => { mounted = false; instance = null })

  /**
   * 預覽框那一塊放久了可能變空（見 drawn-canvas.ts）：空了就重畫。
   * 剛從背景回來時畫圖的行程可能才正要重開，重畫之後隔一下再看一次。
   */
  let recheck: ReturnType<typeof setTimeout> | undefined
  function restorePreview(again = true) {
    clearTimeout(recheck)
    if (!mounted || !instance || error.value || document.hidden) return
    const canvas = container.value?.querySelector('canvas')
    if (!canvas || !isBlankCanvas(canvas)) return
    update()
    if (again) recheck = setTimeout(() => restorePreview(false), 500)
  }
  const onReturn = () => restorePreview()
  if (draw === 'canvas') {
    onMounted(() => {
      document.addEventListener('visibilitychange', onReturn)
      window.addEventListener('pageshow', onReturn)
    })
    onBeforeUnmount(() => {
      clearTimeout(recheck)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('pageshow', onReturn)
    })
  }

  /** 照現在的內容與外觀重新畫一塊、存出來。放不下，或畫了兩次都是空的就回 null。 */
  async function saveNew<T>(save: (canvas: HTMLCanvasElement) => T | null | Promise<T | null>): Promise<T | null> {
    if (exceedsQrCapacity(data.value, style.value.errorCorrectionLevel) || !qrGeometry(data.value, style.value)) return null
    const now: QrOptions = { ...options(), type: 'canvas' } // 等待的時候內容又改了，也照按下去那一刻的
    await load()
    if (!instance) update() // 一開始沒載到套件、這次載到了：預覽也一起補上
    const saved = await saveDrawn(async () => {
      const box = document.createElement('div')
      const qr = new Ctor!(now)
      qr.append(box)
      return await drawn(qr) ? box.querySelector('canvas') : null
    }, save)
    restorePreview()
    return saved
  }

  /** 回傳有沒有下載；沒有的話由畫面說明 */
  async function download(extension: 'png' | 'svg' | 'jpeg'): Promise<boolean> {
    try {
      if (extension === 'svg') {
        await load()
        if (!instance) update()
        if (error.value || !instance) return false
        // 不用套件的 download()：LOGO 載入失敗時它會一直等，過了很久才突然下載也不對
        const svg = await inTime(instance.getRawData('svg').then(raw => (raw as Blob).text()))
        if (svg) saveUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, 'qrcode.svg')
        return !!svg
      }
      const clear = style.value.bgColor === 'transparent'
      const url = await saveNew(canvas => (extension === 'jpeg' && clear ? jpegOnWhite(canvas) : dataUrl(canvas, `image/${extension}`)))
      if (url) saveUrl(url, `qrcode.${extension}`)
      return !!url
    } catch {
      return false
    }
  }

  async function pngBlob(): Promise<Blob> {
    const png = await saveNew(canvas => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png')))
    if (!png) throw new Error('沒有畫出圖片')
    return png
  }

  /**
   * 把 PNG 寫進剪貼簿，回傳是否成功。
   *
   * iOS 上所有瀏覽器（WebKit）只在使用者這一下點擊還有效時允許寫入，中間先 await 過任何東西就會被拒絕
   * （NotAllowedError），所以 clipboard.write 在這裡同步呼叫，PNG 用 Promise 交給 ClipboardItem，畫好再填進去。
   * Chromium 與 Firefox 也吃這種寫法。呼叫端（按鈕的 click 一路到這裡）同樣不能先 await 任何東西。
   */
  function copyImage(): Promise<boolean> {
    if (typeof window === 'undefined' || error.value) return Promise.resolve(false)
    const Item = (globalThis as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (typeof Item !== 'function' || typeof clipboard?.write !== 'function') return Promise.resolve(false)
    const png = pngBlob()
    png.catch(() => {}) // 瀏覽器直接拒絕、沒來取這張圖時，不要變成未處理的 rejection
    try {
      return clipboard.write([new Item({ 'image/png': png })]).then(() => true, () => false)
    } catch {
      return Promise.resolve(false)
    }
  }

  return { container, download, copyImage, error }
}
