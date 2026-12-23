export type WifiEncryption = 'WPA' | 'WEP' | 'nopass'
export interface WifiInputData {
  ssid: string
  password: string
  encryption: WifiEncryption
  hidden: boolean
}

function esc(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1')
}

/** 選了要密碼的加密方式，卻沒有密碼：做出來也連不上 */
export function isWifiPasswordMissing({ password, encryption }: WifiInputData): boolean {
  return encryption !== 'nopass' && !password
}

export function buildWifi(data: WifiInputData): string {
  const { ssid, password, encryption, hidden } = data
  if (!ssid.trim() || isWifiPasswordMissing(data)) return ''
  const t = encryption
  const p = encryption === 'nopass' ? '' : esc(password)
  return `WIFI:T:${t};S:${esc(ssid)};P:${p};H:${hidden};;`
}
