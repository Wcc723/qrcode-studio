/**
 * 內容來自使用者的連結（掃描器掃到的網址），不能讓統計程式看到。
 *
 * GA 會自己在 document 上聽 click 與 auxclick（中鍵），按到連往其他網站的連結就把完整網址送出去，
 * 不用網站寫任何程式。這裡在更外層的 window、捕獲階段先收到事件，標了 `data-private-link` 的連結就不再往下傳：
 * 統計程式收不到這一下，瀏覽器照常打開連結。Enter、Ctrl 或 ⌘、中鍵、長按與右鍵選單都跟一般連結一樣。
 * 下載用的 `data:`、`blob:` 連結也一起擋：GA 現在不記這種連結，但 `data:` 的網址就是整張 QR Code。
 *
 * 事件到不了連結本身，所以標了的連結上不要掛 @click。
 */
const EVENTS = ['click', 'auxclick'] as const
const PRIVATE = 'a[data-private-link],a[href^="data:"],a[href^="blob:"]'

function hide(event: Event): void {
  if (event.composedPath().some((node) => node instanceof Element && node.matches(PRIVATE))) event.stopImmediatePropagation()
}

/** main.ts 在瀏覽器啟動時呼叫一次；重複呼叫也只會掛一份 */
export function installPrivateLinks(win: Window = window): void {
  for (const type of EVENTS) win.addEventListener(type, hide, true)
}
