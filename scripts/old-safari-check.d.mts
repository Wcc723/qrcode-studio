export function findLookbehinds(code: string): string[]
export function findMediaRanges(css: string): string[]
export function inlineScripts(html: string): string[]
export function inlineStyles(html: string): string[]
export function checkDir(root: string): {
  js: number
  css: number
  html: number
  problems: { file: string; kind: 'js' | 'css'; snippet: string }[]
}
