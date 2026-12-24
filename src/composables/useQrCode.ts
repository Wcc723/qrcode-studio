import { ref, watch, toValue, onMounted, onBeforeUnmount, type Ref, type MaybeRefOrGetter } from 'vue'
import type { Options as QrOptions } from 'qr-code-styling'
import type { QrStyleOptions } from '@/types'
import { exceedsQrCapacity } from '@/pure/qrCapacity'
import { toQrByteString } from '@/pure/qrByteString'
import { qrModuleCount, quietZoneGeometry, type QrGeometry } from '@/pure/qrGeometry'
import { saveBlob } from '@/utils/save-blob'
import { previewCopy } from '@/locales/ui'

/** 把帶透明的 PNG 疊到白底上，輸出 JPEG（品質 0.92，與 canvas 預設相同）。瀏覽器不支援時回 null。 */
export async function flattenToJpeg(png: Blob, background = '#ffffff'): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  const bitmap = await createImageBitmap(png)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close?.()
  return new Promise(resolve => canvas.toBlob(b => resolve(b), 'image/jpeg', 0.92))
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

/** 複製圖片的結果：GeneratorTool 記著，預覽框下的按鈕列與手機預覽列都顯示 */
export type CopyStatus = 'idle' | 'copied' | 'failed'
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
 *   各建各的，每一輪只碰得到自己的畫布；下載與複製拿到哪個物件，就等那一個畫完。
 *
 * 三件事改錯都不會有錯誤訊息，只會讓畫面空白：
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

  /** 下載或複製前：剛掛上、套件還沒載完時先載完並畫好 */
  async function ready(): Promise<QrInstance | null> {
    await load()
    if (!instance) update()
    return error.value ? null : instance
  }

  async function download(extension: 'png' | 'svg' | 'jpeg') {
    const qr = await ready()
    if (!qr) return
    // JPG 沒有透明：畫布上透明的地方編成 JPEG 會變成黑色，深色的方塊壓在黑底上就掃不出來。
    // 透明背景時先輸出 PNG、疊到白底上再轉 JPG。PNG 與 SVG 照常保留透明。
    if (extension === 'jpeg' && style.value.bgColor === 'transparent') {
      const raw = await qr.getRawData('png')
      const jpg = raw instanceof Blob ? await flattenToJpeg(raw) : null
      if (jpg) { saveBlob(jpg, 'qrcode.jpeg'); return }
    }
    qr.download({ name: 'qrcode', extension })
  }

  async function pngBlob(): Promise<Blob> {
    const qr = await ready()
    if (!qr) throw new Error('QR Code 還沒畫好')
    const raw = await qr.getRawData('png')
    if (!raw) throw new Error('沒有畫出圖片')
    // 瀏覽器裡是 Blob；Node 裡是 Buffer
    return raw instanceof Blob ? raw : new Blob([new Uint8Array(raw as unknown as Buffer)], { type: 'image/png' })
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
