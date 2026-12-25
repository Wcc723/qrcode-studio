import { normalizePhoneNumber } from './phoneNumber'

export interface PhoneInputData { number: string }

/** 號碼有問題就回空字串，不產生掃了打不出去的 QR Code */
export function buildPhone({ number }: PhoneInputData): string {
  const normalized = normalizePhoneNumber(number)
  return normalized ? `tel:${normalized}` : ''
}
