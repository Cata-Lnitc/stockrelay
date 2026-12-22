import { integer, product, today, uid } from './work'
import type { Row } from './work'

// Business names, visibility and ordering come from the team policy.
// These local adapters describe inputs for supported inventory effects.
type Layout = {
  qty?: string
  delivery?: string
  exchange?: boolean
  actual?: boolean
  hand?: boolean
  link?: boolean
  bundle?: boolean
}
const forms: Record<string, Layout> = {
  pickup: { qty: '本次提取', actual: true },
  sale: { qty: '新购数量', delivery: '当场拿走', bundle: true },
  gift: { qty: '赠送数量', delivery: '当场拿走' },
  swap: { qty: '换出数量', delivery: '换入后拿走', exchange: true },
  return: { qty: '退货总量', hand: true, link: true },
  adjust: { qty: '核后可提' }
}
export function layout(op?: Row) {
  return op ? forms[op.mode] || {} : {}
}
export function fresh(op: Row, sku: string | undefined, rev: number, configRev: number): Row {
  return {
    kind: op?.id || '',
    memberRev: rev,
    configRev,
    day: today(),
    ticket: '',
    source: '',
    reason: '',
    sets: '1',
    bundle: '',
    lines: layout(op).qty && sku ? [newLine(sku)] : [],
    requestId: uid()
  }
}
export function newLine(sku: string, qty = '') {
  return {
    sku,
    qty,
    give: '',
    hand: '',
    actual: '',
    actualQty: '',
    toSku: '',
    toQty: '',
    pack: false,
    homeDays: '',
    id: uid()
  }
}
export const draftPrefix = (me: Row) => 'stockrelay_draft_v2/' + me.team + '/' + me.id + '/'
// Copy only the current draft schema, including editable quantities. Never post from storage.
export function upgradeDrafts(me: Row, operations: Row[]) {
  if (!me.id || !operations?.length) return
  const old = 'stockrelay_draft_v1/' + me.team + '/' + me.id + '/'
  const project = (from: Row, template: Row) => {
    for (const k of Object.keys(template)) {
      if (typeof from?.[k] === typeof template[k] && typeof template[k] !== 'object') template[k] = from[k]
    }
    return template
  }
  try {
    for (const k of uni.getStorageInfoSync().keys.filter((key: string) => key.startsWith(old))) {
      const v = uni.getStorageSync(k)
      const op = operations.find((o) => o.id === v?.kind)
      const next = draftPrefix(me) + k.slice(old.length)
      if (Array.isArray(v?.lines) && v.lines.length && !uni.getStorageSync(next)) {
        const draft = project(v, fresh(op || {}, undefined, v.memberRev, v.configRev))
        draft.lines = v.lines.map((l: Row) => project(l, newLine('')))
        if (!layout(op).link) draft.source = ''
        uni.setStorageSync(next, draft)
      }
      uni.removeStorageSync(k)
    }
  } catch {
    // A device storage failure must not block login. A later login retries migration.
  }
}
export function units(l: Row) {
  return l.pack ? Number(product(l.sku).pack) : 1
}
export function estimate(l: Row, mode: string, old: number) {
  const count = Number(l.qty) * units(l),
    give = Number(l.give) || 0
  const ops: Record<string, number> = {
    pickup: old - count,
    sale: old + count - give,
    gift: old + count - give,
    return: old - count + Number(l.hand),
    swap: old - count,
    adjust: count
  }
  return ops[mode]
}
export function serialize(d: Row, m: Row, op: Row) {
  const f = layout(op)
  if (!op) throw Error('请先启用一种业务')
  if (f.qty && !d.lines.length) throw Error('请先添加产品')
  if (op.reason && !d.reason.trim()) throw Error('请写明本次业务依据')
  const linked = f.link
  if (linked && !d.source) throw Error('请选择关联原单')
  const lines = d.lines.map((l: Row) => {
    if (!l.sku) throw Error('有未选择的产品')
    const line: Row = {
      sku: l.sku,
      qty: integer(l.qty, product(l.sku).name + '数量', op.mode === 'adjust' ? 0 : 1) * units(l)
    }
    if (f.delivery) line.give = integer(l.give || 0, '拿走数量')
    if (f.hand) line.hand = integer(l.hand || 0, '实物退回')
    if (f.actual && l.actual) {
      line.actual = l.actual
      line.actualQty = integer(l.actualQty, '实交数量', 1)
    }
    if (f.exchange) {
      if (!l.toSku) throw Error('请选择换入产品')
      line.toSku = l.toSku
      line.toQty = integer(l.toQty, '换入数量', 1)
    }
    if (l.homeDays !== '' && !f.exchange && !l.actual) line.homeDays = integer(l.homeDays, '家中余量')
    return line
  })
  return {
    member: m.id,
    rev: d.memberRev,
    configRev: d.configRev,
    kind: d.kind,
    day: d.day,
    ticket: d.ticket.trim(),
    source: linked ? d.source : '',
    reason: d.reason.trim(),
    requestId: d.requestId,
    ...(d.bundle ? { bundle: d.bundle, sets: integer(d.sets, '套数', 1) } : {}),
    lines
  }
}
export function receiptText(member: Row, doc: Row, date: string, op: Row) {
  const rows = [date + '　' + member.name + '（' + member.code + '）', op.name + ' · ' + doc.number]
  for (const l of doc.changes) {
    let name = l.name
    if (l.delivered && name === l.actual && l.delivered > 0) name = '取' + name + l.delivered + l.unit
    else if (l.delivered) name += '，实交' + l.actual + ' ' + l.delivered + l.actualUnit
    rows.push(
      name +
        '（' +
        (l.wasUnknown ? '首次核实' : '原存 ' + l.before + l.unit) +
        '，' +
        (l.after ? '现存 ' + l.after + l.unit : '完') +
        '）'
    )
  }
  return rows.join('\n')
}
