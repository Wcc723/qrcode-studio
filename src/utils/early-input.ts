/**
 * 程式接手頁面之前，使用者已經打的字、選的檔。
 *
 * 頁面是預先產生的 HTML，網路慢時欄位看得到、也能打字，但程式還沒開始聽。接手時 v-model 會用空的初始值蓋掉框裡的字；
 * 選檔案的欄位檔案還在，但沒有人知道選過了。所以接手前先記下使用者動過的欄位，接手後放回去，再補送一次事件。
 *
 * 動過哪幾欄，由 index.html 最前面那一小段記在 window.__earlyFields：這支程式載好之前就要開始聽。
 * 不能看「框裡有沒有字」：重新整理、按上一頁、重開關掉的分頁時，有的瀏覽器會把舊的內容（例如 WiFi 密碼）填回框裡，
 * 隱私頁寫的是重新整理就清空，那些照舊清掉。
 *
 * 只處理欄位。接手前把檔案拖進頁面、按按鈕，不在這裡。
 */
import { nextTick } from 'vue'

declare global {
  interface Window {
    /** 接手前收到輸入的欄位，照動的先後排；接手後是 null，不再記 */
    __earlyFields?: Set<EventTarget | null> | null
  }
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

/** 要放回去的欄位。一組單選只算被選到的那一個，選過又改掉的不算 */
const isKept = (el: EventTarget | null): el is Field =>
  el instanceof HTMLInputElement ? el.type !== 'radio' || el.checked : el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement

/** 記下這一欄現在的內容，回傳的函式把它放回去 */
function keep(el: Field): () => void {
  if (el instanceof HTMLSelectElement) {
    const { selectedIndex } = el
    return () => { el.selectedIndex = selectedIndex }
  }
  // 檔案留在原本的欄位裡，補送事件就好（程式不能自己塞檔案進去）
  if (el.type === 'file') return () => {}
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    const { checked } = el
    return () => { el.checked = checked }
  }
  // 數字、顏色這類欄位沒有游標位置，讀了是 null
  const { value, selectionStart, selectionEnd } = el
  const focused = el.ownerDocument.activeElement === el
  return () => {
    el.value = value
    if (focused && selectionStart !== null) el.setSelectionRange(selectionStart, selectionEnd)
  }
}

/** 接手前呼叫：記下 root 裡使用者動過的欄位。回傳的函式在接手後呼叫，把內容放回去 */
export function holdEarlyInput(root: Element | null): () => Promise<void> {
  const touched = window.__earlyFields
  window.__earlyFields = null
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  // 瀏覽器填回舊內容時也可能送出 input，所以只認新打開的頁面
  const held = root && entry?.type === 'navigate'
    ? Array.from(touched ?? []).filter(isKept).filter(el => root.contains(el)).map(el => ({ el, putBack: keep(el) }))
    : []
  return async () => {
    for (const { el, putBack } of held) {
      // 照使用者動的先後放。前一欄可能讓這一欄收起來（例如改了輸出方式）
      if (!el.isConnected) continue
      putBack()
      for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }))
      // 等畫面更新完再放下一欄：外觀設定是整包一起換的，同一輪連改兩項，後一項會蓋掉前一項
      await nextTick()
    }
  }
}
