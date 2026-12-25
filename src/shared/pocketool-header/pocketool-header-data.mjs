// 此檔由共用頂列正本同步（版本 1.0.0），不要在這裡改。
// 口袋工具共用頂列的資料（契約見共用頂列文件）。
// 純函式、只相依旁邊的共用頁尾資料檔：字標、「關於」的網址與語系規則都從那裡拿，不另抄一份。
// 元件 PocketoolHeader.vue 與建置稽核 pocketool-header.audit.mjs 都讀這一份，Node 可以直接 import。
//
// 規則：
// - 只放三個連結：口袋工具字標（回首頁）、所有工具、關於。不放站與站之間的切換，也不放語系切換。
// - 連結目標跟頁尾同一套：有同語系版本就連過去，沒有就連繁中版並標 hreflang；同分頁開、不經轉址。
// - 首頁站與口袋時間本來就用口袋工具自己的頁首，不放這一條，只在頁首標 data-pocketool-header。
import { POCKETOOL_ORIGIN, POCKETOOL_SITES, POCKETOOL_TARGET_FALLBACK, pocketoolFooterModel, pocketoolFooterTextLocale } from '../pocketool-footer/pocketool-footer-data.mjs'

/** 改這個資料夾的任何一個檔都要升版：minor 是加語系、加欄位，patch 是改字或改樣式，major 是改結構或屬性 */
export const POCKETOOL_HEADER_VERSION = '1.0.0'

/** 頁首本來就是口袋工具外殼的站：不放頂列元件 */
export const POCKETOOL_SHELL_SITES = ['pocket-tool-blog', 'pocket-time']

/** 要放頂列的站（代號跟頁尾同一份） */
export const POCKETOOL_HEADER_SITES = POCKETOOL_SITES.map((s) => s.key).filter((key) => !POCKETOOL_SHELL_SITES.includes(key))

/** 「所有工具」：英文首頁上的工具區就是英文的清單，其他語言連繁中的工具清單頁 */
export const POCKETOOL_TOOLS_LINK = { 'zh-Hant': '/tools/', en: '/en/#sh-products' }

/** nav 是整條的名稱，也是字標的字。字要短：手機 320px 寬也放得下一列。日文、韓文的「關於」比頁尾短 */
export const POCKETOOL_HEADER_COPY = {
  'zh-Hant': { nav: '口袋工具', tools: '所有工具', about: '關於' },
  en: { nav: 'Pocketool', tools: 'All tools', about: 'About' },
  ja: { nav: 'Pocketool', tools: 'ツール一覧', about: '概要' },
  ko: { nav: 'Pocketool', tools: '도구 목록', about: '소개' },
}

/**
 * 算出某一站、某一語系的頂列要畫什麼。元件照這個畫，稽核照這個對。
 * 不認識的站或語系、不放頂列的站都丟錯：預渲染會在建置時失敗。
 */
export function pocketoolHeaderModel(site, locale) {
  const footer = pocketoolFooterModel(site, locale)
  if (!POCKETOOL_HEADER_SITES.includes(site)) throw new Error(`[pocketool-header] ${site} 用口袋工具自己的頁首，不放頂列`)
  const copy = POCKETOOL_HEADER_COPY[pocketoolFooterTextLocale(locale)]
  const about = footer.info.find((l) => l.key === 'about')
  const toolsLang = [locale, POCKETOOL_TARGET_FALLBACK[locale], 'zh-Hant'].find((key) => POCKETOOL_TOOLS_LINK[key])
  return {
    version: POCKETOOL_HEADER_VERSION,
    /** 只有簡中頁要標（字是繁中） */
    lang: footer.lang,
    label: copy.nav,
    brand: footer.brand,
    links: [
      { key: 'tools', label: copy.tools, href: `${POCKETOOL_ORIGIN}${POCKETOOL_TOOLS_LINK[toolsLang]}`, hreflang: toolsLang === locale ? undefined : toolsLang },
      { key: 'about', label: copy.about, href: about.href, hreflang: about.hreflang },
    ],
  }
}
