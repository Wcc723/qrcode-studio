// 此檔由共用頂列正本同步（版本 1.0.0），不要在這裡改。
// pocketool-header-data.mjs 的型別（給 TypeScript 的站；實作與註解在 .mjs）。
import type { PocketoolFooterLocale, PocketoolFooterModel, PocketoolSiteKey, PocketoolTextLocale } from '../pocketool-footer/pocketool-footer-data.mjs'

export type PocketoolHeaderSiteKey = Exclude<PocketoolSiteKey, 'pocket-tool-blog' | 'pocket-time'>

export declare const POCKETOOL_HEADER_VERSION: string
export declare const POCKETOOL_SHELL_SITES: readonly PocketoolSiteKey[]
export declare const POCKETOOL_HEADER_SITES: readonly PocketoolHeaderSiteKey[]
export declare const POCKETOOL_TOOLS_LINK: Readonly<Partial<Record<PocketoolFooterLocale, string>> & { 'zh-Hant': string }>
export declare const POCKETOOL_HEADER_COPY: Readonly<Record<PocketoolTextLocale, { nav: string; tools: string; about: string }>>

export interface PocketoolHeaderLink {
  key: 'tools' | 'about'
  label: string
  href: string
  /** 連結目標的語言跟頁面語系不同時才有 */
  hreflang: string | undefined
}
export interface PocketoolHeaderModel {
  version: string
  /** 只有簡中頁是 zh-Hant */
  lang: 'zh-Hant' | undefined
  label: string
  brand: PocketoolFooterModel['brand']
  links: PocketoolHeaderLink[]
}
export declare function pocketoolHeaderModel(site: PocketoolSiteKey | string, locale: PocketoolFooterLocale | string): PocketoolHeaderModel
