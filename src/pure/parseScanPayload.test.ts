import { describe, it, expect } from 'vitest'
import { parseScanPayload, classifyUri } from './parseScanPayload'
import { buildPayload } from './index'

describe('URL scheme 判定', () => {
  it('http / https 可以直接開啟，並拆出 scheme 與 host', () => {
    expect(classifyUri('https://www.pocketool.app/qrcode-studio/')).toEqual({
      scheme: 'https', host: 'www.pocketool.app', openable: true,
      href: 'https://www.pocketool.app/qrcode-studio/',
    })
    expect(classifyUri('http://example.com/a?b=1').openable).toBe(true)
    expect(classifyUri('http://example.com/a?b=1').host).toBe('example.com')
  })

  it('scheme 大小寫不影響判定', () => {
    expect(classifyUri('HtTpS://example.com/').openable).toBe(true)
    expect(classifyUri('HtTpS://example.com/').scheme).toBe('https')
  })

  it('危險或未知 scheme 一律不可開啟，但仍看得到 scheme', () => {
    for (const [text, scheme] of [
      ['javascript:alert(1)', 'javascript'],
      ['JaVaScRiPt:alert(1)', 'javascript'],
      ['data:text/html;base64,PHNjcmlwdD4=', 'data'],
      ['file:///etc/passwd', 'file'],
      ['blob:https://example.com/abc', 'blob'],
      ['vbscript:msgbox(1)', 'vbscript'],
      ['ftp://example.com/x', 'ftp'],
      ['intent://scan/#Intent;scheme=zxing;end', 'intent'],
    ] as const) {
      const info = classifyUri(text)
      expect(info.scheme).toBe(scheme)
      expect(info.openable).toBe(false)
      expect(info.href).toBeNull()
    }
  })

  it('前後空白與大小寫不會讓 javascript: 偷偷變成可開啟', () => {
    expect(classifyUri('   javascript:alert(1)  ').openable).toBe(false)
    expect(classifyUri('\u0000javascript:alert(1)').openable).toBe(false)
  })

  it('完全沒有 host 的 http 不可開啟', () => {
    expect(classifyUri('http://').openable).toBe(false)
    expect(classifyUri('http://?a=1').openable).toBe(false)
  })

  it('host 與 href 都是正規化後的值，UI 顯示的不會和實際會開的不同', () => {
    // https:///path 依 WHATWG 規則其實是 host=path，不是「沒有 host」。
    // 讓 UI 讀 host/href 而不是原文，才不會出現「看起來像路徑、按下去卻連到別的主機」。
    const info = classifyUri('https:///path')
    expect(info.host).toBe('path')
    expect(info.href).toBe('https://path/')
    expect(classifyUri('https://EXAMPLE.com/A').host).toBe('example.com')
  })

  it('國際化網域以 punycode 顯示 host，避免同形字混淆', () => {
    const info = classifyUri('https://паypal.com/')
    expect(info.openable).toBe(true)
    expect(info.host).toMatch(/^xn--/)
  })

  it('不是 URI 的純文字沒有 scheme 也不可開啟', () => {
    expect(classifyUri('hello world')).toEqual({ scheme: null, host: null, openable: false, href: null })
    expect(classifyUri('www.example.com').openable).toBe(false)
  })
})

describe('QR payload 解析成站內產生器型別', () => {
  it('網址', () => {
    const r = parseScanPayload('https://example.com/a')
    expect(r.kind).toBe('url')
    expect(r.kind === 'url' && r.data).toEqual({ url: 'https://example.com/a' })
    expect(r.kind === 'url' && r.uri.openable).toBe(true)
  })

  it('WiFi，含跳脫字元還原', () => {
    const r = parseScanPayload('WIFI:T:WPA;S:Cafe\\;Bar;P:p\\:a\\\\ss\\,1;H:true;;')
    expect(r.kind).toBe('wifi')
    expect(r.kind === 'wifi' && r.data).toEqual({
      ssid: 'Cafe;Bar', password: 'p:a\\ss,1', encryption: 'WPA', hidden: true,
    })
  })

  it('WiFi 無密碼網路', () => {
    const r = parseScanPayload('WIFI:T:nopass;S:Guest;P:;H:false;;')
    expect(r.kind === 'wifi' && r.data).toEqual({
      ssid: 'Guest', password: '', encryption: 'nopass', hidden: false,
    })
  })

  it('WiFi 缺 SSID 時當純文字處理，不產出半殘的表單資料', () => {
    expect(parseScanPayload('WIFI:T:WPA;P:secret;;').kind).toBe('text')
  })

  it('vCard', () => {
    const vcard = [
      'BEGIN:VCARD', 'VERSION:3.0', 'N:陳;小明;;;', 'FN:小明 陳',
      'ORG:口袋工具', 'TITLE:工程師', 'TEL:0912345678', 'EMAIL:a@b.co',
      'ADR:;;台北市中正區;;;;', 'URL:https://example.com', 'END:VCARD',
    ].join('\r\n')
    const r = parseScanPayload(vcard)
    expect(r.kind).toBe('vcard')
    expect(r.kind === 'vcard' && r.data).toEqual({
      firstName: '小明', lastName: '陳', phone: '0912345678', email: 'a@b.co',
      org: '口袋工具', title: '工程師', address: '台北市中正區', website: 'https://example.com',
    })
  })

  it('Email（mailto，含編碼過的主旨與內文）', () => {
    const r = parseScanPayload('mailto:a@b.co?subject=%E4%B8%BB%E6%97%A8&body=hi%20there')
    expect(r.kind).toBe('email')
    expect(r.kind === 'email' && r.data).toEqual({ to: 'a@b.co', subject: '主旨', body: 'hi there' })
  })

  it('Email 的 plus address：+ 是收件者的一部分，不是空白', () => {
    // `+` 代表空白是網頁表單的慣例，mailto 不適用；
    // 把 casper+news@example.com 讀成 casper news@example.com 會直接寄不出去。
    const r = parseScanPayload('mailto:casper+news@example.com')
    expect(r.kind === 'email' && r.data?.to).toBe('casper+news@example.com')
  })

  it('plus address 帶主旨時，主旨裡的 + 也照字面（RFC 6068：空白是 %20，+ 就是 +）', () => {
    const r = parseScanPayload('mailto:casper+news@example.com?subject=a+b')
    expect(r.kind === 'email' && r.data).toEqual({
      to: 'casper+news@example.com', subject: 'a+b', body: '',
    })
  })

  it('Email（MATMSG 格式）', () => {
    const r = parseScanPayload('MATMSG:TO:a@b.co;SUB:hello;BODY:world;;')
    expect(r.kind === 'email' && r.data).toEqual({ to: 'a@b.co', subject: 'hello', body: 'world' })
  })

  it('電話', () => {
    const r = parseScanPayload('tel:+886912345678')
    expect(r.kind).toBe('phone')
    expect(r.kind === 'phone' && r.data).toEqual({ number: '+886912345678' })
  })

  it('簡訊（SMSTO）：第二個冒號之後都是訊息', () => {
    const a = parseScanPayload('SMSTO:0912345678:晚點見:記得帶傘')
    expect(a.kind === 'sms' && a.data).toEqual({ number: '0912345678', message: '晚點見:記得帶傘' })
  })

  it('其他一律當純文字，不臆測型別', () => {
    for (const text of ['hello world', '', 'javascript:alert(1)', 'ftp://example.com/x', 'BEGIN:VCALENDAR']) {
      const r = parseScanPayload(text)
      expect(r.kind).toBe('text')
      expect(r.kind === 'text' && r.data).toEqual({ text })
    }
  })

  it('危險 scheme 落到純文字時仍帶得出 scheme 供 UI 說明', () => {
    const r = parseScanPayload('javascript:alert(1)')
    expect(r.uri.scheme).toBe('javascript')
    expect(r.uri.openable).toBe(false)
  })
})

/**
 * 認得出類型，但本站表單放不進去：類型照標、原文照顯示，`data` 是 null，不能拿去重新產生。
 * 期望值都是手寫的，不從 builder 推回來。
 */
describe('放不進本站表單的內容不交棒', () => {
  const vcard = (...body: string[]) => ['BEGIN:VCARD', 'VERSION:3.0', ...body, 'END:VCARD'].join('\r\n')

  it.each([
    // WiFi（#30）
    ['wifi', 'WIFI:T:WPA2-EAP;S:Office;E:PEAP;PH2:MSCHAPV2;I:alice;P:secret;H:false;;'],
    ['wifi', 'WIFI:T:SAE;S:Lab;P:secret;H:false;;'],
    ['wifi', 'WIFI:T:WPA2;S:Lab;P:secret;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret;R:1;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret;K:abc;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret;X:1;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:one;P:two;H:false;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;S:Lab2;P:one;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret;H:yes;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;;'],
    ['wifi', 'WIFI:T:nopass;S:Lab;P:secret;;'],
    ['wifi', 'WIFI:S:Lab;P:secret;;'],
    ['wifi', 'WIFI:T:WPA;S:"Lab";P:secret;;'],
    ['wifi', 'WIFI:T:WPA;S:La\\b;P:secret;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret\\'],
    ['wifi', 'WIFI:T:WPA;S:Lab;P:secret;;H:true;;'],
    ['wifi', 'WIFI:T:WPA;S:Lab;junk;P:secret;;'],
    ['wifi', 'WIFI:T:WPA;S:La\nb;P:secret;;'],
    // 有些手機直接找 H:、P: 這種標記，密碼裡沒跳脫的會被當成另一欄
    ['wifi', 'WIFI:T:WPA;S:Lab;P:1234H:true;;'],
    ['wifi', 'WIFI:T:WPA;S:MyP:x;P:secret;;'],
    // 電子名片（#26）
    ['vcard', vcard('N:;;;;', 'FN:口袋工具', 'ORG:口袋工具')],
    ['vcard', vcard('FN:Jane Doe', 'TEL:123')],
    ['vcard', vcard('N:Doe;Jane;;;', 'FN:')],
    ['vcard', vcard('N:Doe;Jane;;;', 'ORG;;:ACME')],
    ['vcard', vcard('N:Doe;Jane;;;', 'ORG;:ACME')],
    ['vcard', vcard('N:Doe;Jane;;;', 'URL:https://')],
    ['vcard', vcard('N:Doe;Jane;;;', 'EMAIL:casper@')],
    ['vcard', vcard('N:Doe;Jane;;;', 'TEL:abc')],
    ['vcard', vcard('N:Doe;Jane;;;', 'FN:Jane Doe', 'TEL:1', 'TEL:2')],
    ['vcard', vcard('N:Doe;Jane;;;', 'EMAIL:a@b.co', 'EMAIL:c@d.co')],
    ['vcard', vcard('N:Doe;Jane;;;', 'NOTE:hi')],
    ['vcard', vcard('N:Doe;Jane;;;', 'item1.URL:https://a.tw', 'item1.X-ABLabel:LINE')],
    ['vcard', vcard('N:Doe;Jane;;;', 'TEL;TYPE=CELL:0912')],
    ['vcard', vcard('N:Doe;Jane;Q;Dr.;', 'FN:Jane Doe')],
    ['vcard', vcard('N:Doe;Jane,Janet;;;')],
    ['vcard', vcard('N:王;小明;;;', 'FN:王小明')],
    ['vcard', vcard('N:Doe;Jane;;;', 'ADR:;;1 Main St;Taipei;;100;Taiwan')],
    ['vcard', vcard('N:Doe;Jane;;;', 'ADR:;;1 Main St\\nFloor 2;;;;')],
    ['vcard', vcard('N:Doe;Jane;;;', 'ORG:ACME;Sales')],
    ['vcard', vcard('N:Doe;Jane;;;', 'TITLE:a\\')],
    ['vcard', vcard('N:Doe;Jane;;;', 'URL:https\\://a.tw')],
    ['vcard', vcard('N:Doe;Jane;;;', 'broken line')],
    ['vcard', vcard('N;ENCODING=QUOTED-PRINTABLE:=E7=8E=8B;;;;')],
    ['vcard', vcard('N:Doe;Jane;;;').replace('3.0', '2.1')],
    ['vcard', vcard('N:Doe;Jane;;;').replace('3.0', '4.0')],
    ['vcard', vcard('N:Doe;Jane;;;').replace('\r\nEND:VCARD', '')],
    ['vcard', `${vcard('N:Doe;Jane;;;')}\r\n${vcard('N:Roe;Rick;;;')}`],
    ['vcard', vcard()],
    // Email（#27）
    ['email', 'mailto:a@b.co,c@d.co?subject=hi'],
    ['email', 'mailto:a@b.co?cc=c@d.co&subject=hi'],
    ['email', 'mailto:a@b.co?bcc=c@d.co'],
    ['email', 'mailto:a@b.co?subject=1&subject=2'],
    ['email', 'mailto:a@b.co?subject=100%'],
    ['email', 'mailto:a%zz@b.co'],
    ['email', 'mailto:a@b.co?subject=a%0D%0Ab'],
    ['email', 'mailto:a@b.co?subject=a#b'],
    ['email', 'mailto:a@b.co?subject'],
    ['email', 'mailto:a@b.co?body=Hello '],
    ['email', 'mailto:a@b.co?subject=a b'],
    ['email', 'mailto: a@b.co'],
    ['email', 'mailto:not-an-address?subject=hi'],
    ['email', 'MATMSG:TO:a@b.co;SUB:hi;BODY:x;CC:c@d.co;;'],
    ['email', 'MATMSG:TO:a@b.co;TO:c@d.co;SUB:hi;BODY:x;;'],
    ['email', 'MATMSG:TO:a@b.co;SUB:hi;BODY:x'],
    // 電話（#29）
    ['phone', 'tel:+886212345678;ext=123'],
    ['phone', 'tel:1234;phone-context=+886'],
    ['phone', 'tel:+886212345678;isub=1;isub=2'],
    ['phone', 'tel:02-1234-5678,123'],
    ['phone', 'tel:%2B886912345678'],
    ['phone', 'tel:0912%zz'],
    ['phone', 'tel:*67'],
    ['phone', 'tel:０９１２'],
    ['phone', 'tel:+886(0)912345678'],
    ['phone', 'tel:+8860912345678'],
    ['phone', 'tel:09123456780933123456'],
    // 簡訊（#28）：sms: 跟本站產生的 SMSTO 是兩種格式，不替使用者改寫
    ['sms', 'sms:+15550100101,+15550100102?body=JOIN&foo=bar'],
    ['sms', 'sms:0912345678?body=a&body=b'],
    ['sms', 'sms:0912345678?body=100%'],
    ['sms', 'sms:0912345678?body=hi'],
    ['sms', 'sms:0912345678'],
    ['sms', 'SMSTO:hello:JOIN'],
    ['sms', 'SMSTO:+1,+2:JOIN'],
    ['sms', 'SMSTO:+886 (0)912345678:JOIN'],
    // 網址（#31）
    ['url', 'https://user:pass@example.com/'],
    ['url', 'https://example.com/?d=50%'],
    ['url', 'https:///path'],
    ['url', 'http://'],
    ['url', 'https://example.com:99999/'],
    ['url', 'https://exa mple.com/'],
  ])('%s %j', (kind, text) => {
    const r = parseScanPayload(text)
    expect(r.kind).toBe(kind)
    expect(r.data).toBeNull()
  })

  it.each(['WIFI:T:WPA;P:secret;;', 'mailto:?subject=hi', 'tel:', 'SMSTO::JOIN', 'MATMSG:SUB:hi;;'])(
    '少了最重要的那一欄，類型當純文字，也不交棒：%s', (text) => {
      const r = parseScanPayload(text)
      expect(r.kind).toBe('text')
      expect(r.data).toBeNull()
    })

  it.each(['WIFI:T:;S:;P:;;', 'WIFI: S:;P:12345678;;', 'wifi:t:WPA;p:12345678;;', 'WIFI:P:12345678', 'MATMSG:to:;sub:hi;;', 'MATMSG:BODY:hi'])(
    '有這種格式的欄位、只是少了最重要的那一欄，照舊不交棒：%s', (text) => {
      expect(parseScanPayload(text)).toMatchObject({ kind: 'text', data: null })
    })

  it.each([
    'WiFi: Cafe123 / 密碼: 88888888', 'WiFi：Cafe123', 'WiFi: Cafe123', 'Wifi:Cafe123\n密碼:88888888', 'WiFi: 帳號:guest;密碼:1234',
    'WiFi: Cafe123；密碼：88888888', 'WiFi: cafe_5G, password: 1234', 'WiFi:\nName: Cafe\nPassword: 1234',
    'WIFI: 巷口咖啡 密碼 88888888', 'WIFI:巷口咖啡 密碼:88888888', 'WiFi:請洽櫃台',
  ])('只是用 WiFi: 開頭、人寫的一般文字：當一般文字交棒，一字不改：%j', (text) => {
    const r = parseScanPayload(text)
    expect(r).toMatchObject({ kind: 'text', data: { text } })
    expect(r.kind === 'text' && r.data && buildPayload('text', r.data)).toBe(text)
  })
})

describe('寫壞的 WIFI:、MATMSG: 碼不能當成一般文字：再做一張還是壞的，而且沒有提醒', () => {
  it.each([
    // 只有開頭、寫到一半
    'WIFI:', 'WIFI: ', 'WIFI:;;', 'WIFI:T', 'MATMSG:', 'MATMSG:TO',
    // 欄名寫全名、沒有欄名、寫成別的格式
    'WIFI:SSID:Home;PASS:12345678;;', 'WIFI:TYPE:WPA2;SSID:咖啡;KEY:12345678;HIDDEN:false', 'WIFI:SSID:CafeP:12345678;;', 'WIFI:Home;12345678;;', 'WIFI:Cafe123;;',
    'WIFI:S=Home;T=WPA;P=12345678;;', 'WIFI:ssid=Home&password=12345678', 'WIFI:{"ssid":"Home","password":"12345678"}', 'WIFI:"T":"WPA","S":"Home"',
    'WIFI:T%3AWPA%3BS%3AHome%3B%3B', 'MATMSG:a@b.com;Hi;Yo;;', 'MATMSG:EMAIL:a@b.com;SUBJECT:Hi',
    // 分號跑到前面、全形標點、多了跳脫、夾著看不見的字
    'WIFI:;T:WPA;S:Home;P:12345678;;', 'WIFI:;P:12345678;;', 'MATMSG:;SUB:hi;;', 'WIFI:T：WPA；S：Home；P：12345678；；', 'WIFI:T：WPA，S：Home，P：12345678',
    'WIFI:S\\:Home\\;T\\:WPA\\;P\\:12345678', 'WIFI:\u200bT:WPA,\u200bS:Home',
    // 沒有分號、換了分隔字，或名稱是中文
    'WIFI: TYPE:WPA, SSID:Office, PASS:abcd1234', 'WIFI:TYPE:WPA|SSID:咖啡館|PASS:abcd1234', 'WIFI:WPA,咖啡館,abcd1234', 'WIFI:咖啡館,P:abcd1234',
    'WIFI: 咖啡館,abcd1234', 'WIFI:密碼:12345678', 'WiFi: Password: 12345678', 'WIFI:名稱:Office;密碼:abcd1234',
    'WIFI:\n  ssid: Office\n  password: abcd1234', 'WIFI:<ssid>咖啡館</ssid><key>abcd1234</key>', 'WIFI:SSID→咖啡館,PASS→abcd1234', 'WIFI: Office,abcd1234',
    // 欄名是中文或長得像英文的字母
    'WIFI:加密:WPA;名稱:Office;密碼:abcd1234', 'WIFI:名稱:Office;密碼:abcd1234;;', 'WIFI:\u0405:Office;\u0420:abcd1234', 'WIFI:【S】:Office;【P】:abcd1234',
    // 程式沒帶到值、包了兩層
    'WIFI: null', 'WiFi: undefined', 'WIFI: ${ssid}', 'WiFi: %SSID% %PASSWORD%', 'WIFI: T%253AWPA%253BS%253AOffice', 'WIFI:WIFI:咖啡館', 'WIFI: S', 'WiFi: SSID:',
    'WiFi: $ssid 密碼: $password', 'WiFi: %s 密碼: %s', 'WiFi: YOUR_SSID / YOUR_PASSWORD', 'WiFi: None 密碼: None', 'WiFi: \\u5c0f 密碼: 88888888',
    // 名稱空著、只有設定、夾著中文的別種格式
    'WiFi: 名稱:;密碼:88888888', 'WiFi: 名稱: 密碼: 88888888', 'WiFi:\n名稱:\n密碼: 88888888', 'WiFi:  / 密碼: 88888888', 'WiFi: Network: Password: 12345678',
    'WiFi:名稱:咖啡館,密碼:88888888,隱藏:否', 'WiFi:名稱=咖啡館&密碼=88888888', 'WiFi:咖啡館|88888888|1|0', 'WiFi:name:咖啡館\npass:88888888', 'wifi://咖啡館:88888888',
    'WiFi:S小日子咖啡 P88888888', 'WiFi: SAE,Cafe123,88888888',
    // 沒有人會手寫 MATMSG: 開頭
    'MATMSG: a@b.com,Hi,Yo', 'MATMSG:收件人:a@b.com;主旨:訂位;內文:兩位', 'MATMSG: undefined',
  ])('%j', (text) => {
    expect(parseScanPayload(text)).toMatchObject({ kind: 'text', data: null })
  })
})

describe('外部來源的合法寫法讀得對', () => {
  const read = (text: string) => parseScanPayload(text).data

  it('vCard：折行、群組、跳脫、LF 換行與沒有差別的參數', () => {
    expect(read([
      'BEGIN:VCARD', 'VERSION:3.0', 'N:Doe\\;Lab;Jane;;;', 'FN:Jane Doe\\;Lab', 'ORG:Very Long Organi', ' zation\\, Inc.', 'TITLE:R\\\\D\\, PM',
      'item1.TEL;TYPE=VOICE:+886 2 1234 5678', 'EMAIL;TYPE=INTERNET:a@b.co', 'ADR:;;1 Main St\\, 2F;;;;', 'URL;VALUE=uri:https://exam', '\tple.com/a,b;c', 'END:VCARD', '',
    ].join('\n'))).toEqual({
      firstName: 'Jane', lastName: 'Doe;Lab', phone: '+886 2 1234 5678', email: 'a@b.co', org: 'Very Long Organization, Inc.',
      title: 'R\\D, PM', address: '1 Main St, 2F', website: 'https://example.com/a,b;c',
    })
  })

  it('vCard：引號包住的參數值不會切錯，值照樣讀得到', () => {
    expect(read('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Doe;Jane;;;\r\nORG;CHARSET="UTF-8":A:B\r\nEND:VCARD')).toMatchObject({ org: 'A:B' })
    expect(read('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Doe;Jane;;;\r\nTEL;X-A="a:b;c":123\r\nEND:VCARD')).toBeNull()
  })

  it('vCard：姓名都空、只有公司（本站自己做的公司名片）照樣帶回去', () => {
    const card = buildPayload('vcard', { firstName: '', lastName: '', phone: '', email: '', org: '口袋工具', title: '', address: '', website: '' })
    expect(read(card)).toMatchObject({ firstName: '', lastName: '', org: '口袋工具' })
  })

  it('Email：RFC 6068 的位址範例、字面 +、三種換行', () => {
    expect(read('mailto:gorby%25kremvax@example.com')).toEqual({ to: 'gorby%kremvax@example.com', subject: '', body: '' })
    expect(read('mailto:unlikely%3Faddress@example.com?blat=foop'.replace('?blat=foop', ''))).toEqual({ to: 'unlikely?address@example.com', subject: '', body: '' })
    expect(read('MAILTO:a@b.co?Subject=a+b%20c&BODY=1%0D%0A2%0A3%0D4')).toEqual({ to: 'a@b.co', subject: 'a+b c', body: '1\n2\n3\n4' })
  })

  it('Email：讀進來再做一張，換行一律是 %0D%0A', () => {
    const r = parseScanPayload('mailto:infobot@example.com?body=send%20current-issue%0D%0Asend%20index')
    expect(r.kind === 'email' && r.data && buildPayload('email', r.data)).toBe('mailto:infobot@example.com?body=send%20current-issue%0D%0Asend%20index')
  })

  it('欄位標記只看自己那種格式的：WiFi 密碼裡的 BODY:、信件主旨的 RE: 都是普通文字', () => {
    expect(parseScanPayload('WIFI:T:WPA;S:Lab;P:passwordBODY:2026;;').data).toMatchObject({ password: 'passwordBODY:2026' })
    expect(parseScanPayload('MATMSG:TO:a@b.co;SUB:RE: Meeting;BODY:Hello;;').data).toEqual({ to: 'a@b.co', subject: 'RE: Meeting', body: 'Hello' })
    expect(parseScanPayload('MATMSG:TO:a@b.co;SUB:hi;BODY:SUB:x;;').data).toBeNull()
  })

  it('WiFi：省略 T 是開放網路，沒跳脫的冒號與逗號照字面', () => {
    expect(read('WIFI:S:Guest;;')).toEqual({ ssid: 'Guest', password: '', encryption: 'nopass', hidden: false })
    expect(read('WIFI:S:咖啡😀;T:WPA;P:a:b,c;H:true;;')).toEqual({ ssid: '咖啡😀', password: 'a:b,c', encryption: 'WPA', hidden: true })
    expect(read('WIFI:T:WEP;S:Old;P:\\\\\\;\\,\\:\\";;')).toEqual({ ssid: 'Old', password: '\\;,:"', encryption: 'WEP', hidden: false })
  })

  it('開頭有空白或換行時，號碼不會被切掉', () => {
    expect(read('\n tel:0912345678')).toEqual({ number: '0912345678' })
  })
})

describe('解析與既有 builder 必須可往返', () => {
  const cases = [
    ['url', { url: 'https://example.com/a?b=1#c' }],
    ['text', { text: '純文字 with : and ; and \\' }],
    ['wifi', { ssid: 'Cafe;Bar,"x"', password: 'p:a\\ss', encryption: 'WPA', hidden: true }],
    ['wifi', { ssid: 'Guest', password: '', encryption: 'nopass', hidden: false }],
    ['vcard', {
      firstName: '小明', lastName: '陳', phone: '0912345678', email: 'a@b.co',
      org: '口袋工具', title: '工程師', address: '台北市', website: 'https://example.com',
    }],
    ['email', { to: 'a@b.co', subject: '主旨 & 符號', body: '多行\n內容' }],
    ['email', { to: 'casper+news@example.com', subject: '電子報', body: '內容' }],
    ['email', { to: 'a?b@example.com', subject: 'a+b & 100%', body: '#1\n?2' }],
    ['vcard', {
      firstName: 'Jane, Q', lastName: 'Doe;Lab', phone: '02-1234-5678', email: 'a@b.co',
      org: 'A\\B; C, D', title: '工程師😀, PM', address: '臺北市信義區信義路五段七號, 三十五樓之一; 後棟（靠近捷運站二號出口）', website: 'https://example.com/a,b;c?x=1',
    }],
    ['phone', { number: '+886912345678' }],
    ['sms', { number: '0912345678', message: '訊息:內含冒號' }],
  ] as const

  for (const [kind, data] of cases) {
    it(`${kind}：build → parse → build 得到同一個 payload`, () => {
      const payload = buildPayload(kind, data as never)
      const parsed = parseScanPayload(payload)
      expect(parsed.kind).toBe(kind)
      expect(buildPayload(parsed.kind, parsed.data as never)).toBe(payload)
    })
  }
})
