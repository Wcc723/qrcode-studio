// 此檔由共用頂列正本同步（版本 1.0.0），不要在這裡改。
// pocketool-header.audit.mjs 的型別（給 TypeScript 的站；實作與註解在 .mjs）。
import type { PocketoolFooterLocale, PocketoolSiteKey } from '../pocketool-footer/pocketool-footer-data.mjs'

/** 一個預渲染 HTML 的共用頂列有沒有照契約；回傳問題清單，空陣列就是過 */
export declare function pocketoolHeaderProblems(
  html: string,
  options: { site: PocketoolSiteKey | string; locale: PocketoolFooterLocale | string },
): string[]
