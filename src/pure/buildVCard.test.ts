import { describe, it, expect } from 'vitest'
import { buildVCard } from './buildVCard'

describe('buildVCard', () => {
  it('產生 vCard 3.0', () => {
    const out = buildVCard({
      firstName: '小明', lastName: '王', phone: '0912345678',
      email: 'a@b.com', org: 'ACME', title: 'PM',
      address: '台北市', website: 'https://acme.com',
    })
    expect(out).toContain('BEGIN:VCARD')
    expect(out).toContain('VERSION:3.0')
    expect(out).toContain('N:王;小明;;;')
    expect(lines(out)).toContain('FN:王小明')
    expect(out).toContain('TEL:0912345678')
    expect(out).toContain('EMAIL:a@b.com')
    expect(out).toContain('ORG:ACME')
    expect(out).toContain('TITLE:PM')
    expect(out).toContain('URL:https://acme.com')
    expect(out).toContain('ADR:;;台北市;;;;')
    expect(out.trim().endsWith('END:VCARD')).toBe(true)
  })
  it('省略空欄位', () => {
    const out = buildVCard({ firstName: 'A', lastName: '', phone: '', email: '', org: '', title: '', address: '', website: '' })
    expect(out).toContain('FN:A')
    expect(out).not.toContain('TEL:')
    expect(out).not.toContain('ORG:')
  })
  it('完全空白回傳空字串', () => {
    expect(buildVCard({ firstName: '', lastName: '', phone: '', email: '', org: '', title: '', address: '', website: '' })).toBe('')
  })
})

const EMPTY = { firstName: '', lastName: '', phone: '', email: '', org: '', title: '', address: '', website: '' }
const lines = (payload: string) => payload.split('\r\n')

describe('通訊錄上顯示的名字（#32）', () => {
  it.each([
    ['中文', '小明', '王', '王小明'],
    ['複姓與罕用字', '𠮷', '歐陽', '歐陽𠮷'],
    ['日文', 'さくら', '佐々木', '佐々木さくら'],
    ['片假名長音', 'ユー', 'ミラー', 'ミラーユー'],
    ['韓文', '민수', '김', '김민수'],
    ['分開存的濁點', 'か\u3099く', '山田', '山田か\u3099く'],
    ['異體字選擇符', '葛\u{E0100}', '王', '王葛\u{E0100}'],
    ['只有組合用的符號，不能貼到姓上', '\u0301', '王', '\u0301 王'],
    ['英文的重音符號', 'Rene\u0301', '王', 'Rene\u0301 王'],
    ['前後多打的空白', ' 小明 ', '王 ', '王小明'],
    ['英文', 'Jane', 'Doe', 'Jane Doe'],
    ['中英混用', '小明', 'Wang', '小明 Wang'],
    ['名是英文、姓是中文', 'Amy', '王', 'Amy 王'],
    ['帶間隔號的譯名', '瑪麗·安', '居禮', '瑪麗·安 居禮'],
    ['只有名', '小明', '', '小明'],
    ['只有姓', '', '王', '王'],
  ])('%s', (_, firstName, lastName, shown) => {
    const out = lines(buildVCard({ ...EMPTY, firstName, lastName }))
    expect(out).toContain(`FN:${shown}`)
    expect(out).toContain(`N:${lastName};${firstName};;;`)
  })
})

/** 期望值照 RFC 2426 第 2.4.2、2.6、4 節手寫，不用本站的解析器推回來 */
describe('vCard 3.0 的跳脫與折行（#26）', () => {
  it('反斜線、分號、逗號與換行都跳脫，不會多切一欄、不會多出一行', () => {
    const out = buildVCard({
      ...EMPTY, firstName: 'Jane\nTEL:+123', lastName: 'Doe;Lab', org: 'A, B; C\\D', title: 'x\r\ny', address: '中正路 1 號, 2 樓; 後棟', phone: '02-1234,5',
    })
    expect(lines(out)).toEqual([
      'BEGIN:VCARD', 'VERSION:3.0',
      'N:Doe\\;Lab;Jane\\nTEL:+123;;;',
      'FN:Jane\\nTEL:+123 Doe\\;Lab',
      'ORG:A\\, B\\; C\\\\D',
      'TITLE:x\\ny',
      'TEL:02-1234\\,5',
      'ADR:;;中正路 1 號\\, 2 樓\\; 後棟;;;;',
      'END:VCARD',
    ])
  })

  it('網站是網址，不套文字的跳脫規則', () => {
    const website = 'https://example.com/a,b;c?x=1'
    expect(lines(buildVCard({ ...EMPTY, firstName: 'A', website }))).toContain(`URL:${website}`)
  })

  it('網站裡有空格、換行或反斜線就停下來', () => {
    for (const website of ['https://a.tw\r\nTEL:1', 'LINE: abc', 'https://a.tw\\b']) {
      expect(buildVCard({ ...EMPTY, firstName: 'A', website }), website).toBe('')
    }
  })

  it('網站、Email、電話填了就要是能用的（只檢查有填的）', () => {
    for (const bad of [
      { website: 'https://' }, { website: 'casper' }, { website: 'javascript:alert(1)' }, { website: 'https://a.tw/50%' },
      { email: 'casper@' }, { email: 'a@b.co, c@d.co' }, { phone: 'abc' }, { phone: '-' }, { phone: '分機123' }, { phone: '#123' },
    ]) expect(buildVCard({ ...EMPTY, firstName: 'A', ...bad }), JSON.stringify(bad)).toBe('')
    for (const [good, line] of [
      [{ website: 'example.com' }, 'URL:https://example.com'], [{ website: 'http://nas.local' }, 'URL:http://nas.local'], [{ website: 'https://line.me/ti/p/~abc' }, 'URL:https://line.me/ti/p/~abc'],
      [{ email: ' a@b.co ' }, 'EMAIL:a@b.co'], [{ phone: '02-1234-5678 分機 123' }, 'TEL:02-1234-5678 分機 123'],
      [{ phone: '０９１２３４５６７８' }, 'TEL:0912345678'], [{ phone: '（０２）１２３４－５６７８＃９' }, 'TEL:(02)1234-5678#9'], [{ phone: '+886 912 345 678' }, 'TEL:+886 912 345 678'],
      [{ phone: '\u200e+886912345678\u202c' }, 'TEL:+886912345678'],
    ] as const) expect(lines(buildVCard({ ...EMPTY, firstName: 'A', ...good }))).toContain(line)
  })

  it('超過 75 bytes 就折行：不切斷中文、emoji 與跳脫字元，接回去跟原本一樣', () => {
    const address = '臺北市信義區信義路五段七號😀,'.repeat(6)
    const out = buildVCard({ ...EMPTY, firstName: 'A', address })
    for (const line of lines(out)) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
      expect(line).not.toContain('\ufffd')
      expect(line.replace(/\\\\/g, '')).not.toMatch(/\\$/)
    }
    expect(lines(out).filter(l => l.startsWith(' ')).length).toBeGreaterThan(2)
    expect(out.replace(/\r\n /g, '')).toContain(`ADR:;;${'臺北市信義區信義路五段七號😀\\,'.repeat(6)};;;;`)
  })

  it('剛好 75 bytes 不折，76 bytes 才折', () => {
    const at75 = 'a'.repeat(75 - 'TITLE:'.length)
    expect(buildVCard({ ...EMPTY, firstName: 'A', title: at75 })).toContain(`\r\nTITLE:${at75}\r\n`)
    expect(buildVCard({ ...EMPTY, firstName: 'A', title: `${at75}b` })).toContain(`\r\nTITLE:${at75}\r\n b\r\n`)
  })

  it('只有空白的欄位當成沒填', () => {
    expect(buildVCard({ ...EMPTY, firstName: 'A', org: '  ' })).not.toContain('ORG')
  })
})
