/**
 * 欄位訊息什麼時候出現：停下來不打字一會兒，或離開欄位時才顯示，不會一個字打到一半就跳紅字；
 * 內容一改對就立刻收掉。下載鈕不歸這裡管：內容不對時 payload 是空的，按鈕當下就停用。
 */
import { ref, watch, onBeforeUnmount } from 'vue'

const DELAY_MS = 700

export function useFieldMessage(source: () => unknown, message: () => string | null) {
  // 從掃描器帶進來的內容不是打字打到一半，一開始就有問題的話直接說
  const shown = ref(message())
  let timer: ReturnType<typeof setTimeout> | undefined

  function flush() {
    clearTimeout(timer)
    shown.value = message()
  }

  watch(source, () => {
    const next = message()
    if (!next || shown.value) flush()
    else {
      clearTimeout(timer)
      timer = setTimeout(flush, DELAY_MS)
    }
  }, { deep: true })
  onBeforeUnmount(() => clearTimeout(timer))

  return { shown, flush }
}
