import { encodeMailto, type EmailInputData } from './mailto'

export type { EmailInputData }

/** 收件者不是一個完整的 Email，或內容放不進 mailto，就回空字串 */
export function buildEmail(data: EmailInputData): string {
  return encodeMailto(data) ?? ''
}
