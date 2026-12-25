/**
 * 語系：網站上只有繁中。
 *
 * 2026-12 網址整理拿掉了英文版（/en/、/en/batch/、/en/barcode/），現在沒有任何路由帶 `meta.locale`，
 * App.vue provide 的一律是繁中。條碼與批次元件裡的英文字典、Letter 標籤紙與英寸換算（src/locales/barcode.ts、
 * src/pure/batch/ 底下各檔的 `en`）沒有拆掉：它們只在動態載入的 chunk 裡、沒有頁面會選到，留著是為了不必改動
 * 批次與標籤紙的邏輯。要恢復英文版之前先讀 docs/i18n.md。
 *
 * 元件用 useLocale() 取語系，不直接讀網址；測試掛元件時沒有 router，這裡的預設值就是繁中。
 * 文案不放 vue-i18n 的 messages：批次與標籤紙的字串只能在批次頁的 chunk 裡（不能進 entry chunk），
 * 而且要能帶型別與參數。各區的字典見 src/locales/ui.ts（全站共用的元件）與 src/pure/batch/copy.ts（批次頁）。
 */
import { inject, readonly, ref, type InjectionKey, type Ref } from 'vue'
import type { PocketoolFooterLocale } from '@/shared/pocketool-footer/pocketool-footer-data.mjs'

export type Locale = 'zh-TW' | 'en'

export const DEFAULT_LOCALE: Locale = 'zh-TW'

export const LOCALE_KEY: InjectionKey<Readonly<Ref<Locale>>> = Symbol('qrcode-studio-locale')

/** `<html lang>`、hreflang 與 JSON-LD 的 inLanguage */
export const LANG_TAG: Record<Locale, string> = { 'zh-TW': 'zh-Hant-TW', en: 'en' }

/** og:locale */
export const OG_LOCALE: Record<Locale, string> = { 'zh-TW': 'zh_TW', en: 'en_US' }

/** 口袋工具站群共用頂列與共用頁尾的語系：字、連到各站哪一個語言的版本都跟著它 */
export const FOOTER_LOCALE: Record<Locale, PocketoolFooterLocale> = { 'zh-TW': 'zh-Hant', en: 'en' }

/** 路由 meta 裡的語系；沒寫就是繁中 */
export function localeOfMeta(meta: { locale?: unknown } | undefined): Locale {
  return meta?.locale === 'en' ? 'en' : DEFAULT_LOCALE
}

const fallback = readonly(ref<Locale>(DEFAULT_LOCALE))

/** 目前的語系（App.vue provide）；沒有 provide 時（單獨掛元件的測試）是繁中 */
export function useLocale(): Readonly<Ref<Locale>> {
  return inject(LOCALE_KEY, fallback)
}

declare module 'vue-router' {
  interface RouteMeta {
    /** 沒寫就是繁中（2026-12 起沒有路由寫這個） */
    locale?: Locale
    /** 工具頁：頁尾畫署名列（src/router.ts） */
    tool?: boolean
  }
}
