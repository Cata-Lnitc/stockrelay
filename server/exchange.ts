import { createHmac, randomBytes } from 'node:crypto'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import ExcelJS from 'exceljs'
import { assignments, compute, byFilter } from './roster.ts'
import { areaOptions, canAddress } from './areas.ts'
import { rules as workflow } from './workflow.ts'
import { report } from './ledger.ts'
import { day, hash, json, log, mask, nextDay, requireThat, uid, stampCN } from './core.ts'
import type { Context } from './core.ts'
import type { Row } from './db.ts'

// An upload can be committed only by the account that previewed the same
// bytes and the same team/employee assignments, within a bounded time.
const previewKey = randomBytes(32)
function previewProof(c: Context, sign: string, people: Row[], warnings: string[], time: number) {
  const data = json([
    sign,
    c.user.team,
    c.user.id,
    c.user.configRev,
    people.map((p) => [p.code, p.owners, p.area_id]),
    warnings,
    time
  ])
  return String(time) + '.' + createHmac('sha256', previewKey).update(data).digest('hex')
}
function workbook() {
  const w = new ExcelJS.Workbook()
  w.creator = 'StockRelay · 配送工作台'
  return w
}
function table(
  w: ExcelJS.Workbook,
  name: string,
  headers: string[],
  widths: number[],
  rows: (string | number | null)[][]
) {
  const sheet = w.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1 }],
    properties: { defaultRowHeight: 22 }
  })
  sheet.columns = headers.map((h, i) => ({ header: h, width: widths[i] || 19 }))
  sheet.addRows(rows)
  sheet.getRow(1).eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A5F51' } }
    c.font = { name: 'Microsoft YaHei', color: { argb: 'FFFFFFFF' }, bold: true }
    c.alignment = { vertical: 'middle', horizontal: 'center' }
  })
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, rows.length + 1), column: headers.length }
  }
  return sheet
}
async function xlsx(w: ExcelJS.Workbook, filename: string) {
  return { bytes: Buffer.from(await w.xlsx.writeBuffer()), filename: filename + '.xlsx' }
}
const optionalAddress = ['配送片区', '配送地址']
const memberHeaders = (c: Context) => [
  '会员编号*',
  '姓名*',
  '联系电话',
  '入会日期',
  '所属小组*',
  '负责业务员',
  ...c.user.settings.channels.map((t) => t.importColumn || t.name + '邀约'),
  '同意或撤回凭据编号',
  '来源及行号*'
]
const stockHeaders = [
  '会员编号*',
  '产品编码*',
  '可提数量',
  '核实状态*',
  '统一截止时点*',
  '来源及行号*',
  '核对人',
  '核对日期',
  '差异说明'
]
export async function blank(c: Context) {
  const w = workbook()
  const { areas } = await areaOptions(c.q, c.user.team)
  table(
    w,
    '会员档案',
    [...memberHeaders(c), ...optionalAddress],
    [20, 16, 19, 18, 20, 24, ...c.user.settings.channels.map(() => 15), 27, 22, 20, 52],
    []
  )
  table(w, '期初存货', stockHeaders, [20, 18, 14, 17, 24, 20, 19, 18, 28], [])
  table(
    w,
    '产品对照',
    ['产品编码*', '产品名称*', '库存单位', '别名'],
    [16, 24, 15, 48],
    c.user.settings.products.map((p) => [p.id, p.name, p.unit, p.aliases.join('、')])
  )
  table(
    w,
    '交接说明',
    ['项目', '填写口径'],
    [20, 105],
    [
      [
        '配送片区与地址',
        '两列均可留空。地址可填到小区楼栋。请填片区全名，例如 ' +
          areas
            .filter((a) => a.active)
            .map((a) => a.name)
            .join('、')
      ],
      ['组别', c.user.teamName + '（或填组号 ' + c.user.team + '）。多位负责业务员用顿号分隔。'],
      ['日期', '使用 2026-12-01 格式，截止时点精确到分钟，按北京时间填写。'],
      [
        '核实状态',
        '只有“' +
          c.user.settings.importRules.approved +
          '”且数量明确的数据允许导入。填写核对人、核对日期和原表行号。批内截止时点须一致。'
      ],
      [
        '邀约许可',
        [c.user.settings.importRules.allowed, ...c.user.settings.importRules.denied].join('、') +
          '。仅在有可追溯凭据时填许可。不明时留空。'
      ],
      ['检查', '同一会员和产品只填一行。没有可靠数据不要填 0，待核记录另存，禁止随意补造。'],
      ['首版适用范围', '一次只新增档案及其期初。已有会员、公式及混组数据不直接导入。']
    ]
  )
  for (const [name, cols] of [
    ['会员档案', [1, 3]],
    ['期初存货', [1, 2]]
  ] as const)
    for (const col of cols) w.getWorksheet(name)!.getColumn(col).numFmt = '@'
  return xlsx(w, '会员资料交接')
}
export async function exportReport(c: Context) {
  const r = await report(c),
    w = workbook()
  const t = r.totals
  table(
    w,
    '配送概况',
    ['日期', '库存记录数', '涉及会员数', '完成配送任务数'],
    [18, 18, 18, 22],
    [[r.date, t.count, t.customers, r.deliveredTasks]]
  )
  table(
    w,
    '库存记录',
    ['记录编号', '原始单号', '会员', '经办人', '操作', '货品变动'],
    [25, 20, 16, 16, 22, 65],
    r.bills.map((b) => [
      b.number,
      b.ticket,
      b.name,
      b.operator,
      b.label,
      b.lines
        .map((l: Row) => l.product + ' 可提变动 ' + l.delta + '，实交 ' + l.actual + ' ' + l.qty + l.unit)
        .join(' / ')
    ])
  )
  table(
    w,
    '商品交付',
    ['产品（单位）', '净实交数量'],
    [30, 20],
    r.goods.map((t) => [t.name, t.quantity])
  )
  table(
    w,
    '其他货物',
    [
      '实送日期',
      '会员编号',
      '会员',
      '接单人',
      '货物名称',
      '规格',
      '单位',
      '计划',
      '实送',
      '未送',
      '派单备注',
      '送达说明',
      '关联提取记录',
      '库存说明',
      '配送标识'
    ],
    [16, 16, 16, 16, 24, 26, 12, 10, 10, 10, 30, 30, 24, 30, 40],
    r.otherDeliveries.flatMap((d) =>
      d.items.map((i: Row) => [
        r.date,
        d.code,
        d.name,
        d.operator,
        i.name,
        i.spec,
        i.unit,
        i.planned,
        i.delivered,
        i.remaining,
        d.instructions,
        d.outcome,
        d.number || '',
        d.reversed ? '关联提取已冲正，实送待核查' : '只记录实送，不扣会员库存',
        d.id
      ])
    )
  )
  await log(c.q, c.user, '导出日报', r.date, { count: t.count, otherDeliveries: r.otherDeliveries.length })
  return xlsx(w, '配送日报-' + r.date)
}
export async function exportRoster(c: Context) {
  const { q, user: u, input, now } = c,
    w = workbook()
  const date = day.parse(input.get('day') || nextDay(now))
  const group = input.get('category') || ''
  const confirmed = input.get('confirmed') === '1',
    internal = input.get('review') === '1'
  const filter = input.get('filter') || ''
  const sku = input.get('sku') || ''
  const all = await compute(q, u, now)
  const pool = byFilter(all, filter, sku)
  let count = 0
  if (internal) {
    const records = pool.filter((p) => !group || p.category === group)
    table(
      w,
      '内部核对',
      ['复核日期', '会员编号', '姓名', '分组', '判断依据', '联系限制'],
      [17, 18, 16, 19, 76, 27],
      records.map((t) => [
        now,
        t.code,
        t.name,
        t.categoryName,
        t.items.map((i: Row) => i.reason).join(' / '),
        t.hold || (t.assignable ? '需组长确认' : '仅核实，不作邀约')
      ])
    )
    count = records.length
  } else if (confirmed) {
    const tasks = (await assignments(q, u, now, date, false, all)).filter((r) => r.active)
    const selected = new Map(
      pool
        .filter((p) => !group || p.category === group)
        .map((p) => [p.id, new Set(p.items.map((i: Row) => i.sku))])
    )
    const allowed = tasks
      .map((t) => ({
        ...t,
        products: (t.products || []).filter((p: Row) => selected.get(t.member)?.has(p.sku))
      }))
      .filter((t) => t.products.length > 0)
    table(
      w,
      '复核后分派',
      [
        '场次日期',
        '场次',
        '会员编号',
        '姓名',
        '电话',
        '联系渠道',
        '负责人',
        '任务说明',
        '分派人',
        '本次产品及可提数量'
      ],
      [19, 24, 19, 16, 20, 15, 17, 42, 16, 42],
      allowed.map((t) => [
        t.day,
        t.event,
        t.code,
        t.name,
        mask(t.phone),
        u.settings.channels.find((ch) => ch.id === t.channel)?.name || '',
        t.assigned,
        t.instructions,
        t.assignedBy,
        t.products.map((p: Row) => p.name + ' ' + p.quantity + p.unit).join(' / ')
      ])
    )
    count = allowed.length
  } else {
    const allowed = pool.filter((p) => (!group || p.category === group) && p.eligible && p.assignable)
    table(
      w,
      '邀约复核',
      ['日期', '会员编号', '姓名', '脱敏电话', '分组', '待复核原因'],
      [17, 18, 16, 20, 20, 80],
      allowed.map((t) => [
        date,
        t.code,
        t.name,
        mask(t.phone),
        t.categoryName,
        t.items.map((i: Row) => i.reason).join(' / ')
      ])
    )
    count = allowed.length
  }
  requireThat(
    count > 0,
    internal ? '当前分类没有复核记录' : '没有已核验可邀约的记录。暂缓、缺少许可及过期任务不会导出'
  )
  table(
    w,
    '使用范围',
    ['团队', '导出人', '生成时间（UTC）', '范围限制'],
    [20, 16, 32, 62],
    [
      [
        u.teamName,
        u.name,
        new Date().toISOString(),
        '仅用于本次安排，不转发。联系前请查系统内的最新有效任务。'
      ]
    ]
  )
  await log(q, u, '导出邀约名单', date, { confirmed, internal, count, category: group, filter, sku })
  return xlsx(w, (internal ? '内部核对-' : confirmed ? '场次分派-' : '邀约复核-') + (internal ? now : date))
}

function inspectZip(data: Buffer) {
  // Bound the package before ExcelJS parses it. The input lives in memory only.
  const pos = data.lastIndexOf(Buffer.from('504b0506', 'hex'))
  requireThat(pos > 0 && pos + 22 <= data.length, '请上传标准 xlsx 文件')
  let n = data.readUInt16LE(pos + 10),
    at = data.readUInt32LE(pos + 16),
    raw = 0
  requireThat(n > 0 && n <= 300, '工作簿附件过多或压缩格式不支持')
  for (let i = 0; i < n; i++) {
    requireThat(at + 46 <= data.length && data.readUInt32LE(at) === 0x02014b50, '工作簿结构错误')
    const len = data.readUInt16LE(at + 28),
      file = data.subarray(at + 46, at + 46 + len).toString()
    raw += data.readUInt32LE(at + 24)
    requireThat(
      raw <= 48 * 1024 * 1024 && !/externalLinks|vbaProject|xl\/embeddings|(^|\/)\.\.(\/|$)/i.test(file),
      '请去掉外链、宏或过大附件后再导入'
    )
    at += 46 + len + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
}
// Some OOXML writers qualify every SpreadsheetML element with "x:".
// ExcelJS expects the default namespace. Normalize a temporary in-memory copy only.
function compatibleWorkbook(raw: Buffer) {
  const key = 'xl/workbook.xml'
  const head = unzipSync(raw, { filter: (entry) => entry.name === key })[key]
  requireThat(head, '缺少工作簿定义')
  const namespace = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  if (!strFromU8(head).includes(namespace)) return raw
  const parts = unzipSync(raw)
  for (const [name, bytes] of Object.entries(parts)) {
    if (!name.endsWith('.xml') || !name.startsWith('xl/')) continue
    const xml = strFromU8(bytes)
    if (xml.includes(namespace)) {
      const clean = xml
        .replace(namespace, namespace.replace('xmlns:x', 'xmlns'))
        .replace(/<(\/?)x:/g, '<$1')
      parts[name] = strToU8(clean)
    }
  }
  return Buffer.from(zipSync(parts, { level: 1 }))
}
function text(v: ExcelJS.CellValue) {
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 16).replace('T', ' ')
  if (typeof v === 'object') return '【非普通值】'
  return String(v).trim()
}
function read(
  w: ExcelJS.Workbook,
  name: string,
  headers: string[],
  count: number,
  optional: string[] = []
) {
  const s = w.getWorksheet(name)
  requireThat(s && s.rowCount <= count + 1, '缺少“' + name + '”或行数超限')
  const row = s.getRow(1),
    indexes = [...headers, ...optional].map((h) => {
      let found = 0
      row.eachCell((c, i) => {
        if (text(c.value).replaceAll('*', '') === h.replaceAll('*', '')) {
          requireThat(!found, '存在重复表头，请核对列名')
          found = i
        }
      })
      return found
    })
  requireThat(indexes.slice(0, headers.length).every(Boolean), name + '的表头与交接模板不一致')
  const rows: { n: number; cells: string[] }[] = []
  s.eachRow({ includeEmpty: false }, (r, n) => {
    if (n < 2) return
    const cells = indexes.map((i) => (i ? text(r.getCell(i).value) : ''))
    if (cells.some(Boolean)) rows.push({ n, cells })
  })
  return rows
}
export async function importBook(c: Context) {
  const { user: u, raw, q, input, now } = c
  const sign = hash(raw),
    commit = input.get('commit') === '1'
  if (commit) requireThat(Number(input.get('rev')) === u.configRev, '配置已变化，请重新预览', 409)
  const prior = await q.one('SELECT counts FROM imports WHERE team=$1 AND digest=$2', [u.team, sign])
  if (prior)
    return {
      members: prior.counts.members,
      rows: prior.counts.rows,
      cutoff: prior.counts.cutoff,
      totals: prior.counts.totals,
      duplicate: true
    }
  const w = new ExcelJS.Workbook()
  try {
    inspectZip(raw)
    await w.xlsx.load(compatibleWorkbook(raw) as any, {
      ignoreNodes: [
        'dataValidations',
        'conditionalFormatting',
        'pageSetup',
        'drawing',
        'sheetViews',
        'sheetProtection',
        'printOptions'
      ]
    })
  } catch {
    requireThat(false, '无法读取工作簿，请使用无宏、无外链、未加密的标准 xlsx 模板')
  }
  const { areas } = await areaOptions(q, u.team)
  const people = read(w, '会员档案', memberHeaders(c), 3000, optionalAddress),
    rules = u.settings.importRules
  const stocks = read(w, w.getWorksheet('期初存货') ? '期初存货' : '期初余额', stockHeaders, 30000)
  const staff = await q.rows('SELECT id,name FROM staff WHERE team=$1 AND active', [u.team])
  const existing = await q.rows('SELECT code,phone FROM members WHERE team=$1', [u.team])
  const codes = new Set(existing.map((r) => r.code)),
    phones = new Set(existing.map((r) => r.phone))
  const products = new Map(u.settings.products.map((p) => [p.id, p]))
  const errors: string[] = [],
    warnings: string[] = [],
    members: Row[] = [],
    positions: Row[] = []
  const byCode = new Map<string, Row>(),
    used = new Set<string>(),
    bySku: Row = Object.create(null)
  if (!people.length) errors.push('会员档案是空的，请先填写交接资料')
  for (const { n, cells } of people) {
    const [code, name, phone, joined0, group, operator] = cells,
      [proof, src, areaName, address] = cells.slice(-4),
      joined = joined0.slice(0, 10)
    const err = (s: string) => errors.push('会员档案第 ' + n + ' 行 · ' + s)
    if (cells.includes('【非普通值】') || cells.some((v) => v.length > 160))
      err('请仅粘贴普通值并缩短长文本')
    if (!/^[0-9A-Za-z\u3400-\u9fff_.-]{1,32}$/.test(code) || !name || name.length > 60 || !src)
      err('请核对会员编号、姓名和来源')
    if (![u.team, u.teamName].includes(group)) err('所属小组不符')
    if (byCode.has(code) || codes.has(code)) err('会员编号重复或已有档案')
    if (phone && !/^[0-9]{7,15}$/.test(phone)) err('联系电话无效')
    if (phone && phones.has(phone)) warnings.push('会员档案第 ' + n + ' 行 · 同号多档，需核实')
    if (phone) phones.add(phone)
    if (joined && (!day.safeParse(joined).success || joined > now)) err('入会日期无效')
    const owners: string[] = []
    for (const label of operator
      .split(/[、,，/]/)
      .map((x) => x.trim())
      .filter(Boolean)) {
      const matches = staff.filter((s) => s.name === label || s.id === label)
      if (matches.length !== 1 || owners.includes(matches[0].id)) err('负责人无法唯一匹配或重复')
      else owners.push(matches[0].id)
    }
    const consent: Row = {}
    for (const [index, channel] of u.settings.channels.entries()) {
      const v = cells[6 + index]
      if (!v) continue
      if (![rules.allowed, ...rules.denied].includes(v) || (v === rules.allowed && !proof))
        err('请核对邀约许可或凭据')
      if (channel.active) consent[channel.id] = { allowed: v === rules.allowed, evidence: proof }
      else if (v === rules.allowed) err('该联系渠道未启用')
    }
    const area = areas.find((a) => a.active && a.name === areaName)
    if (areaName && !area) err('配送片区不存在或已停用，请先在设置中维护')
    if ((areaName || address) && !canAddress(u)) err('当前无配送地址权限')
    const field = u.settings.fields.find((f) => f.active && f.id === workflow.addressField)
    if (field?.required && !address) err('配送地址必填')
    if (address && field?.choices.length && !field.choices.includes(address)) err('请检查配送地址的选项')
    const item = {
      id: uid(),
      code,
      name,
      phone,
      joined: joined || null,
      owners,
      consent,
      src,
      area_id: area?.id || '',
      profile: address ? { [workflow.addressField]: address } : {}
    }
    members.push(item)
    byCode.set(code, item)
  }
  let cutoff = ''
  for (const { n, cells } of stocks) {
    const [code, sku, qty, state, at, src, who, checked] = cells
    const err = (s: string) => errors.push('期初存货第 ' + n + ' 行 · ' + s)
    const member = byCode.get(code),
      product = products.get(sku)
    if (!member || !product) err('会员编号或产品编码不存在')
    if (cells.includes('【非普通值】') || cells.some((v) => v.length > 160))
      err('请粘贴普通值，禁止公式或超长文本')
    if (!/^\d{1,8}$/.test(qty) || state !== rules.approved || !who || !src)
      err('需' + rules.approved + '、非负整数、核对人和来源，未知数量不能以 0 代替')
    if (!day.safeParse(checked.slice(0, 10)).success || checked.slice(0, 10) > now) err('请核对核对日期')
    const ts = Date.parse(at.replace(' ', 'T') + ':00+08:00')
    if (
      !/^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d$/.test(at) ||
      !day.safeParse(at.slice(0, 10)).success ||
      !Number.isFinite(ts) ||
      ts > Date.now()
    )
      err('截止时间应为过去的北京时间，精确到分钟')
    if (member?.joined && at.slice(0, 10) < member.joined) err('截止时间早于入会日')
    if (cutoff && cutoff !== at) err('截止时点未统一')
    cutoff = at
    const k = code + '/' + sku
    if (used.has(k)) err('会员和产品组合重复')
    used.add(k)
    if (product && member) {
      positions.push({ member: member.id, sku, qty: Number(qty), src, who, checked: checked.slice(0, 10) })
      bySku[sku] = (bySku[sku] || 0) + (Number(qty) || 0)
    }
  }
  const counts = {
    members: people.length,
    rows: stocks.length,
    cutoff,
    totals: Object.entries(bySku).map(([sku, qty]) => ({
      name: products.get(sku)?.name,
      unit: products.get(sku)?.unit,
      qty
    }))
  }
  const ts = commit ? Number((input.get('digest') || '').split('.')[0]) : Date.now()
  const proof = previewProof(c, sign, members, warnings, ts)
  if (commit)
    requireThat(
      ts > 0 && Date.now() - ts < 15 * 60 * 1000 && ts <= Date.now() && input.get('digest') === proof,
      '文件、负责人或预览凭据已变化，请重新选择并预览',
      409
    )
  const summary = {
    ...counts,
    digest: proof,
    rev: u.configRev,
    errors: errors.slice(0, 25),
    errorCount: errors.length,
    warnings: warnings.slice(0, 20),
    warningCount: warnings.length
  }
  if (!commit) return summary
  requireThat(!errors.length, '存在待核错误，请重新预览', 409)
  requireThat(!warnings.length || input.get('ack') === '1', '请先核对共用号码')
  const importedAt = cutoff ? cutoff.replace(' ', 'T') + ':00+08:00' : null
  await q.run(
    `INSERT INTO members(team,id,code,name,phone,joined,owners,consent,cutoff,area_id,profile)
   SELECT $1,r.id,r.code,r.name,r.phone,r.joined,r.owners,r.consent,$3::timestamptz,r.area_id,r.profile
   FROM jsonb_to_recordset($2::jsonb) AS r(id text,code text,name text,phone text,joined date,owners text[],consent jsonb,area_id text,profile jsonb)`,
    [u.team, json(members), importedAt]
  )
  await q.run(
    `INSERT INTO positions(team,member,sku,qty) SELECT $1,r.member,r.sku,r.qty
   FROM jsonb_to_recordset($2::jsonb) AS r(member text,sku text,qty int)`,
    [u.team, json(positions)]
  )
  const provenance = {
    ...counts,
    files: members.map((m) => ({ code: m.code, src: m.src })),
    items: positions
  }
  await q.run('INSERT INTO imports(team,digest,actor,counts) VALUES($1,$2,$3,$4)', [
    u.team,
    sign,
    u.id,
    json(provenance)
  ])
  await log(q, u, '导入期初', sign, counts)
  return { ...summary, committed: true }
}

export async function inventoryExport(c: Context) {
  const { user: u, q, now } = c
  const records = await q.rows('SELECT id,name,code,archived FROM members WHERE team=$1 ORDER BY code', [
    u.team
  ])
  const lines = await q.rows(`SELECT member,sku,qty FROM positions WHERE team=$1 ORDER BY member,sku`, [
    u.team
  ])
  const quantities = new Map<string, Map<string, number>>()
  const byProduct = new Map<string, { count: number; qty: number }>()
  for (const row of lines) {
    if (!quantities.has(row.member)) quantities.set(row.member, new Map())
    quantities.get(row.member)!.set(row.sku, row.qty)
    const p = byProduct.get(row.sku) || { count: 0, qty: 0 }
    p.count++
    p.qty += row.qty
    byProduct.set(row.sku, p)
  }
  const w = workbook(),
    products = u.settings.products.filter((p) => p.active || byProduct.has(p.id))
  const goods = table(
    w,
    '当前可提',
    ['会员编号', '姓名', '档案状态', ...products.map((p) => p.name + '（' + p.unit + '）')],
    [18, 16, 15, ...products.map((p) => Math.max(16, p.name.length * 2 + 9))],
    records.map((r: Row) => [
      r.code,
      r.name,
      r.archived ? '归档' : '在册',
      ...products.map((p) => quantities.get(r.id)?.get(p.id) ?? null)
    ])
  )
  goods.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }]
  table(
    w,
    '商品核对',
    ['产品编码', '品种', '库存单位', '有记录会员数', '待核会员数', '可提总量'],
    [16, 26, 14, 18, 18, 18],
    products.map((p) => {
      const v = byProduct.get(p.id)
      return [p.id, p.name, p.unit, v?.count || 0, records.length - (v?.count || 0), v?.qty || 0]
    })
  )
  table(
    w,
    '交接说明',
    ['项目', '核对口径'],
    [22, 95],
    [
      ['生成时点', stampCN() + ' 北京时间，' + u.teamName + '，' + u.name + ' 导出。仅供组长内部核对。'],
      ['当前快照', '包含归档会员，按各产品最小单位统计。0 表示已确认已取完，空白表示未核实。']
    ]
  )
  await log(q, u, '导出当前存货', now, { members: records.length, positions: lines.length })
  return xlsx(w, '本组存货-' + now)
}
