/**
 * 從貼上的表格判斷：第一列是不是欄名、哪一欄要做成碼（內容欄）、哪一欄當檔名。純函式，不碰 DOM。
 *
 * 選錯欄不會有錯誤訊息，只會整批印出內容不對的碼，所以：
 * - 先看值、再看欄名：真的是網址的那一欄最優先（欄名寫「網址」但裡面不是網址的不算）
 * - 沒有網址欄時選像編號的那一欄（條碼、財產編號、貨號、學號、SKU…）
 * - 不是比哪一欄分數高就選哪一欄：旁邊還有別欄也可能是編號（學號旁邊有座位、財編旁邊有儲位），就是分不出來
 * - 分不出來就回 -1，由畫面請使用者自己選，不默默選一欄
 * 常見表格的對照在 test/fixtures/batch/tables.json，改規則時 columns.test.ts 要綠。
 */
import { isBlankRow } from './table'
import { gtinCheckDigit } from '../validateBarcode'

/* ======================================================================
 * 一格是什麼
 * ==================================================================== */

export type CellKind =
  | 'blank'
  /** 「待補」「無」「N/A」「-」：還沒填的格子 */
  | 'placeholder'
  /** 是、否、Y、N */
  | 'flag'
  /** 網址（含沒寫 https:// 的 www.…、forms.gle/…），以及 WIFI:、mailto: 這類本來就是要做成碼的內容 */
  | 'link'
  /** 編號、條碼 */
  | 'code'
  /** 數量、金額、百分比、帶單位的數字；五位以內的整數也算，要靠欄名才知道是不是編號 */
  | 'number'
  | 'date'
  /** 電話、Email、IP 位址 */
  | 'contact'
  /** 名稱、說明 */
  | 'text'

/** 沒寫 https:// 又沒有路徑的網域，只認常見的結尾：image.jpg、v1.2 不能當成網址 */
const TLD = 'com|net|org|edu|gov|int|info|biz|io|co|me|cc|tw|jp|kr|cn|hk|sg|my|us|uk|ca|au|nz|de|fr|eu|app|dev|page|site|online|shop|store|link|xyz|asia|tv|ai|ly|gl|gle|ee|be|to|gg|la|im|id|museum|club|cafe'
const LINK = /^https?:\/\/[^\s/]\S*$/i
const LINK_BARE_PATH = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?[/?#]\S*$/i
const LINK_BARE = new RegExp(`^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLD})$`, 'i')
const LINK_WWW = /^www\.[^\s.]+\.\S+$/i
const PAYLOAD = /^(?:mailto:|tel:|sms:|smsto:|geo:|wifi:|matmsg:|mecard:|begin:v(?:card|event|calendar)|[a-z][a-z0-9+.-]*:\/\/\S)/i

const PLACEHOLDER = /^(?:[-–—_/.?？~～]+|無|沒有|待補|待填|待定|待確認|待建立|未填|未定|未提供|尚未\S{0,6}|n\/?a|tbd|tba|tbc|none|null|nil|pending|to come|coming soon|#n\/a|#ref!)$/i
const FLAG = /^(?:y|n|yes|no|true|false|v|x|ok|是|否|有|已|未|[\u2713\u2714\u2717○●◯])$/i

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?'
const DATE = new RegExp([
  // 2026/12/25、114.03.15、98/3/5；01-02-03 是儲位、料號常見的寫法，兩碼的年份只認斜線
  '^(?:民國)?(?:\\d{3,4}[/.-](?:0?[1-9]|1[0-2])[/.-]|\\d{2}/(?:0?[1-9]|1[0-2])/)(?:0?[1-9]|[12]\\d|3[01])(?:\\s.*|\\(.*)?$',
  '^(?:0?[1-9]|1[0-2]|[12]\\d|3[01])/(?:0?[1-9]|[12]\\d|3[01])(?:/\\d{2,4})?(?:\\s.*|\\(.*)?$', // 12/25、12/25/2026
  '^(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\\d|3[01])-\\d{4}$', // 12-25-2026
  '^(?:民國)?\\d{2,4}年(?:\\d{1,2}月(?:\\d{1,2}日?)?)?.*$', '^\\d{1,2}月\\d{1,2}日.*$',
  `^${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{2,4})?(?:\\s.*)?$`, `^\\d{1,2}[\\s-]${MONTH}(?:[\\s-]\\d{2,4})?$`, `^${MONTH}[\\s-]\\d{2,4}$`,
  '^\\d{1,2}:\\d{2}(?::\\d{2})?\\s*(?:am|pm)?(?:\\s*[-–~～至到]\\s*.*)?$', '^\\d{1,2}\\s*(?:am|pm)$',
].join('|'), 'i')

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/
const PHONE = /^(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)|\d{2,4})(?:[\s-]?\d{3,4}){1,3}(?:\s*(?:#|ext\.?|轉|分機)\s*\d+)?$/i

const UNIT = 'cm|mm|m|km|kg|g|mg|lbs?|oz|ml|l|gb|tb|mb|w|kw|v|a|hz|ghz|in|ft|inch|inches|pcs?|ea|hrs?|mins?|days?|years?|yrs?|元|個|台|臺|件|張|本|支|組|盒|箱|包|瓶|人|名|次|年|月|天|日|小時|分鐘|公分|公尺|公斤|公克|公升|毫升|吋|坪|樓|折|歲|份|雙|條|罐|袋'
const NUMBER = new RegExp(`^[-+]?(?:nt\\$?|us\\$?|\\$|€|£|¥|約)?\\s*(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?\\s*(?:%|％|${UNIT})?$`, 'i')

/** 只有英數與 - _ . / : # +，而且至少一個數字 */
const CODE = /^[A-Za-z0-9\-_./:#+]+$/
/** 編號後面加註：A01（舊）、E-2.01(rev) */
const CODE_NOTE = /\s*\([^()]{1,8}\)$/
/** 銘牌上連字首一起抄的：SN 12345、No. 0021 */
/** 分段寫的：車牌 ABC 1234、會員卡 1234 5678 9012 3456、索書號 863.57 4433、序號 G8152 HD20 */
const CODE_SPACED = /^(?:[A-Z]+\d+[A-Z0-9]* [A-Z]+\d+[A-Z0-9]*|[A-Z]{1,4} \d{3,}|\d{4}(?: \d{4}){2,3}|\d{3}(?:\.\d+)? \d{3,4})$/
const CODE_PREFIXED = /^(?:s\/?n|no|id|ref|tag|lot|po)\s?[.:#]?\s?[a-z]{0,3}-?\d{3,}$/i
/** 一句話裡夾著網址 */
export const HAS_LINK = /https?:\/\/\S/i
/** 中文字開頭的編號：總務-0001、北字第1140023號、財產0012、第 3 號；攤11；「會議室301」「筆電2」是名稱，不算 */
const CODE_CJK = /^[㐀-鿿]\d{1,3}$|^第\s?[A-Za-z]{0,2}\d+\s?號$|^[㐀-鿿A-Za-z]{1,8}(?:[-_－#]\s?[A-Za-z]{0,3}\d+(?:[-_]\d+)*|0\d+|\d{4,}|(?:字)?第\s?[A-Za-z]{0,2}\d+)\s?號?$/

export function cellKind(raw: string): CellKind {
  const v = raw.normalize('NFKC').trim()
  if (!v) return 'blank'
  if (PLACEHOLDER.test(v)) return 'placeholder'
  if (LINK.test(v) || LINK_WWW.test(v) || PAYLOAD.test(v)) return 'link'
  if (EMAIL.test(v) || IPV4.test(v)) return 'contact'
  if (LINK_BARE_PATH.test(v) || LINK_BARE.test(v)) return 'link'
  if (FLAG.test(v)) return 'flag'
  if (/^\d+$/.test(v)) {
    // 09 開頭的十碼、0 開頭的市話是電話；0 開頭的其他數字（001、0012、0031400101）是編號，六位以上也是（條碼、學號）
    if (/^0[2-9]\d{7,8}$/.test(v)) return 'contact'
    return v.length >= 6 || (v.length >= 2 && v.startsWith('0')) ? 'code' : 'number'
  }
  if (DATE.test(v)) return 'date'
  if (NUMBER.test(v)) return 'number'
  if (isPhone(v)) return 'contact'
  if (CODE.test(v) && /\d/.test(v)) return 'code'
  const noted = v.replace(CODE_NOTE, '')
  if (noted !== v && CODE.test(noted) && /\d/.test(noted) && /[^\d]/.test(noted)) return 'code'
  if (CODE_PREFIXED.test(v) || CODE_SPACED.test(v)) return 'code'
  if (CODE_CJK.test(v)) return 'code'
  return 'text'
}

function isPhone(v: string): boolean {
  if (!PHONE.test(v)) return false
  const digits = v.replace(/\D/g, '').length
  // 01-02-03、978-0-201 這類編號不是電話：要有 +、括號，或 0 開頭，或美國的 555-0100、212-555-0100
  return digits >= 7 && digits <= 16 && (/^[+(0]/.test(v) || /^\d{3}[\s-]\d{4}$|^\d{3}[\s-]\d{3}[\s-]\d{4}/.test(v))
}

/** 掃出來有用的內容（網址、編號、電話…），不是一段名稱或說明 */
const isPlainWords = (kind: CellKind) => kind === 'text' || kind === 'flag' || kind === 'placeholder'

/* ======================================================================
 * 一格欄名是什麼
 * ==================================================================== */

export type HeaderRole =
  | 'file'
  /** 欄名就寫了 QR、掃描：要做成碼的內容 */
  | 'qr'
  /** 只寫「內容」「Content」 */
  | 'content'
  | 'link'
  /** 圖片、Logo 的網址 */
  | 'image'
  | 'barcode'
  /** 財產編號、學號、貨號、SKU */
  | 'id'
  /** 財編、工單、會員卡、Ticket：常常是編號，但要看值；「會員卡」底下也可能是金卡、銀卡 */
  | 'idword'
  /** 序號、批號 */
  | 'serial'
  /** 桌號、儲位、車位 */
  | 'spot'
  /** 只寫「編號」「No.」：可能是真的編號，也可能只是第幾列 */
  | 'generic'
  /** 項次：第幾列 */
  | 'index'
  /** 電話、日期、數量、價格、型號、部門代碼…：長得像編號，但不是這一列的編號 */
  | 'other'
  /** 名稱、姓名、標題 */
  | 'name'
  /** 說明、備註、位置、部門：有字，但認不出是哪一筆 */
  | 'note'
  | 'unknown'

/** 「網址（必填）」「asset_tag」「itemCode」「商品\n條碼」整理成比對用的樣子 */
function headerText(raw: string): string {
  const v = raw.normalize('NFKC').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  const bare = v.replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】/g, ' ')
  return (bare.trim() ? bare : v).replace(/[_\-.:*、,"'“”「」]+/g, ' ').replace(/\s+/g, ' ')
    // 中文字之間的空白與換行不算（「財 產 編 號」「商品\n條碼」）
    .replace(/([㐀-鿿])\s+(?=[㐀-鿿])/g, '$1').trim()
}

const H_FILE = /檔名|檔案名稱|\bfile ?name\b/
const H_IMAGE = /圖片|圖檔|照片|相片|縮圖|圖示|\b(?:image|img|photo|picture|thumbnail|logo|icon)s?\b/
const H_LINK = /網址|連結|鏈結|鏈接|網站|官網|網頁|粉專|粉絲專頁|表單|短網|\b(?:urls?|links?|hyperlinks?|href|web|web ?sites?|web ?pages?|landing ?pages?|sites?|uri|destination)\b/
const H_BARCODE = /條碼|\b(?:barcodes?|bar code|ean|gtin|upc|isbn|jan)\b/
const H_QR = /qr|二維碼|掃碼|掃描(?:後|內容|網址|連結|開啟)|\bscan to\b/
const H_CONTENT = /^(?:內容|碼的內容|文字|content|contents|text|data|payload|value)$/
const H_INDEX = /^(?:項次|項目編號|列號|排序|順序|#|row|row (?:no|number|#)|line|line (?:no|number)|item #|sort|sort order)$/
const H_GENERIC = /^(?:編號|序號|代號|代碼|編碼|號碼|流水號|id|no|num|number|code|tag|key|ref|reference|sn|s\/n)$/

/** 這些欄的值常常像編號，但不是這一列的編號 */
const H_OTHER = new RegExp([
  '電話|手機|行動|傳真|分機|聯絡方式|郵遞區號|區號|地址|住址|門牌|信箱|e ?mail|統一編號|統編|身分證|護照|密碼|驗證碼|帳號|\\btokens?\\b',
  '日期|時間|時段|年度|年份|年限|月份|期限|效期|學期|生日|數量|人數|庫存|次數|名額|價|金額|費|成本|折扣|稅|型號|規格|尺寸|大小|容量|重量|版本|色號|尺碼|顏色|樓層|經度|緯度|座標|狀態|成績|分數',
  '(?:部門|單位|處室|科室|類別|分類|種類|科目|地區|縣市|國家|保固|廠商|供應商|保管人|使用人|承辦人|負責人|借用人|經手人)(?:代碼|代號|編號|碼)?$',
  '\\b(?:phones?|mobile|cell|tel|telephone|fax|ext|extension|date|time|year|month|day|qty|quantity|count|on hand|in stock|price|cost|amount|total|subtotal|fee|rate|msrp|value|model|size|spec|version|revision|weight|colou?r|dimensions?|zip|postal|address|floor|city|state|county|country|lat|latitude|lon|lng|longitude|dept|department|category|type|status|condition|e ?mail|tax|ein|ssn|password|pin|age|score|grade|capacity|percent|percentage|duration|hours|warranty|expir\\w*|due|start|end|calibrat\\w*|inspected|inspection|purchased|acquired|assigned|reorder|sqft|sq ft|beds?|baths?|gps|coordinates|area code|cost center|vendor|supplier|manufacturer|make|notes?|remarks?)\\b',
].join('|'))
/** 有「折扣」但不是金額：折扣碼 */
const H_DISCOUNT = /^(?:折扣|優惠|促銷|折價)(?:代?碼|序號|券|券號)$/
/** 上面那些裡，本來就可能要做成碼的：帳號、統編 */
const H_ACCOUNT = /帳號|統一編號|統編|身分證|護照|驗證碼|\b(?:account|tokens?)\b/
/** 上面的字後面明確接「ID、tag」時，還是有可能是編號（End user ID、Day pass ID） */
const H_ID_SUFFIX = /\b(?:id|tag|sku|barcode)$/

const H_SERIAL = /(?:^|[^流水])序號$|機號$|批號$|車號$|車牌(?:號碼)?$|\b(?:(?:license )?plate(?: (?:no|number))?|serial|serial (?:no|number|#)|s\/n|sn|lot|lot (?:no|number)|batch|batch (?:no|number|id))\b/
const H_SPOT = /^(?:[排號列]|教室|會議室|包廂|病房|車格|停車格|座次|月台|登機門|考場|試場|貨架|層架|置物櫃|(?:座位|車位|攤位|房間|攤|站)號|gate|locker)$|(?:桌號|座號|座位|房號|床號|儲位|櫃位|櫃號|架號|車位|攤位|倉位|戶號|桌次|櫃台|床位|格位)(?:編號|代碼|號碼)?$|\b(?:table|seat|room|bin|shelf|rack|slot|locker|booth|space|spot|bay|aisle|station|lane|gate|suite|apt|plot|stall|desk)s?(?: ?(?:no|number|id|code|#|location))?$/
const H_ID = new RegExp([
  '(?:編號|代號|代碼|編碼|號碼|序號|條號)$',
  '(?:學|工|員工?|貨|料|品|票|卡|單|批|案|證|箱|件|索書|病歷|登錄|登記|晶片|庫|館藏|店|社|文|標|案|券|商品|產品|會員|志工|卷宗|門票|訂位|預約|報名|訂單|合約|檔)號$', '(?:報到|核銷|兌換|取貨|取件|入場|驗票|借書)碼$', '員編$|料件碼$|產品碼$|商品碼$|追溯碼$|溯源碼$|識別碼$',
  '\\b(?:sku|skus|vin|mpn|asn|uid|uuid|plu|callsign|badge)\\b', '\\b(?:id|tag|code|no|number|num)$', ' #$', '^(?:id|tag|no|number|code) ',
].join('|'))
const H_ID_WORD = new RegExp([
  '^(?!名單|菜單|清單|傳單|表單|簡單|符號).{0,8}(?:[編碼卡單證券號]|製令|料件|病歷|館藏|案件|標籤|機台|號碼[牌布]|單據|收據|發票|樹牌|站牌|鑰匙)$',
  '^(?:asset|ticket|booking|voucher|coupon|part|order|ref|emp|reg|claim|case|job|wo|po|invoice|tracking|policy|permit|membership|patient|chart|accession|shipment|parcel|package|container|reservation|redemption|promo|discount|box|carton|pallet|crate|kit|machine|vehicle|truck|trailer|pass)(?: (?:card|ref|pass|slip))?$',
].join('|'))
const H_NOTE = /說明|描述|備註|簡介|介紹|內容|位置|地點|場地|單位|部門|\b(?:descriptions?|desc|locations?|departments?|details?|summary|content|contents)\b/
const H_NAME = /名稱|名字|姓名|品名|書名|店名|標題|主題|品項|項目|活動|課程|單元|門市|人員|作者|講師|設備|\b(?:name|title|item|product|event|session|course|class|store|author|artist|speaker|property|subject|breed|species|owner|guest|student|employee|member|attendee)s?\b/

export function headerRole(raw: string): HeaderRole {
  const h = headerText(raw)
  if (!h) return 'unknown'
  if (H_FILE.test(h)) return 'file'
  if (H_IMAGE.test(h)) return 'image'
  if (H_QR.test(h)) return 'qr'
  if (H_CONTENT.test(h)) return 'content'
  if (H_LINK.test(h)) return 'link'
  if (H_BARCODE.test(h)) return 'barcode'
  if (H_INDEX.test(h)) return 'index'
  if (H_GENERIC.test(h)) return 'generic'
  if (H_DISCOUNT.test(h)) return 'idword'
  if (H_OTHER.test(h)) return H_ID_SUFFIX.test(h) ? 'unknown' : 'other'
  if (H_SERIAL.test(h)) return 'serial'
  if (H_SPOT.test(h)) return 'spot'
  if (H_ID.test(h)) return 'id'
  if (H_ID_WORD.test(h)) return 'idword'
  if (H_NOTE.test(h)) return 'note'
  return H_NAME.test(h) ? 'name' : 'unknown'
}

/* ======================================================================
 * 第一列是不是欄名
 * ==================================================================== */

/**
 * 一看就是欄名的字。只用來判斷第一列是不是欄名，所以只認整格。
 * 「財產編號」「商品名稱」「購置日期」這類可以帶前綴；「單位」「部門」「位置」只認整格：
 * 「總務單位」「資訊部門」也可能是資料列裡的值。
 */
const HEADER_WORDS = new RegExp(`^(?:${[
  '.{0,8}(?:編號|代號|代碼|序號|號碼|編碼|料號|品號|貨號|條碼|名稱|品名|網址|連結|日期|檔名|姓名|電話|手機|地址|時間|型號|金額|單價|售價|數量|備註|說明)',
  '卷宗號|學號|工號|員編|座號|桌號|房號|票號|卡號|單號|批號|機號|車號|病歷號|索書號|書名|班級|年級|科目|作者|講師|主講人|品項|項目|項次|內容|活動內容|商品內容|課程內容|標題|主題|活動|課程|門市|店名|分店|官網|網站|表單|google ?表單|報名表單?',
  '保管人|保管單位|使用單位|單位|部門|位置|儲位|櫃位|車位|攤位|地點|場地|價格|定價|規格|尺寸|類別|分類|狀態|信箱|公司|職稱|樓層|區域|庫存|人數|講者|qr ?code|qr ?code ?內容|qr ?碼',
  '(?:ean|gtin|upc|isbn)(?: \\d+)?|url|links?|web ?site|web ?page|landing page|sku|vin|id|no|#|name|title|code|barcode|item|asset|content|file ?name|qr|qr content|destination',
  '(?:[a-z]+ ){0,2}(?:tag|id|name|number|no|#|url|link|code|date|price|address|website|title|type)',
  'description|location|quantity|qty|price|cost|category|type|notes?|email|e mail|phone|address|city|state|zip|department|dept|room|table|seat|bin|model|serial|size|color|status|owner|assigned to|date|time|floor|building|manufacturer|brand|author|breed|species|speaker|instructor|event|course|store|employee|student|member|guest|product|row|web|vendor|badge',
].join('|')})$`, 'i')

function isHeaderWord(cell: string): boolean {
  const h = headerText(cell)
  return h.length > 0 && h.length <= 24 && cellKind(cell) !== 'link' && HEADER_WORDS.test(h)
}

/** 認得的欄名裡，也可能是一筆資料的字：通路叫「門市」「網路」「電話」，識別證的身分是「講師」「Staff」 */
const MAYBE_DATA = new RegExp(`^(?:${[
  '門市|分店|商品|活動|課程|電話|手機|信箱|官網|網站|表單|google ?表單|報名表單?|公司|單位|部門|位置|儲位|櫃位|車位|攤位|地點|場地|區域|樓層|講者|作者|講師|主講人|保管人|保管單位|使用單位',
  'web|web ?site|web ?page|landing page|item|asset|product|email|e mail|phone|address|city|state|location|department|dept|room|table|seat|bin|floor|building|store|vendor|badge|event|course|author|speaker|instructor|owner|employee|student|member|guest|notes?',
].join('|')})$`, 'i')
/** 只會是欄名的字：學號、貨號、名稱、網址 */
const isHeaderOnly = (cell: string) => isHeaderWord(cell) && !MAYBE_DATA.test(headerText(cell))

/** 欄名寫了是編號的幾種 */
const ID_ROLES: HeaderRole[] = ['id', 'idword', 'barcode', 'generic', 'serial', 'spot']

const HAN = /[㐀-鿿]/

/** 中英寫在同一格、沒有數字：「場次 Session」「藝術家（Artist）」「拿鐵 Latte」。「印表機 No.2」「A區/3F」不算 */
function isBilingual(cell: string): boolean {
  const v = cell.normalize('NFKC').trim()
  return v.length <= 48 && HAN.test(v) && /[a-z]{2}/i.test(v) && !/\d/.test(v)
}

/**
 * 「學號 Student ID」「Asset No. 財產編號」「員工編號 / Emp No.」：在中英交界切開，兩半分開認，都是認得的欄名才算。
 * clear 是至少一半只會是欄名；either 是兩半都也可能是一筆資料（「講師 Speaker」「部門 Dept.」）
 */
function bilingualHeader(cell: string): 'clear' | 'either' | null {
  if (!isBilingual(cell)) return null
  const v = cell.normalize('NFKC').replace(/\s+/g, ' ').trim()
  let best: 'either' | null = null
  for (let i = 1; i < v.length; i += 1) {
    if (HAN.test(v[i - 1]!) === HAN.test(v[i]!)) continue
    const halves = [v.slice(0, i), v.slice(i)].map(half => half.replace(/^[\s/|,、:;\-–—·・]+|[\s/|,、:;\-–—·・]+$/g, ''))
    // 「QR碼 QR Code」有好幾個交界：一半有中文、另一半只有英文的才算
    if (HAN.test(halves[0]!) === HAN.test(halves[1]!) || !halves.every(isHeaderWord)) continue
    if (halves.some(isHeaderOnly)) return 'clear'
    best = 'either'
  }
  return best
}

export interface HeaderGuess {
  /** 欄名列的索引（第一個不是空白的列，上面有大標題時是大標題底下那一列）；沒有欄名列是 -1 */
  index: number
  /**
   * 是不是有把握。index 是欄名列時，false 是從底下的值推的，畫面要寫出這一列沒有做成碼，讓人可以改；
   * index 是 -1 時，false 是第一列照樣做成碼，但也可能是欄名，畫面要問
   */
  sure: boolean
}

/** 最上面是大標題就往下找欄名那一列；不是就回原本那一列 */
function belowTitle(rows: readonly string[][], first: number): number {
  const filled = (cells: string[]) => cells.filter(c => c.trim())
  for (let i = first, seen = 0; i < rows.length && seen < 3; i += 1) {
    const cells = filled(rows[i]!)
    if (!cells.length) continue
    if (cells.length > 1) return i > first && cells.filter(isHeaderWord).length * 2 >= cells.length ? i : first
    if (cellKind(cells[0]!) === 'link') return first
    if (isHeaderWord(cells[0]!)) {
      // 只有一欄的清單：標題底下是只會當欄名的字，再下面都是編號、數字或網址。「台北、門市、A01」分不出來，全部當成資料
      if (i === first || !isHeaderOnly(cells[0]!)) return first
      const body = rows.slice(i + 1).map(filled).filter(c => c.length)
      const listed = body.filter(c => c.length === 1 && ['code', 'link', 'number', 'contact'].includes(cellKind(c[0]!))).length
      return body.length > 0 && listed / body.length >= 0.8 ? i : first
    }
    // 標題是一段字；像編號的是資料
    if (cellKind(cells[0]!) !== 'text') return first
    seen += 1
  }
  return first
}

/**
 * 第一個不是空白的列是不是欄名：
 * 1. 那一列有網址就一定是資料
 * 2. 有一格是認得的欄名（編號、名稱、網址、SKU…）。「門市、A01」底下是「網路、A02」時，A01 跟底下是同一種東西：
 *    認得的欄名只有「門市」這種也可能是資料的字，就當成資料；有「貨號」這種只會是欄名的字，就當成欄名但標明不確定
 * 3. 或某一欄底下的值八成以上是編號或網址，第一列那一格卻是沒有數字的文字（「掃描後開啟」），
 *    而且別的欄第一格看起來不像資料。「櫃號、1、2、3」這種寫了是編號、底下全是數字的也算
 * 4. 都不是，但有一格是中英並列的欄名（「學號 Student ID」），底下是「A區/3F/14」這種看不出是編號的值：見 bilingualRow
 * 最上面只有一格的大標題（「114 年度財產清冊」）底下緊接著欄名時，欄名是下面那一列，大標題不是資料。
 * 只有一列資料時不算有欄名（那一列就是唯一的一筆）。拿不準時當成資料：
 * 多做一張「欄名」在前 3 筆就看得到，少做一張看不出來。
 */
export function detectHeaderRow(rows: readonly string[][]): HeaderGuess {
  const top = rows.findIndex(cells => !isBlankRow(cells))
  if (top === -1) return { index: -1, sure: true }
  const first = belowTitle(rows, top)
  const body = rows.slice(first + 1).filter(cells => !isBlankRow(cells))
  if (body.length === 0) return { index: -1, sure: true }
  const head = rows[first]!.map(c => c.trim())
  const kinds = head.map(cellKind)
  if (kinds.includes('link') || head.some(c => HAS_LINK.test(c))) return { index: -1, sure: true }

  const bodyKinds = (column: number) => body.map(cells => cellKind(cells[column] ?? '')).filter(k => k !== 'blank' && k !== 'placeholder')
  const mostly = (list: CellKind[], ...want: CellKind[]) => list.length > 0 && list.filter(k => want.includes(k)).length / list.length >= 0.8
  /** 第一列有幾格跟底下是同一種東西 */
  const sameAsBody = (...want: CellKind[]) => kinds.filter((kind, column) => want.includes(kind) && !isHeaderWord(head[column]!) && mostly(bodyKinds(column), kind)).length
  const words = head.filter(isHeaderWord).length
  if (words) {
    const same = sameAsBody('code', 'date', 'contact')
    if (same >= words && !head.some(isHeaderOnly)) return { index: -1, sure: true }
    // 「產品、2024、2025」這種用數字當欄名的也有，所以數字只算不確定
    return { index: first, sure: !same && sameAsBody('number') < words }
  }
  const looksLikeData = sameAsBody('code', 'date', 'number', 'contact') > 0
  if (looksLikeData) return { index: -1, sure: true }
  /** 欄名寫了是編號、底下全是英文代號：「折扣碼、A、B、C」 */
  const lettersBelow = (column: number) => /[㐀-鿿]/.test(head[column]!) && ID_ROLES.includes(headerRole(head[column]!))
    && body.every(cells => /^(?:[A-Z][A-Z0-9_-]*)?$/i.test((cells[column] ?? '').trim()))
  const titled = kinds.some((kind, column) =>
    kind === 'text' && !/\d/.test(head[column]!) && !/^[A-Z]+-[A-Z-]+$/.test(head[column]!) && head[column]!.length <= 40
    && (lettersBelow(column) || mostly(bodyKinds(column), 'code', 'link', ...(ID_ROLES.includes(headerRole(head[column]!)) ? ['number' as const] : []))))
  if (titled) return { index: first, sure: false }
  const both = bilingualRow(head, body)
  return both === 'header' ? { index: first, sure: false } : { index: -1, sure: !both }
}

/**
 * 第一列是中英並列的字，是不是欄名。header 當成欄名（畫面會寫這一列沒有做成碼）、ask 照樣做成碼但要問、null 不像欄名。
 * 少做一張看不出來，所以至少兩欄都認得才替人拿掉。只有一欄一律用問的：「編號 No.」底下是「A區/3F/14」多半是欄名，
 * 「日期 Date」底下是「樓層 3F、第1站」就是一格一張的標示，光看字分不出來。
 * 「場次 Session、上午場、下午場」認不得，但第一列寫法跟底下不同，也問。
 */
function bilingualRow(head: readonly string[], body: readonly string[][]): 'header' | 'ask' | null {
  const filled = head.filter(Boolean).length
  const share = (column: number, test: (cell: string) => boolean) => {
    const below = body.map(cells => (cells[column] ?? '').trim()).filter(Boolean)
    return below.length ? below.filter(test).length / below.length : 1
  }
  const known = head.flatMap((cell, column) => { const kind = bilingualHeader(cell); return kind ? [{ kind, column }] : [] })
  if (known.length) {
    // 底下也是欄名、或也是中英並列，就可能是整份名目
    const own = known.filter(({ column }) => share(column, c => c.length <= 48 && headerRole(c) !== 'unknown') < 0.5 && share(column, isBilingual) < 0.5)
    return known.length * 2 >= filled && own.length >= 2 && own.some(({ kind }) => kind === 'clear') ? 'header' : 'ask'
  }
  const odd = head.filter((cell, column) => isBilingual(cell) && share(column, isBilingual) < 0.2).length
  return odd > 0 && odd * 2 >= filled ? 'ask' : null
}

/* ======================================================================
 * 哪一欄做成碼、哪一欄當檔名
 * ==================================================================== */

interface ColumnFacts {
  index: number
  role: HeaderRole
  /** 有填的值（不含空白與「待補」）；一個都沒有就是空欄 */
  filled: number
  /** 填了幾成 */
  filledRatio: number
  links: number
  /** 一句話裡夾著網址的格子 */
  buried: number
  /** 值多半是什麼 */
  main: CellKind
  mainRatio: number
  /** 不重複的比例 */
  unique: number
  /** 值是 1、2、3… 的流水號 */
  running: boolean
  /** 值是一樣長的四位以上整數（不含年份），而且多半不是整十（價格）：40018、40019 */
  sameLength: boolean
  /** 值是檢查碼正確的商品條碼 */
  gtin: boolean
  /** 一路遞增的數字，見 isAscending */
  ascending: boolean
  /** 欄名只有「排」「號」「列」一個字：兩欄合起來才是一個座位 */
  part: boolean
  /** 四碼以上、一樣長、不像標價的數字，不管有沒有照順序：1234、1256、1245 */
  fourPlus: boolean
  /** 全部是六碼以上的數字 */
  long: boolean
  /** 全部是三碼以下的數字，而且不是連號（連號多半是編號：501、502、503） */
  short: boolean
  /** 全部是數字，沒有別的符號 */
  plain: boolean
  /** 欄名是帳號、統編這種 */
  account: boolean
  /** 不看欄名，值有多像這一列的編號，見 idStrength */
  strength: number
  /** 沒有數字、但寫法像編號：SONY-A、xl-red */
  letterCode: boolean
  /** 每一格都是一個不含空白的英文字，看不出是編號還是名稱：SonyA、Laptop */
  oneWord: boolean
}

function isGtin(v: string): boolean {
  const d = v.replace(/[\s-]/g, '')
  return /^(?:\d{8}|\d{12,14})$/.test(d) && gtinCheckDigit(d.slice(0, -1)) === d.slice(-1)
}

/** 只有英文字母的編號：SONY-A、sony-b、XLRED；Laptop 不算 */
const isLetterCode = (v: string) => /^(?:[A-Z]{2,}|[A-Za-z0-9]+(?:[-_./][A-Za-z0-9]+)+)$/.test(v.trim())
const ONE_WORD = /^[\x21-\x7e]+$/

/** 尺寸、性別這類一兩個字母的分類，不是編號 */
const SIZE = /^(?:X{0,4}[SL]|M|F|\d?XL)$/i
/** 夠長、撞不到座位與型號的編號：TP-0001、E1023、113-A-01、7KQ2M9XD。A1、3F-01、A-01-01、D700、C3000 不算 */
function isFirmCode(v: string): boolean {
  const digits = v.replace(/\D/g, '')
  // 六碼、八碼的生日：850312、19850312
  if (/^(?:19|20)?\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(v)) return false
  return digits.length >= 5 || /[A-Z0-9]{8,}/i.test(v) || (/\d{4}/.test(v) && !/^[A-Z]{1,3}-?\d000$/i.test(v))
}

/**
 * 只看值，多像這一列的編號：
 * - 4：編號，而且夠長，不太會是座位、型號（TP-0001、1130101）
 * - 3：像編號，但也常是座位、儲位、床號、型號（A1、3F-01、A-01-01、D700）
 * - 2：一樣長的四位以上數字、連著的三位以上數字；排在第一欄的，三位以上一樣長就算
 * - 1.5：不在第一欄，但一路遞增的三位以上數字（101、108、115），或 A、B、C 依序排：旁邊有別的編號時要問，只有它自己也要問
 * - 1：排在第一欄、長短不一的數字，或只有英文字母的代號（A、B、C，TPE，SONY-A）。不在第一欄的，一樣長的代號（TPE、KHH）和也像金額的四位數也算
 * - 0.5：排在第一欄，不會自動選它，但旁邊只有 3 的時候也不能略過（1、2、3，像金額的，有重複的編號，像日期的檔號）
 * 第一欄放寬，是因為多數清單把編號放在最前面；數量、金額很少放最前面。
 */
function idStrength(values: readonly string[], kinds: readonly CellKind[], first: boolean, c: Pick<ColumnFacts, 'unique' | 'running' | 'sameLength' | 'links'>): number {
  const n = values.length
  if (!n || c.links) return 0
  const share = (test: (v: string, i: number) => boolean) => values.filter(test).length / n
  // 五筆以上可以有一筆重複（同一個人登記兩次）
  const distinct = c.unique >= 0.9 || (n >= 5 && new Set(values).size >= n - 1)
  // 只有英文字母的代號：A、TPE、SONY-A；Vue.js、Tea 不算
  const letters = (v: string) => /^(?:[A-Z]+|[A-Za-z]+(?:[-_][A-Za-z]+)+)$/.test(v) && !SIZE.test(v)
  if (kinds.includes('code') && share((v, i) => kinds[i] === 'code' || letters(v)) >= 0.8) {
    if (distinct) return share(isFirmCode) >= 0.5 ? 4 : 3
    return first && c.unique >= 0.5 && share(isFirmCode) >= 0.5 ? 0.5 : 0
  }
  if (!first) {
    if (!distinct) return 0
    if (c.sameLength || isCounting(values)) return 2
    if (isAscending(values)) return 1.5
    if (share(letters) >= 0.8) return values.every(v => /[-_]/.test(v) || (v.length >= 3 && v.length === values[0]!.length)) ? 1 : 0
    // 2001、2003、2002：可能是年份，也可能是工號；年份的欄通常會重複，都不一樣就當成可能是編號
    return values.every(v => /^[1-9]\d{3}$/.test(v)) && share(isRoundMoney) < 0.5 ? 1 : 0
  }
  if (c.running) return 0.5
  if (share(v => /^\d+$/.test(v)) >= 0.8 && kinds.every(k => k === 'number' || k === 'code')) {
    if (!distinct) return c.unique >= 0.5 && values.every(v => v.length >= 3) ? 0.5 : 0
    const length = values.map(v => v.length)
    // 1200、1350：多半是金額
    if (Math.max(...length) <= 5 && share(isRoundMoney) >= 0.5) return 0.5
    // 2019、2021、2020：多半是年份
    if (values.every(v => /^(?:19|20)\d\d$/.test(v)) && !isAscending(values)) return 0.5
    return Math.min(...length) >= 3 && new Set(length).size === 1 ? 2 : Math.max(...length) >= 3 ? 1 : 0.5
  }
  if (!distinct) return 0
  if (share(letters) >= 0.8) return 1
  return share(v => /^(?:0[2-8]\d{7,8}|\d{2,3}-\d{2}-\d{2})$/.test(v)) >= 0.8 ? 0.5 : 0
}

const isRoundMoney = (v: string) => Number(v) % 50 === 0
/** 像標價的：1299、2580、1499 */
const looksLikePrice = (values: readonly string[]) => values.filter(v => /^\d{2,5}$/.test(v) && /[0589]$/.test(v)).length / values.length >= 0.6
/** 一路遞增的數字（有三位以上的，不是整五十的金額），或依序的單一字母 */
function isAscending(values: readonly string[]): boolean {
  if (values.length < 3) return false
  if (values.every(v => /^[A-Z]$/.test(v))) return values.every((v, i) => i === 0 || v > values[i - 1]!)
  // 八筆以上可以有一筆插隊（重複登記、補登）
  const breaks = values.filter((v, i) => i > 0 && Number(v) <= Number(values[i - 1])).length
  return values.every(v => /^[1-9]\d*$/.test(v)) && breaks <= (values.length >= 8 ? 1 : 0)
    && values.some(v => v.length >= 3) && values.filter(isRoundMoney).length * 2 < values.length
}

/** 一個接一個的三位以上數字：101、102、103 */
function isCounting(values: readonly string[]): boolean {
  return values.length >= 3 && values.every((v, i) => /^[1-9]\d{2,}$/.test(v) && Number(v) === Number(values[0]) + i)
}

function columnFacts(rows: readonly string[][], headerIndex: number): ColumnFacts[] {
  const columnCount = rows.reduce((max, cells) => Math.max(max, cells.length), 0)
  const header = headerIndex >= 0 ? rows[headerIndex]! : null
  const body = rows.filter((cells, index) => index > headerIndex && !isBlankRow(cells))
  // 第一欄：前面的空欄、項次（1、2、3）不算
  let first = true
  return Array.from({ length: columnCount }, (_, index) => {
    const values: string[] = []
    const list: CellKind[] = []
    const kinds = new Map<CellKind, number>()
    for (const cells of body) {
      const value = (cells[index] ?? '').trim()
      const kind = cellKind(value)
      if (kind === 'blank' || kind === 'placeholder') continue
      values.push(value)
      list.push(kind)
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
    }
    const filled = values.length
    const [main, count] = [...kinds].sort((a, b) => b[1] - a[1])[0] ?? ['blank' as const, 0]
    const facts: ColumnFacts = {
      index, filled, main, strength: 0,
      filledRatio: body.length ? filled / body.length : 0,
      role: header ? headerRole(header[index] ?? '') : 'unknown',
      account: header !== null && H_ACCOUNT.test(headerText(header[index] ?? '')),
      links: kinds.get('link') ?? 0,
      buried: values.filter(v => HAS_LINK.test(v) && cellKind(v) !== 'link').length,
      mainRatio: filled ? count / filled : 0,
      unique: filled ? new Set(values).size / filled : 0,
      running: filled > 0 && values.every((v, i) => /^(?:0|[1-9]\d*)$/.test(v) && Number(v) === Number(values[0]) + i) && Number(values[0]) <= 1,
      sameLength: filled > 1 && values.every(v => /^(?!(?:19|20)\d\d$)[1-9]\d{3,}$/.test(v) && v.length === values[0]!.length)
        && values.filter(v => v.endsWith('0')).length * 2 <= filled,
      gtin: filled > 0 && values.filter(isGtin).length / filled >= 0.8,
      letterCode: filled > 0 && values.filter(isLetterCode).length / filled >= 0.8,
      ascending: isAscending(values),
      part: header !== null && /^[排號列]$/.test(headerText(header[index] ?? '')),
      fourPlus: filled > 0 && values.every(v => /^\d{4,}$/.test(v)) && !looksLikePrice(values),
      long: filled > 0 && values.every(v => /^\d{6,}$/.test(v)),
      short: filled > 0 && values.every(v => /^\d{1,3}$/.test(v)) && !isCounting(values),
      plain: filled > 0 && values.every(v => /^\d+$/.test(v)),
      oneWord: filled > 0 && values.every(v => ONE_WORD.test(v)),
    }
    if (facts.role === 'index') return facts
    facts.strength = idStrength(values, list, first, facts)
    if (filled && !facts.running) first = false
    return facts
  })
}

/** 多像「這一列的編號」；0 是不像 */
function idScore(c: ColumnFacts, hasHeader: boolean): number {
  if (!c.filled || c.links || c.main === 'flag') return 0
  if (!hasHeader) return c.gtin && c.unique >= 0.9 ? 5 : c.strength >= 3 ? 4 : c.strength >= 1 ? 1 : 0
  const codes = c.main === 'code' && c.mainRatio >= 0.8
  // 編號不會每列都一樣：重複太多的是部門代碼、分類這種欄
  const distinct = c.unique >= 0.9
  const machine = c.main === 'code' || c.main === 'number'
  switch (c.role) {
    case 'barcode': return machine ? 5 : 0
    case 'id': return !distinct ? 1 : machine || c.unique === 1 ? 4 : 0
    case 'idword': return c.running ? 0.5 : distinct && (machine || c.letterCode || c.plain || c.strength >= 1) ? 4 : 0
    case 'generic': return c.running ? 0.5 : distinct && (machine || c.letterCode || c.strength >= 1) ? 4 : 0
    case 'serial': return c.running ? 0.5 : distinct && machine ? 3 : 0
    case 'spot': return distinct && c.main !== 'date' ? 3 : 0
    case 'index': return 0.5
    case 'unknown':
    case 'content':
    case 'qr':
      if (c.gtin && distinct) return 5
      return c.strength >= 3 ? 2 : c.strength >= 1 ? 1 : 0
    case 'name':
    case 'note': return codes && distinct ? 2 : 0
    default: return 0
  }
}

export interface ColumnGuess {
  /** 內容欄（0 起算）；-1 是分不出來，要請使用者自己選 */
  content: number
  /** 檔名欄（0 起算）；等於內容欄時表示用內容本身當檔名，-1 表示用流水號 */
  name: number
  /** 分不出來時，同樣有可能的幾欄（可能是空的） */
  candidates: number[]
}

/** 分數最高的那幾個 */
function top<T>(list: readonly T[], score: (item: T) => number): T[] {
  const best = Math.max(0, ...list.map(score))
  return best > 0 ? list.filter(item => score(item) === best) : []
}

/**
 * 可能是這一列編號的幾欄。只有一欄、而且夠確定（sure）才會自動選；其他都要請使用者選。
 * 先看欄名（idScore），欄名看不出來或沒有欄名就看值（strength）。分數最高的那一欄旁邊還有說得通的，一起列出來：
 * 少問這一次，整批就會印成座位或型號，畫面上看不出來。
 */
function idColumns(filled: readonly ColumnFacts[], hasHeader: boolean): { ids: ColumnFacts[]; sure: boolean } {
  const score = (c: ColumnFacts) => idScore(c, hasHeader)
  const best = top(filled, c => (score(c) >= 1 ? score(c) : 0))
  const level = best.length ? score(best[0]!) : 0
  const lead = filled.find(c => !c.running && c.role !== 'index')
  const withBest = (rivals: ColumnFacts[]) => {
    const ids = filled.filter(c => best.includes(c) || rivals.includes(c))
    return { ids, sure: ids.length === 1 }
  }
  // 條碼，或檢查碼都對的
  if (level >= 5) return withBest([])
  // 欄名寫了是編號：只有第一欄是認不得的欄名、值又像編號時（工單、品名、料號）才問
  if (hasHeader && level === 4) return withBest(lead?.role === 'unknown' && lead.strength >= 2 ? [lead] : [])
  if (hasHeader && level === 3) {
    // 座位、儲位、批號：別欄有像編號的就問，第一欄連「帳號」也算
    return withBest(filled.filter(c => (c.part && best.some(b => b.part)) || (c.role === 'unknown' && c.strength >= 1.5) || (['name', 'note'].includes(c.role) && c.strength >= 3)
      || (c === lead && c.strength >= 1 && (c.role === 'unknown' || c.account))))
  }

  // 只能看值
  const worth = (c: ColumnFacts) => (!hasHeader || c.role === 'unknown' || c.role === 'content' || c.account || c.strength >= 3 ? c.strength : 0)
  const seen = filled.filter(c => !['file', 'image', 'index'].includes(c.role) && (c.role !== 'other' || (c.account && c === lead)))
  const most = Math.max(0, ...seen.map(worth))
  if (most < 1) return { ids: best, sure: best.length === 1 }
  const leading = seen[0]
  const longNumbers = seen.some(c => c.long && worth(c) === 4)
  const ids = seen.filter((c) => {
    const w = worth(c)
    if (w === most) return true
    // 旁邊是六碼以上的數字時，不連號的三碼多半是郵遞區號、分機
    if (most === 4) return w === 3 || (c.fourPlus && w >= 1) || (c.ascending && w >= 1.5 && !(longNumbers && c.short)) || (c === leading && w >= 1)
    if (most === 3) return w >= 1 || (c === leading && w > 0)
    return w >= 1
  })
  // 不在第一欄的數字，只有它一欄也要夠像才自動選；有欄名但認不得的（里程、點數…）更嚴
  const sure = ids.length === 1 && (most >= (hasHeader ? 3 : 2) || ids[0] === leading) && !ids[0]!.account
  return { ids, sure }
}

function pickContent(cols: readonly ColumnFacts[], hasHeader: boolean): { content: number; candidates: number[] } {
  const filled = cols.filter(c => c.filled > 0)
  if (!filled.length) return { content: cols.length === 1 ? 0 : -1, candidates: [] }
  if (filled.length === 1) return { content: filled[0]!.index, candidates: [] }
  const decide = (list: ColumnFacts[]) => (list.length === 1
    ? { content: list[0]!.index, candidates: [] }
    : { content: -1, candidates: list.map(c => c.index) })

  const found = idColumns(filled, hasHeader)
  let { ids } = found
  // 欄名寫編號的那欄都是字、寫名稱的那欄才是編號：欄名對調了，看值
  const named = filled.filter(c => c.role === 'name' && idScore(c, hasHeader) > 0)
  if (named.length && ids.every(c => c.role === 'id' && c.main === 'text' && !c.letterCode)) {
    // 貨號 SonyA、品名 PS5：說不準是對調還是真的貨號，兩欄都列出來
    ids = ids.some(c => c.oneWord) ? [...ids, ...named].sort((a, b) => a.index - b.index) : named
  }

  // 1. 值真的是網址：欄名寫了 QR 的 > 一般網址 > 圖片網址
  const linkCols = filled.filter(c => c.links / c.filled >= 0.5 || (c.links > 0 && (c.role === 'link' || c.role === 'qr')))
  if (linkCols.length) {
    const best = top(linkCols, c => (c.role === 'qr' ? 3 : c.role === 'image' ? 1 : 2))
    // 只有圖片網址、又另外有編號：兩個都可能
    if (best.every(c => c.role === 'image') && ids.length) return decide([...best, ...ids])
    // 欄名寫網址，值卻大多不是（同上、請洽服務台、Email）：不能當成網址欄，也不能略過它
    if (best.every(c => c.links / c.filled < 0.5)) return { content: -1, candidates: [...best, ...ids].map(c => c.index) }
    return decide(best)
  }
  // 網址夾在一句話裡，整句做成碼手機打不開：請使用者決定
  const buried = filled.filter(c => c.buried / c.filled >= 0.5)
  if (buried.length) return { content: -1, candidates: [...buried, ...ids].map(c => c.index) }

  // 2. 欄名就寫著是 QR Code 或掃描的內容
  const qr = filled.filter(c => c.role === 'qr' && c.main !== 'flag' && c.main !== 'date')
  // 「QR Code」欄寫的是「已印、未印」這種重複的字：不是內容
  if (qr.length === 1 && (qr[0]!.main !== 'text' || qr[0]!.unique >= 0.9)) return decide(qr)
  if (qr.length) return { content: -1, candidates: [] }

  // 3. 欄名只寫「內容」：另外沒有像編號的欄才算數，不然「內容」多半是說明
  const plain = filled.filter(c => c.role === 'content' && c.main !== 'number' && c.main !== 'date')
  const rest = filled.filter(c => c.role !== 'content' && c.role !== 'file' && c.role !== 'index' && !c.running)
  if (plain.length === 1 && !rest.length) return decide(plain)
  if (plain.length && ids.length && !ids.some(c => c.role === 'content')) return decide([...ids, ...plain])

  // 4. 像編號的那一欄；同樣像的有兩欄以上就請使用者選
  return ids === found.ids && !found.sure ? { content: -1, candidates: ids.map(c => c.index) } : decide(ids)
}

function pickName(cols: readonly ColumnFacts[], hasHeader: boolean, content: number): number {
  const target = cols[content]
  if (!target) return -1
  const others = cols.filter(c => c.index !== content && c.filled > 0)
  const file = others.find(c => c.role === 'file')
  if (file) return file.index
  const contentIsLink = target.links > 0
  const own = idScore(target, hasHeader)
  // 只是「可能」是編號的四位數（出版年、點數）不拿來當檔名
  const weak = (c: ColumnFacts) => !hasHeader && c.plain && c.strength <= 1 && c.index > 0
  const id = top(others.filter(c => !c.links && !weak(c)), c => idScore(c, hasHeader))[0]
  if (!contentIsLink) {
    // 內容本身就是編號：檔名用內容，跟碼對得起來。條碼那一串數字認不出是哪一件，有貨號就用貨號
    if (own >= 1 && own < 5) return content
    return id && idScore(id, hasHeader) >= 1 ? id.index : content
  }
  // 網址當檔名又長又難認：編號 > 名稱 > 桌號、序號 > 其他幾乎不重複的字 > 流水號
  if (id && idScore(id, hasHeader) >= 4) return id.index
  const words = others.filter(c => !c.links && c.main === 'text' && c.unique >= 0.9 && c.filledRatio >= 0.8)
  // 桌號這種只有數字的（吧台、1、2…）也認得出是哪一張；日期、價格、電話不行
  const rest = others.find(c => !c.links && c.role !== 'other' && ['text', 'code', 'number'].includes(c.main) && c.unique >= 0.9 && c.filledRatio >= 0.8)
  return (words.find(c => c.role === 'name') ?? id ?? words[0] ?? rest)?.index ?? -1
}

/** 猜內容欄與檔名欄，規則見檔頭。畫面上一律讓使用者用下拉選單改 */
export function guessColumns(rows: readonly string[][], headerIndex: number): ColumnGuess {
  const cols = columnFacts(rows, headerIndex)
  const { content, candidates } = pickContent(cols, headerIndex >= 0)
  return { content, candidates, name: pickName(cols, headerIndex >= 0, content) }
}

/** 內容欄定了（使用者自己選的也算）之後，檔名用哪一欄 */
export function guessNameColumn(rows: readonly string[][], headerIndex: number, content: number): number {
  return pickName(columnFacts(rows, headerIndex), headerIndex >= 0, content)
}

/** 每一欄多半是什麼；編號與數字算同一種（工號 998、1002）。換了一份清單時，用來看同一個位置還是不是同一種東西 */
export function columnKinds(rows: readonly string[][], headerIndex: number): CellKind[] {
  return columnFacts(rows, headerIndex).map(c => (c.main === 'number' ? 'code' : c.main))
}

/** 有填東西的欄數（整欄空白的不算） */
export function filledColumnCount(rows: readonly string[][], headerIndex: number): number {
  return columnFacts(rows, headerIndex).filter(c => c.filled > 0).length
}

/* ======================================================================
 * 換了一份資料，還是只改了幾個字
 * ==================================================================== */

/** 一列整理成比對用的字串；沒有那一列是空字串 */
export function rowKey(cells: readonly string[] | null | undefined): string {
  return (cells ?? []).map(c => c.trim()).join('\t').replace(/\t+$/, '')
}

/* ======================================================================
 * 要做成碼的內容看起來對不對
 * ==================================================================== */

export interface ContentReview {
  /** words：多半是名稱或說明；mixed：多半是網址或編號，但有幾筆不是；ok：沒有要提醒的 */
  level: 'ok' | 'words' | 'mixed'
  /** mixed 時多半是什麼 */
  main: 'link' | 'code'
  /** 要提醒的那幾筆在清單裡的位置（0 起算） */
  rows: number[]
}

/** header 是內容欄的欄名（沒有欄名列是 null）：欄名寫網址就逐筆看是不是網址，寫貨號就接受只有英文字母的 */
export function reviewContent(values: readonly string[], header: string | null = null): ContentReview {
  const kinds = values.map(cellKind)
  const role = header === null ? 'unknown' : headerRole(header)
  const isId = ID_ROLES.includes(role)
  const words = kinds.flatMap((kind, i) => (isPlainWords(kind) && !isLetterCode(values[i]!) && !(isId && ONE_WORD.test(values[i]!.trim())) ? [i] : []))
  const links = kinds.filter(k => k === 'link').length
  const main = links > 0 && (role === 'link' || links * 2 >= kinds.length - words.length) ? 'link' : 'code'
  // 欄名就寫網址時不說「看起來是名稱」，一律列出哪幾筆不是網址
  if (words.length && words.length * 2 >= values.length && !(role === 'link' && main === 'link')) return { level: 'words', main, rows: words }
  // 網址裡混了電話、編號，掃出來也打不開網頁
  const rows = main === 'link' ? kinds.flatMap((kind, i) => (kind === 'link' ? [] : [i])) : words
  return { level: rows.length ? 'mixed' : 'ok', main, rows }
}
