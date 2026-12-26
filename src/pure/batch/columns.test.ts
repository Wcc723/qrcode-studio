/**
 * 欄位判斷。常見表格（繁中、英文）在 test/fixtures/batch/tables.json：答案由沒看過這支程式的人照
 * 「網址 > 編號 > 請使用者選」標好，改規則時不要改答案去配合程式。每一題：
 * - content：要做成碼的欄；'ask' 是分不出來、要請使用者選。alsoOk 是另外可以接受的答案
 * - nameOk：可以當檔名的欄（-1 是流水號）
 * - titles：欄名上面有幾列大標題
 * - headerKept：欄名認不出來、當成資料的。多做一張在前 3 筆看得到，寧可多做，不要少做
 */
import { describe, it, expect } from 'vitest'
import { parseClipboardTable } from './table'
import {
  cellKind, detectHeaderRow, filledColumnCount, rowKey, guessColumns, guessNameColumn, headerRole, reviewContent,
} from './columns'
import tables from '../../../test/fixtures/batch/tables.json'
import idTables from '../../../test/fixtures/batch/id-columns.json'

interface Question {
  id: string; scene: string; header: boolean; titles: number; headerKept?: boolean; content: number | string; alsoOk: (number | string)[]; nameOk: number[]; rows: string[][]
}
const QUESTIONS = tables as Question[]

describe('常見表格：選對要做成碼的那一欄，分不出來就請使用者選', () => {
  it('題目夠多：至少 60 種，有繁中與英文、有欄名與沒欄名、答案在各種位置', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(60)
    expect(new Set(QUESTIONS.map(q => q.id)).size).toBe(QUESTIONS.length)
    expect(QUESTIONS.filter(q => !q.header).length).toBeGreaterThanOrEqual(20)
    expect(QUESTIONS.filter(q => q.content === 'ask').length).toBeGreaterThanOrEqual(15)
    expect(QUESTIONS.filter(q => q.content === 0).length).toBeGreaterThanOrEqual(10)
    expect(QUESTIONS.filter(q => Number(q.content) > 0).length).toBeGreaterThanOrEqual(40)
  })

  it.each(QUESTIONS.map(q => [q.id, q.scene, q] as const))('%s %s', (_id, _scene, q) => {
    const header = detectHeaderRow(q.rows).index
    expect(header, '欄名列在哪一列').toBe(q.header && !q.headerKept ? q.titles : -1)
    const guess = guessColumns(q.rows, header)
    const got = guess.content < 0 ? 'ask' : guess.content
    expect([q.content, ...q.alsoOk], '要做成碼的欄').toContain(got)
    if (got !== 'ask') expect(q.nameOk, '檔名欄').toContain(guess.name)
  })
})

/**
 * 500 份編號清單（id-columns.json）：前 300 份沒有欄名，後 200 份的欄名是簡稱或少見的寫法，由沒看過這支程式的人出題。
 * want 是要做成碼的欄，other 是旁邊也像編號的欄。選錯欄畫面看不出來，所以只有兩種結果算過：選對，或停下來請使用者選。
 */
interface IdQuestion { id: string; scene: string; header: boolean; want: number[]; other: number[]; rows: string[][] }
const ID_QUESTIONS = idTables as IdQuestion[]

describe('編號清單：不會默默選錯欄', () => {
  const pick = (q: IdQuestion) => guessColumns(q.rows, detectHeaderRow(q.rows).index).content
  it.each(ID_QUESTIONS.map(q => [q.id, q.scene, q] as const))('%s %s', (_id, _scene, q) => {
    expect([-1, ...q.want]).toContain(pick(q))
  })
  it('旁邊沒有別的欄像編號時，大多不用問', () => {
    const plain = ID_QUESTIONS.filter(q => !q.other.length && q.want.length === 1)
    expect(plain.filter(q => pick(q) === -1).length / plain.length).toBeLessThan(0.1)
  })
})

describe('一格是什麼', () => {
  it.each([
    ['https://example.com/a', 'link'], ['www.example.com', 'link'], ['forms.gle/AbC12', 'link'], ['example.com.tw', 'link'],
    ['WIFI:T:WPA;S:Cafe;P:12345678;;', 'link'], ['mailto:a@example.com', 'link'], ['line://ti/p/abc', 'link'],
    ['TP-0001', 'code'], ['112/A01', 'code'], ['4710088331236', 'code'], ['0012', 'code'], ['01-02-03', 'code'], ['總務-0001', 'code'], ['北字第1140023號', 'code'], ['第 3 號', 'code'], ['A01（舊）', 'code'], ['E_2.01(rev)', 'code'], ['SN 12345', 'code'],
    ['12', 'number'], ['1,200', 'number'], ['NT$350', 'number'], ['15%', 'number'], ['30 cm', 'number'], ['25.0339', 'number'],
    ['2026/12/25', 'date'], ['114/03/15', 'date'], ['114年3月15日', 'date'], ['12/25/2026', 'date'], ['Dec 25, 2026', 'date'], ['14:30', 'date'],
    ['0912-345-678', 'contact'], ['0912345678', 'contact'], ['(02)2771-1234', 'contact'], ['212-555-0100', 'contact'], ['a@example.com', 'contact'], ['192.168.1.10', 'contact'],
    ['筆電', 'text'], ['會議室301', 'text'], ['Front office', 'text'], ['image.jpg', 'text'], ['Vue.js', 'text'],
    ['', 'blank'], ['待補', 'placeholder'], ['N/A', 'placeholder'], ['-', 'placeholder'], ['是', 'flag'], ['Y', 'flag'],
  ])('%s → %s', (value, kind) => { expect(cellKind(value)).toBe(kind) })
})

describe('一格欄名是什麼', () => {
  it.each([
    ['網址（必填）', 'link'], ['報名\n網址', 'link'], ['Product URL', 'link'], ['product_url', 'link'], ['圖片網址', 'image'], ['QR Code 內容', 'qr'],
    ['財 產 編 號', 'id'], ['asset_tag', 'id'], ['itemCode', 'id'], ['SKU', 'id'], ['學號', 'id'], ['貨號', 'id'], ['Unit #', 'id'],
    ['商品條碼', 'barcode'], ['EAN-13', 'barcode'], ['序號', 'generic'], ['No.', 'generic'], ['項次', 'index'], ['機身序號', 'serial'], ['桌號', 'spot'],
    ['電話號碼', 'other'], ['部門代碼', 'other'], ['ZIP code', 'other'], ['型號', 'other'], ['統一編號', 'other'],
    ['內容', 'content'], ['活動內容', 'note'], ['商品名稱', 'name'], ['Ocean', 'unknown'],
  ])('%s → %s', (value, role) => { expect(headerRole(value)).toBe(role) })
})

describe('detectHeaderRow：第一列是不是欄名', () => {
  it('認得的欄名（含「財產編號」這種帶前綴的）', () => {
    expect(detectHeaderRow([['財產編號', '名稱'], ['TP-0001', '筆電']]).index).toBe(0)
    expect(detectHeaderRow([['SKU', 'Name'], ['A-001', 'Pen']]).index).toBe(0)
  })

  it('前面有空白列時，欄名列是第一個不是空白的列', () => {
    expect(detectHeaderRow([[''], ['網址'], ['https://example.com/1']]).index).toBe(1)
  })

  it('欄名不認得，但底下都是編號或網址、第一格是沒有數字的文字', () => {
    expect(detectHeaderRow([['掃了會開啟'], ['https://example.com/a'], ['https://example.com/b']]).index).toBe(0)
  })

  it('第一列就是資料', () => {
    expect(detectHeaderRow([['TP-0001', '筆電'], ['TP-0002', '投影機']]).index).toBe(-1)
    expect(detectHeaderRow([['https://example.com/1'], ['https://example.com/2']]).index).toBe(-1)
  })

  it('資料列裡的「總務單位」「資訊部門」不會被當成欄名', () => {
    expect(detectHeaderRow([['桌子', '總務單位'], ['椅子', '資訊部門']]).index).toBe(-1)
  })

  it('EAN、GTIN 這類條碼欄名也認得', () => {
    expect(detectHeaderRow([['EAN-13', '品名'], ['4710088331236', '綠茶']]).index).toBe(0)
    expect(detectHeaderRow([['GTIN', 'Name'], ['4710088331236', 'Tea']]).index).toBe(0)
  })

  it('第一列有網址就是資料；看起來跟底下同一種東西也是資料', () => {
    const tail = Array.from({ length: 12 }, (_, i) => [String(i + 1), `https://example.com/t/${i + 1}`])
    expect(detectHeaderRow([['吧台', 'https://example.com/t/bar'], ...tail]).index).toBe(-1)
    expect(detectHeaderRow([['大廳', 'L-00'], ['1F', 'L-01'], ['2F', 'L-02'], ['3F', 'L-03']]).index).toBe(-1)
    // 真的有欄名的照舊認得
    expect(detectHeaderRow([['桌號', '點餐頁'], ...tail])).toEqual({ index: 0, sure: true })
  })

  it('上面有大標題：欄名是底下那一列，標題底下沒有欄名就不算', () => {
    const list = [['財產編號', '品名'], ['F-001', '會議桌'], ['F-002', '辦公椅']]
    expect(detectHeaderRow([['114 年度財產清冊', ''], ...list])).toEqual({ index: 1, sure: true })
    expect(detectHeaderRow([['114 年度財產清冊', ''], ['', ''], ['總務處製表', ''], ...list])).toEqual({ index: 3, sure: true })
    expect(detectHeaderRow([['', '主桌'], ['A1', '王小明'], ['A2', '李小華']]).index).toBe(-1)
  })

  it('一句話裡夾著網址的第一列是資料', () => {
    expect(detectHeaderRow([['水費', '繳費：https://pay.example.com/water'], ['電費', 'https://pay.example.com/power'], ['瓦斯', 'https://pay.example.com/gas']]).index).toBe(-1)
  })

  it('只有一欄：底下是數字時當成資料；底下是編號時當成欄名，但標明不確定', () => {
    expect(detectHeaderRow([['主桌'], ...Array.from({ length: 12 }, (_, i) => [String(i + 1)])]).index).toBe(-1)
    expect(detectHeaderRow([['外帶'], ['A1'], ['A2'], ['A3']])).toEqual({ index: 0, sure: false })
    expect(detectHeaderRow([['財產編號'], ['TP-0001'], ['TP-0002']])).toEqual({ index: 0, sure: true })
  })

  it('名單的欄名也認得', () => {
    expect(detectHeaderRow([['姓名', '班級'], ['王小明', '三年一班'], ['李小華', '三年二班']]).index).toBe(0)
  })

  it('只有一列時不算有欄名', () => {
    expect(detectHeaderRow([['財產編號']]).index).toBe(-1)
  })
})

describe('旁邊也有像編號的欄：請使用者選，不默默選座位或型號', () => {
  const ask = (rows: string[][]) => { const g = guessColumns(rows, detectHeaderRow(rows).index); return g.content < 0 ? g.candidates : g.content }
  it.each([
    ['學號、座位', [['1130101', '王小明', 'A1'], ['1130102', '李小華', 'A2'], ['1130103', '陳大文', 'A3']], [0, 2]],
    ['財產編號、型號', [['11300012', '筆電', 'D700'], ['11300015', '投影機', 'X12']], [0, 2]],
    ['四碼工號、座位', [['1023', '王小明', '3F-01'], ['1036', '李小華', '3F-02']], [0, 2]],
    ['三碼工號在中間', [['A1', '101', '王小明'], ['A2', '108', '李小華'], ['A3', '115', '陳大文']], [0, 1]],
    ['整十的工號、車牌', [['ABC-1234', '王小明', '10010'], ['ABC-1241', '李小華', '10020'], ['ABC-1248', '陳大文', '10030']], [0, 2]],
    ['英文代號、型號', [['A', 'D700'], ['B', 'X12'], ['C', 'RAC-50']], [0, 1]],
    ['0 開頭的財編、型號', [['0031400101', '筆電', 'D700'], ['0031400102', '投影機', 'X12']], [0, 2]],
    ['排、號要合起來看', [['排', '號', '姓名'], ['5', '11', '王小明'], ['5', '12', '李小華'], ['6', '13', '陳大文']], [0, 1]],
    ['四碼工號沒照順序，旁邊是 A-0101 這種儲位', [['王小明', '1234', 'A-0101'], ['李小華', '1256', 'A-0102'], ['陳大文', '1245', 'A-0103']], [1, 2]],
    ['像年份的工號沒照順序，旁邊是儲位', [['王小明', '2001', 'A-0101'], ['李小華', '2003', 'A-0102'], ['陳大文', '2002', 'A-0103']], [1, 2]],
    ['四碼工號沒照順序，旁邊是車牌', [['王小明', '1256', 'ABC-1234'], ['李小華', '1234', 'XYZ-5678'], ['陳大文', '1271', 'KLM-9012']], [1, 2]],
    ['點數和會員號都是四位數', [['王小明', '1440', '2284'], ['李小華', '3045', '2308'], ['陳大文', '7535', '1920']], [1, 2]],
    ['認不得的欄名、儲位', [['耳標', '名稱', '儲位'], ['11300012', '大花', 'A-01-01'], ['11300015', '小花', 'A-02-02']], [0, 2]],
  ] as [string, string[][], number[]][])('%s', (_name, rows, columns) => { expect(ask(rows)).toEqual(columns) })
  it.each([
    ['認得的簡稱', [['財編', '名稱', '儲位'], ['11300012', '筆電', 'A-01-01'], ['11300015', '投影機', 'A-02-02']], 0],
    ['旁邊是金額、數量', [['TP-0001', '筆電', '1200', '3'], ['TP-0002', '投影機', '1350', '1'], ['TP-0003', '冷氣', '2900', '2']], 0],
    ['只有工號', [['101', '王小明'], ['108', '李小華']], 0],
    ['旁邊是標價', [['TP-0001', '筆電', '1299'], ['TP-0002', '投影機', '2580'], ['TP-0003', '冷氣', '1499']], 0],
    ['旁邊是郵遞區號', [['1130101', '100', '王小明'], ['1130102', '103', '李小華'], ['1130103', '104', '陳大文']], 0],
    ['票號，旁邊是第幾排第幾號', [['票號', '姓名', '排', '號'], ['1000123', '王小明', '5', '12'], ['1000124', '李小華', '5', '13'], ['1000125', '陳大文', '6', '1']], 0],
    ['ISBN，旁邊是價錢', [['9789861234564', '小王子', '280'], ['9789573317241', '解憂雜貨店', '320'], ['9789571358512', '家常菜一百道', '350']], 0],
    ['檢查碼打錯的 ISBN，旁邊是價錢', [['9789861234567', '小王子', '280'], ['9789573317248', '解憂雜貨店', '320'], ['9789571358519', '家常菜一百道', '350']], 0],
    ['車牌中間是空白', [['ABC 1234', '王小明'], ['XYZ 5678', '李小華']], 0],
    ['折扣碼', [['說明', '折扣碼'], ['聖誕', 'XMAS2026'], ['新年', 'NEWYEAR'], ['會員', 'VIP100']], 1],
  ] as [string, string[][], number][])('只有一欄像：直接選　%s', (_name, rows, column) => { expect(ask(rows)).toBe(column) })
  it('「櫃號、1、2、3」：寫了是編號、底下是數字，第一列是欄名，但標明不確定', () => {
    expect(detectHeaderRow([['櫃號'], ['1'], ['2'], ['3']])).toEqual({ index: 0, sure: false })
    expect(detectHeaderRow([['折扣碼'], ['A'], ['B'], ['C']])).toEqual({ index: 0, sure: false })
    expect(detectHeaderRow([['主桌'], ['1'], ['2'], ['3']]).index).toBe(-1)
  })
})

describe('guessColumns：預設的內容欄與檔名欄', () => {
  it('有「網址」欄就拿它做內容，檔名用「編號」欄', () => {
    const rows = [['編號', '名稱', '網址'], ['A1', '櫻花', 'https://example.com/tree/a1']]
    expect(guessColumns(rows, 0)).toMatchObject({ content: 2, name: 0 })
  })

  it('沒有欄名時，值多半是網址的那一欄做內容，檔名用另一欄', () => {
    const rows = [['A1', 'https://example.com/1'], ['A2', 'https://example.com/2']]
    expect(guessColumns(rows, -1)).toMatchObject({ content: 1, name: 0 })
  })

  it('內容不是網址就用內容本身當檔名', () => {
    expect(guessColumns([['TP-0001'], ['TP-0002']], -1)).toMatchObject({ content: 0, name: 0 })
    expect(guessColumns([['財產編號', '名稱'], ['TP-0001', '筆電']], 0)).toMatchObject({ content: 0, name: 0 })
  })

  it('欄名是「條碼」「EAN」的那一欄做內容，檔名用「編號」欄', () => {
    expect(guessColumns([['編號', '條碼'], ['A1', '4710088331236']], 0)).toMatchObject({ content: 1, name: 0 })
    expect(guessColumns([['品名', '商品條碼', '貨號'], ['綠茶', '4710088331236', 'G-01']], 0)).toMatchObject({ content: 1, name: 2 })
    expect(guessColumns([['Item code', 'EAN-13'], ['A1', '4710088331236']], 0)).toMatchObject({ content: 1, name: 0 })
    expect(guessColumns([['Name', 'Barcode'], ['Tea', '4710088331236']], 0)).toMatchObject({ content: 1, name: 1 })
    expect(guessColumns([['Barcode', 'ItemCode'], ['4710088331236', 'G-01']], 0)).toMatchObject({ content: 0, name: 1 })
  })

  it('同時有網址欄與條碼欄時，網址欄做內容', () => {
    expect(guessColumns([['條碼', '網址'], ['4710088331236', 'https://example.com/p/1']], 0)).toMatchObject({ content: 1, name: 0 })
  })

  it('欄名裡的 ocean、mean 不會被當成 EAN', () => {
    expect(guessColumns([['編號', 'Ocean'], ['A1', 'Pacific']], 0)).toMatchObject({ content: 0, name: 0 })
  })

  it('只有一欄網址時用流水號', () => {
    expect(guessColumns([['https://example.com/1'], ['https://example.com/2']], -1)).toMatchObject({ content: 0, name: -1 })
  })
})

describe('看值，不只看欄名', () => {
  it('欄名寫網址，值大多不是：請使用者選，不當成網址欄', () => {
    const rows = [['點位', '名稱', '網址'], ['N01', '老榕樹', '同上'], ['N02', '古井', '請洽服務台'], ['N03', '石板路', 'https://tour.example.org/n03']]
    expect(guessColumns(rows, 0)).toMatchObject({ content: -1, candidates: [2, 0] })
  })
  it('「QR Code」欄寫的是已印、未印：不當成內容', () => {
    expect(guessColumns([['攤位名稱', 'QR Code'], ['闖關', '已印'], ['氣球', '未印'], ['飲料', '已印']], 0).content).toBe(-1)
  })
  it('網址夾在一句話裡：整句做成碼打不開，請使用者選', () => {
    expect(guessColumns([['課程', '報名方式'], ['游泳', '請到 https://rec.example.org/swim 報名'], ['桌球', '線上報名：https://rec.example.org/pp']], 0)).toMatchObject({ content: -1, candidates: [1] })
  })
  it('編號與名稱的欄名對調了：選真的是編號的那一欄', () => {
    expect(guessColumns([['Asset ID', 'Asset Name'], ['Label printer', 'PRN-2207'], ['Pallet scale', 'SCL-0319']], 0).content).toBe(1)
  })
  it('兩欄都像這一筆的編號：請使用者選', () => {
    expect(guessColumns([['報名編號', '姓名', '報到碼'], ['R26120041', '王小明', '7KQ2M9XD'], ['R26120042', '林佳蓉', 'P4TW8HRC']], 0)).toMatchObject({ content: -1, candidates: [0, 2] })
  })
})

describe('分不出來就不選', () => {
  it('回傳同樣有可能的那幾欄，給畫面列出來', () => {
    const links = [['店名', '官網', '粉絲專頁'], ['中山店', 'https://a.example/1', 'https://b.example/1'], ['信義店', 'https://a.example/2', 'https://b.example/2']]
    expect(guessColumns(links, 0)).toEqual({ content: -1, candidates: [1, 2], name: -1 })
    expect(guessColumns([['姓名', '部門'], ['王小明', '業務'], ['李小華', '會計']], 0)).toEqual({ content: -1, candidates: [], name: -1 })
  })

  it('使用者自己選了內容欄之後，檔名欄跟著重新判斷', () => {
    const rows = [['店名', '官網', '粉絲專頁'], ['中山店', 'https://a.example/1', 'https://b.example/1'], ['信義店', 'https://a.example/2', 'https://b.example/2']]
    expect(guessNameColumn(rows, 0, 2)).toBe(0)
    expect(guessNameColumn(rows, 0, 0)).toBe(0)
  })

  it('整欄空白的不算一欄', () => {
    expect(filledColumnCount([['編號', '名稱', '', '備註'], ['A1', '筆電', '', ''], ['A2', '投影機', '', '']], 0)).toBe(2)
  })
})

describe('第一列有沒有變', () => {
  it('第一列的比對不管多餘的空白與結尾的空欄', () => {
    expect(rowKey([' 名稱 ', '財產編號', ''])).toBe(rowKey(['名稱', '財產編號']))
  })
})

describe('要做成碼的內容看起來對不對', () => {
  it('多半是名稱、混了幾筆不一樣的、沒有問題', () => {
    expect(reviewContent(['筆電', '投影機', '螢幕'])).toMatchObject({ level: 'words', rows: [0, 1, 2] })
    expect(reviewContent(['https://example.com/1', '待補', 'https://example.com/3'])).toEqual({ level: 'mixed', main: 'link', rows: [1] })
    expect(reviewContent(['TP-0001', '合計', 'TP-0003'])).toEqual({ level: 'mixed', main: 'code', rows: [1] })
    expect(reviewContent(['TP-0001', '0912-345-678', 'https://example.com/3', '12'])).toMatchObject({ level: 'ok' })
  })
})

describe('貼上的文字 → 欄位（跟畫面同一條路）', () => {
  it.each([
    ['名稱\t財產編號\r\n筆電\tTP-0001\r\n投影機\tTP-0002\r\n', 1, 1],
    ['活動名稱\t活動內容\t報名網址\r\n插花\t認識花材\thttps://example.com/e/1\r\n烘焙\t做餅乾\thttps://example.com/e/2\r\n', 2, 0],
    ['網址\t名稱\nhttps://example.com/c\t門市一\nhttps://example.com/d\t門市二', 0, 1],
  ])('%#', (text, content, name) => {
    const { rows } = parseClipboardTable(text)
    expect(guessColumns(rows, detectHeaderRow(rows).index)).toMatchObject({ content, name })
  })
})

describe('中英並列的欄名（「學號 Student ID」），底下的值看不出是編號', () => {
  const rows = (head: string, ...below: string[]) => detectHeaderRow([[head], ...below.map(v => [v])])
  const ODD = ['A區/3F/14', '🎁A09', '２樓-79']
  it.each([
    '學號 Student ID', 'Asset No. 財產編號', '員工編號 / Emp No.', '編號 ID', 'Serial No. 序號', '票號\nTicket No.', '財產編號AssetNo', '姓名｜Name', '品名 Item',
  ])('只有一欄：「%s」照樣做成碼，但要問', (head) => { expect(rows(head, ...ODD)).toEqual({ index: -1, sure: false }) })
  it.each([
    ['日期 Date', ['樓層 3F', '電梯 B1', '停車 B2']], ['編號 No.', ['第1站', '第2站', '第3站']], ['尺寸 Size', ['Step 1 掃碼', 'Step 2 填表', 'Step 3 送出']],
  ])('「%s」是一格一張的標示的第一筆：不可以自己拿掉', (head, below) => { expect(rows(head, ...below)).toEqual({ index: -1, sure: false }) })
  it.each([
    ['講師 Speaker', ['王小明 Amy', '陳大文 David']], ['設備 ID', ODD], ['编号 No.', ODD], ['QR碼內容 QR Content', ODD], ['部門 Dept.', ['總務處', '會計室']], ['場次 Session', ['上午場', '下午場']],
    ['姓名 Name', ['電話 Phone', '地址 Address', '日期 Date']], ['價格 Price', ['折扣碼', '運費', '數量 Qty']],
  ])('「%s」可能是欄名，也可能是第一筆：照樣做成碼，但要問', (head, below) => { expect(rows(head, ...below)).toEqual({ index: -1, sure: false }) })
  it.each([
    ['印表機 No.2', ['筆電 2', '投影機 EPSON']], ['Office 365 授權', ['Adobe 授權', 'Figma 授權']], ['洗手間 Restroom', ['出口 Exit', '諮詢台 Information']],
    ['拿鐵 Latte', ['美式 Americano', '摩卡 Mocha']], ['飲料 Drinks', ['拿鐵 Latte', '美式 Americano']], ['點餐 QR Code', ['繳費 QR Code', '報到 QR Code']], ['王小明 Amy', ['陳大文 David', '林美玲 May']], ['A區/3F/14', ODD],
  ])('「%s」是資料，不用問', (head, below) => { expect(rows(head, ...below)).toEqual({ index: -1, sure: true }) })
  it('兩欄以上：至少兩格認得、而且佔一半，才當成欄名（標明不確定）', () => {
    expect(detectHeaderRow([['學號 Student ID', '姓名 Name'], ['A區/3F/14', '王小明'], ['A區/3F/15', '陳大文']])).toEqual({ index: 0, sure: false })
    expect(detectHeaderRow([['菜名 Dish', '價格 Price'], ['蔥爆牛肉', '220'], ['三杯雞', '240']])).toEqual({ index: -1, sure: false })
    expect(detectHeaderRow([['姓名 Name', '部門 Dept.'], ['王小明', '總務處'], ['陳大文', '會計室']])).toEqual({ index: 0, sure: false })
    expect(detectHeaderRow([['拿鐵 Latte', '名稱 Name', '熱'], ['美式', '甲', '冰'], ['摩卡', '乙', '冰']])).toEqual({ index: -1, sure: false })
  })
  // 往下找欄名會連上面那一列一起少做，中英並列的欄名不參與，照原本的判斷
  it('不會因為第二列是中英並列的欄名，就把第一列當成大標題', () => {
    expect(rows('掃描後開啟', '日期 Date', 'A01', 'A02', 'A03', 'A04')).toEqual({ index: 0, sure: false })
    expect(rows('A區/3F/14', '學號 Student ID', 'A01', 'A02')).toEqual({ index: -1, sure: true })
    expect(detectHeaderRow([['入口 Entrance', '', ''], ['學號 Student ID', '姓名', '東區'], ['A01', '王小明', '甲'], ['A02', '李小華', '乙']]).index).toBe(-1)
  })
})

describe('審查找到的清單', () => {
  const guess = (rows: string[][]) => guessColumns(rows, detectHeaderRow(rows).index).content
  it('貨號只有英文字母，品名反而帶數字：照欄名選貨號', () => {
    expect(guess([['品名', '貨號'], ['PS5', 'SONY-A'], ['PS4', 'SONY-B']])).toBe(1)
    expect(guess([['Product Name', 'SKU'], ['PS5', 'SONY-A'], ['PS4', 'SONY-B']])).toBe(1)
    // 真的對調的照舊看值
    expect(guess([['編號', '名稱'], ['會議桌', 'F-001'], ['辦公椅', 'F-002']])).toBe(1)
  })
  it.each([
    [[['門市', 'A01'], ['網路', 'A02'], ['電話', 'A03']]], [[['Store', 'A01'], ['Online', 'A02'], ['Phone', 'A03']]], [[['A01', '門市'], ['A02', '網路'], ['A03', '電話']]],
  ])('沒貼欄名、第一筆剛好是「門市」：第一列是資料 %#', (rows) => { expect(detectHeaderRow(rows).index).toBe(-1) })
  it('欄名列裡有數字：認得的欄名比較多就是欄名', () => {
    expect(detectHeaderRow([['品名', '貨號', '2025'], ['筆', 'A01', '30'], ['紙', 'A02', '40']])).toEqual({ index: 0, sure: true })
    expect(detectHeaderRow([['產品', '貨號', 'A4'], ['筆', 'A01', 'B5'], ['紙', 'A02', 'B4']])).toMatchObject({ index: 0, sure: false })
  })
  it('只有一欄、上面有大標題：標題和欄名都不是資料', () => {
    expect(detectHeaderRow([['114 年度財產清冊'], ['財產編號'], ['A01'], ['A02']])).toEqual({ index: 1, sure: true })
    expect(detectHeaderRow([['A00'], ['編號'], ['A01'], ['A02']]).index).not.toBe(1)
    expect(detectHeaderRow([['茶'], ['活動'], ['咖啡'], ['餅乾']]).index).not.toBe(1)
  })
  it('網址裡混了電話、編號也要提醒', () => {
    expect(reviewContent(['https://a.tw', '0912345678'])).toEqual({ level: 'mixed', main: 'link', rows: [1] })
    expect(reviewContent(['https://a.tw', 'https://b.tw', '12345'])).toEqual({ level: 'mixed', main: 'link', rows: [2] })
    expect(reviewContent(['A01', '0912345678']).level).toBe('ok')
  })
  it('貨號小寫、大小寫混用', () => {
    expect(guess([['品名', '貨號'], ['PS5', 'sony-a'], ['PS4', 'sony-b']])).toBe(1)
    expect(guess([['品名', '貨號'], ['PS5', 'Sony-A'], ['PS4', 'Sony-B']])).toBe(1)
    // 說不準就問
    expect(guessColumns([['品名', '貨號'], ['PS5', 'SonyA'], ['PS4', 'SonyB']], 0)).toMatchObject({ content: -1, candidates: [0, 1] })
  })
  it('貨號只有英文字母不算名稱；欄名寫網址就逐筆看是不是網址', () => {
    expect(reviewContent(['SONY-A', 'SONY-B'], '貨號').level).toBe('ok')
    expect(reviewContent(['SonyA', 'ABC'], '貨號').level).toBe('ok')
    expect(reviewContent(['Laptop', 'Monitor'], 'Name').level).toBe('words')
    expect(reviewContent(['https://a.tw', '0912345678', '0912345679'], '網址')).toEqual({ level: 'mixed', main: 'link', rows: [1, 2] })
    expect(reviewContent(['https://a.tw', '待補', '0912345678'], '網址')).toEqual({ level: 'mixed', main: 'link', rows: [1, 2] })
    expect(reviewContent(['https://a.tw', '待補', '待補', '0912345678'], '網址')).toEqual({ level: 'mixed', main: 'link', rows: [1, 2, 3] })
  })
  it('學號這種只會是欄名的字，只有一列資料也是欄名（標明不確定）', () => {
    expect(detectHeaderRow([['學號', 'A01'], ['王', 'A02']])).toEqual({ index: 0, sure: false })
    expect(detectHeaderRow([['EAN-13'], ['4710088331236'], ['4710088331243']])).toEqual({ index: 0, sure: true })
  })
  it('只有一欄：說不準是標題和欄名就全部當成資料；短數字的學號認得', () => {
    expect(detectHeaderRow([['台北'], ['門市'], ['A01'], ['A02']]).index).toBe(-1)
    expect(detectHeaderRow([['清冊'], ['學號'], ['12345'], ['12346']])).toEqual({ index: 1, sure: true })
  })
})
