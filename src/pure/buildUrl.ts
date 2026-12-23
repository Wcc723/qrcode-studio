import { checkWebUrl } from './webUrl'

export interface UrlInputData { url: string }

/** 不是打得開的 http／https 網址就回空字串；原因由 checkWebUrl 給 */
export function buildUrl({ url }: UrlInputData): string {
  const result = checkWebUrl(url)
  return result.status === 'ok' ? result.url : ''
}
