import { normalizePhoneNumber } from './phoneNumber'

export interface SmsInputData { number: string; message: string }

/** SMSTO 的訊息照字面放（不做 % 編碼）；號碼有問題就回空字串 */
export function buildSms({ number, message }: SmsInputData): string {
  const normalized = normalizePhoneNumber(number)
  return normalized ? `SMSTO:${normalized}:${message}` : ''
}
