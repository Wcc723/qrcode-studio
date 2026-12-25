/**
 * 程式接手頁面之前，使用者已經打的字、選的檔。
 *
 * 頁面是預先產生的 HTML，網路慢時欄位看得到、也能打字，但程式還沒開始聽。接手時 v-model 會用空的初始值蓋掉框裡的字；
 * 選檔案的欄位檔案還在，但沒有人知道選過了。所以接手前先記下跟預設不一樣的欄位，接手後放回去，再補送一次事件。
 *
 * 瀏覽器自己填回來的不留：重新整理、按上一頁、重開關掉的分頁時，有的瀏覽器會把舊的內容（例如 WiFi 密碼）填回框裡，
 * 隱私頁寫的是重新整理就清空。
 *
 * 只處理欄位。接手前把檔案拖進頁面、按按鈕，不在這裡。
 */
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

interface EarlyField {
  el: Field
  /** 放回去，並讓程式知道 */
  restore: (el: Field) => void
}

/** 這個欄位沒有人動過時的值。顏色、拉桿的值會被瀏覽器整理過（#FFF000 變小寫、超出範圍收回來），不能直接跟屬性比 */
function untouchedValue(el: HTMLInputElement): string {
  const fresh = el.ownerDocument.createElement('input')
  for (const name of ['type', 'min', 'max', 'step', 'value']) {
    const value = el.getAttribute(name)
    if (value !== null) fresh.setAttribute(name, value)
  }
  return fresh.value
}

function send(el: Field, ...types: string[]) {
  for (const type of types) el.dispatchEvent(new Event(type, { bubbles: true }))
}

function capture(el: Field): EarlyField | null {
  if (el instanceof HTMLSelectElement) {
    const { selectedIndex } = el
    const initial = Math.max(0, Array.from(el.options).findIndex(o => o.defaultSelected))
    if (selectedIndex < 0 || selectedIndex === initial) return null
    return { el, restore: (now) => { (now as HTMLSelectElement).selectedIndex = selectedIndex; send(now, 'input', 'change') } }
  }
  if (el instanceof HTMLInputElement) {
    if (['button', 'submit', 'reset', 'image', 'hidden'].includes(el.type)) return null
    // 檔案留在原本的欄位裡，補送事件就好（程式不能自己塞檔案進去）
    if (el.type === 'file') return el.files?.length ? { el, restore: (now) => { if (now === el) send(now, 'input', 'change') } } : null
    if (el.type === 'checkbox' || el.type === 'radio') {
      const { checked } = el
      // 單選只記被選到的那一個，同一組的其他選項會自己取消
      if (checked === el.defaultChecked || (el.type === 'radio' && !checked)) return null
      return { el, restore: (now) => { (now as HTMLInputElement).checked = checked; send(now, 'input', 'change') } }
    }
    if (el.value === untouchedValue(el)) return null
  } else if (el.value === el.defaultValue) {
    return null
  }
  const { value } = el
  const focused = el.ownerDocument.activeElement === el
  // 數字、顏色這類欄位沒有游標位置，讀了是 null
  const { selectionStart, selectionEnd } = el
  return {
    el,
    restore: (now) => {
      const field = now as HTMLInputElement | HTMLTextAreaElement
      field.value = value
      if (focused && selectionStart !== null) field.setSelectionRange(selectionStart, selectionEnd)
      send(field, 'input', 'change')
    },
  }
}

/** 框裡的字是不是使用者這一次打的：這一頁是新打開的，而且已經按過鍵盤或點過頁面（舊的瀏覽器查不到後面這項，只看前面） */
function typedThisTime(): boolean {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  return entry?.type === 'navigate' && navigator.userActivation?.hasBeenActive !== false
}

/** 接手前呼叫：記下 root 裡已經動過的欄位。回傳的函式在接手後呼叫，把內容放回去 */
export function holdEarlyInput(root: ParentNode | null): () => void {
  if (!root || !typedThisTime()) return () => {}
  const held = Array.from(root.querySelectorAll<Field>('input, textarea, select')).map(capture).filter((f): f is EarlyField => f !== null)
  return () => {
    for (const { el, restore } of held) {
      // 整個重畫的頁面（沒有接手原本的 HTML）欄位是新的，用 id 找
      const now = el.isConnected ? el : el.id ? el.ownerDocument.getElementById(el.id) : null
      if (now && now.tagName === el.tagName && (now as Field).type === el.type) restore(now as Field)
    }
  }
}
