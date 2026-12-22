import { z } from 'zod'
import { day, json, key, log, once, qty, requireThat, revCheck, safeList, uid } from './core.ts'
import type { Query, Row } from './db.ts'
import type { Actor, Context } from './core.ts'
import { delivery, rules, invalidateInvitations } from './workflow.ts'
import { getMember } from './members.ts'

const quantity = z.number().int().min(0).max(1000000)
const line = z
  .object({
    sku: key,
    qty: quantity,
    give: quantity.default(0),
    actual: key.optional(),
    actualQty: qty.optional(),
    toSku: key.optional(),
    toQty: qty.optional(),
    hand: quantity.default(0),
    homeDays: quantity.nullable().optional()
  })
  .strict()
export const order = z
  .object({
    kind: key,
    member: z.string().min(1).max(80),
    rev: z.number().int(),
    configRev: z.number().int(),
    day,
    ticket: z.string().trim().max(64).default(''),
    reason: z.string().trim().max(400).default(''),
    source: z.string().max(80).default(''),
    bundle: key.optional(),
    sets: qty.optional(),
    lines: z.array(line).min(1).max(80),
    requestId: z.string().min(12).max(128)
  })
  .strict()
type Order = z.infer<typeof order>

type Move = {
  sku: string
  delta: number
  delivered: number
  actual: string
  purchased: number
  detail: Row
}

// A return always belongs to a specific product on a non-reversed original.
export async function returnSources(q: Query, u: Actor, member: string) {
  return q.rows(
    `SELECT id,number,day::text,
      jsonb_agg(jsonb_build_object('sku',sku,'label',label,'unit',unit,'qty',qty) ORDER BY sku) AS lines
    FROM current_purchases WHERE team=$1 AND member=$2 AND qty>0 GROUP BY id,number,day,created ORDER BY created DESC`,
    [u.team, member]
  )
}
export async function billList(q: Query, u: Actor, id: string) {
  return q.rows(
    `SELECT b.id,b.number,b.ticket,b.actor,a.name AS operator,b.day::text,b.created,b.mode,b.label,
    b.reason,b.data,b.reverse_of,r.id AS reversed_by,
    src.number AS linked,coalesce((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.line) FROM movements l
      WHERE l.team=b.team AND l.bill=b.id),'[]'::jsonb) AS lines
    FROM bills b JOIN staff a ON a.team=b.team AND a.id=b.actor
    LEFT JOIN bills r ON r.team=b.team AND r.reverse_of=b.id LEFT JOIN bills src ON b.team=src.team AND src.id=b.source
    WHERE b.team=$1 AND b.member=$2 ORDER BY b.created DESC LIMIT 100`,
    [u.team, id]
  )
}
function prepare(d: Order, u: Actor, mode: string) {
  if (d.bundle) {
    requireThat(mode === 'sale' && d.sets, '套装只能用于新购')
    const b = u.settings.bundles.find((b) => b.active && b.id === d.bundle)
    requireThat(
      b &&
        b.lines.length === d.lines.length &&
        b.lines.every((l) => d.lines.some((x) => x.sku === l.sku && x.qty === l.qty * d.sets!)),
      '套装内容已变化，请重选'
    )
  }
  const list: Move[] = []
  const product = (id: string) => {
    const p = u.settings.products.find((p) => p.id === id)
    requireThat(p, '找不到产品，请先检查配置')
    return p
  }
  for (const item of d.lines) {
    const p = product(item.sku)
    const { sku, qty, give, hand } = item
    requireThat(qty > 0 || mode === 'adjust', '数量须大于零')
    requireThat((mode === 'swap' || give <= qty) && hand <= qty, '当场交付或退回数量超限')
    requireThat(!give || ['sale', 'gift', 'swap'].includes(mode), '此项无当场交付')
    requireThat(!hand || mode === 'return', '请检查实物退回数量')
    requireThat(mode === 'pickup' || (!item.actual && !item.actualQty), '只有提取存货可记录不同实交品')
    requireThat(mode === 'swap' || (!item.toSku && !item.toQty), '未选择换货折算')
    const detail = { ...item }
    switch (mode) {
      case 'sale':
      case 'gift':
        requireThat(p.active, '产品已停用')
        list.push({
          sku,
          delta: qty - give,
          delivered: give,
          actual: sku,
          purchased: mode === 'sale' ? qty : 0,
          detail
        })
        break
      case 'pickup': {
        const actual = item.actual || sku,
          n = item.actualQty || qty
        requireThat(
          actual === sku ? n === qty : !!(item.actualQty && d.reason && product(actual).active),
          '实交品种不同时请填写实交数量及原因，同品种数量须一致'
        )
        list.push({ sku, delta: -qty, delivered: n, actual, purchased: 0, detail })
        break
      }
      case 'swap': {
        requireThat(
          item.toSku && item.toQty && item.toSku !== sku && product(item.toSku).active,
          '请选择不同的换入品种和数量'
        )
        requireThat(give <= item.toQty, '实交不能超过换入量')
        list.push({ sku, delta: -qty, delivered: 0, actual: sku, purchased: 0, detail })
        list.push({
          sku: item.toSku,
          delta: item.toQty - give,
          delivered: give,
          actual: item.toSku,
          purchased: 0,
          detail: { from: sku, qty: item.toQty }
        })
        break
      }
      case 'return':
        list.push({ sku, delta: hand - qty, delivered: -hand, actual: sku, purchased: -qty, detail })
        break
      case 'adjust':
        list.push({ sku, delta: 0, delivered: 0, actual: sku, purchased: 0, detail })
        break
      default:
        requireThat(false, '不支持此库存操作')
    }
  }
  requireThat(safeList(list.map((m) => m.sku)), '同一产品请合并为一行，换出与换入产品不能重复')
  return list
}
async function writeBill(
  c: Context,
  d: Omit<Order, 'lines'>,
  label: string,
  mode: string,
  moves: Move[],
  original?: Row
) {
  const { q, user: u } = c
  const product = (sku: string) => u.settings.products.find((p) => p.id === sku)!
  const id = uid()
  const counter = await q.one('UPDATE teams SET counter=counter+1 WHERE id=$1 RETURNING counter', [u.team])
  const number = 'D' + d.day.replaceAll('-', '') + '-' + String(counter.counter).padStart(5, '0')
  const data = {
    bundle: d.bundle,
    sets: d.sets,
    contact: d.member,
    related: original?.number
  }
  await q.run(
    `INSERT INTO bills(team,id,member,number,ticket,actor,day,kind,label,mode,
    source,reverse_of,reason,data,config_rev) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      u.team,
      id,
      d.member,
      number,
      d.ticket,
      u.id,
      d.day,
      d.kind,
      label,
      mode,
      d.source || null,
      original?.id || null,
      d.reason,
      json(data),
      u.configRev
    ]
  )
  const changes = []
  for (const [idx, m] of moves.entries()) {
    const p = product(m.sku),
      a = product(m.actual)
    const old = await q.one(
      'SELECT qty,home_days,observed::text,delivered::text FROM positions WHERE team=$1 AND member=$2 AND sku=$3 FOR UPDATE',
      [u.team, d.member, m.sku]
    )
    const before = old?.qty ?? 0
    if (mode === 'adjust' && !original) m.delta = m.detail.qty - before
    const after = before + m.delta
    requireThat(
      after >= 0,
      p.name + '可提库存不足，原有 ' + before + p.unit + '，本次需扣 ' + -m.delta + p.unit
    )
    requireThat(after <= 100_000_000, '请检查数量是否合理')
    const touched = !!m.delivered && m.sku === m.actual
    let when = touched && m.delivered > 0 ? d.day : (old?.delivered ?? null)
    let home = touched ? (m.detail.homeDays ?? null) : (old?.home_days ?? null),
      observed = touched ? (home === null ? null : d.day) : (old?.observed ?? null)
    if (original && touched) {
      when = m.detail.previous_delivery
      home = m.detail.previous_days
      observed = m.detail.previous_observed
    }
    if (original && m.detail.detail?.wasUnknown) {
      requireThat(after === 0, '库存已经变动，不能冲正')
      await q.run('DELETE FROM positions WHERE team=$1 AND member=$2 AND sku=$3', [u.team, d.member, m.sku])
    } else {
      await q.run(
        `INSERT INTO positions(team,member,sku,qty,home_days,observed,delivered) VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(team,member,sku) DO UPDATE SET qty=EXCLUDED.qty,home_days=EXCLUDED.home_days,observed=EXCLUDED.observed,
      delivered=EXCLUDED.delivered,updated=clock_timestamp()`,
        [u.team, d.member, m.sku, after, home, observed, when]
      )
    }
    await q.run(
      `INSERT INTO movements(team,bill,line,sku,label,unit,delta,before_qty,after_qty,delivered,actual_sku,actual_name,actual_unit,
      purchased,previous_delivery,previous_days,previous_observed,detail) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        u.team,
        id,
        idx,
        m.sku,
        original ? m.detail.label : p.name,
        original ? m.detail.unit : p.unit,
        m.delta,
        before,
        after,
        m.delivered,
        m.actual,
        original ? m.detail.actual_name : a.name,
        original ? m.detail.actual_unit : a.unit,
        m.purchased,
        old?.delivered || null,
        old?.home_days ?? null,
        old?.observed || null,
        json(original ? { original: original.id } : { ...m.detail, wasUnknown: !old })
      ]
    )
    changes.push({
      sku: m.sku,
      name: p.name,
      unit: p.unit,
      before,
      wasUnknown: !old,
      after,
      delta: m.delta,
      purchased: m.purchased,
      delivered: m.delivered,
      actual: a.name,
      actualUnit: a.unit
    })
  }
  await q.run('UPDATE members SET rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2', [
    u.team,
    d.member
  ])
  await invalidateInvitations(q, u.team, d.member)
  await log(q, u, label, id, { number, member: d.member })
  return { number, id, changes }
}
// Keep entitlements and actual delivery separate. Returns are linked to the
// original sale. At most the physically handed-out stock may come back by hand.
async function checkPhysicalReturns(q: Query, u: Actor, d: Order) {
  for (const item of d.lines.filter((l) => l.hand > 0)) {
    const r = await q.one(
      `SELECT
    coalesce(sum(l.delivered) FILTER(WHERE b.created>=orig.created AND (b.id=orig.id OR b.source=orig.id OR b.mode='pickup')),0)::int AS since,
    coalesce(sum(l.delivered) FILTER(WHERE b.mode IN ('sale','pickup','return')),0)::int AS available
    FROM bills b JOIN bills orig ON b.team=orig.team AND orig.id=$3
    JOIN movements l ON b.team=l.team AND b.id=l.bill
    WHERE b.team=$1 AND b.member=$2 AND l.actual_sku=$4 AND b.reverse_of IS NULL
     AND NOT EXISTS(SELECT 1 FROM bills z WHERE z.team=b.team AND z.reverse_of=b.id)`,
      [u.team, d.member, d.source, item.sku]
    )
    requireThat(
      item.hand <= Math.min(r.since, r.available),
      '实物退回超过可核实交付量。未提取的部分请从存货退回'
    )
  }
}
export async function postBill(c: Context) {
  const d = order.parse(c.body)
  return once(c, d, () => commitBill(c, d))
}
// Only the locked delivery task can create a pickup through this entry point.
// The outer transaction owns the task receipt. Never accept a client-supplied ledger order here.
export async function postDeliveryPickup(
  c: Context,
  task: Row,
  lines: { sku: string; qty: number }[],
  rev: number,
  configRev: number,
  requestId: string
) {
  const choices = c.user.settings.operations.filter((o) => o.active && o.mode === 'pickup')
  const op = choices.find((o) => o.id === rules.deliveryOperation) || choices[0]
  requireThat(op, '提取存货业务已停用，请联系组长')
  const d = order.parse({
    kind: op.id,
    member: task.member,
    rev,
    configRev,
    day: c.now,
    lines,
    requestId,
    reason: '来自配送任务 ' + task.id
  })
  const { id, number, changes } = await commitBill(c, d)
  return {
    id,
    number,
    changes: changes.map(({ sku, name, unit, before, after, delivered }) => ({
      sku,
      name,
      unit,
      before,
      after,
      delivered
    }))
  }
}
async function commitBill(c: Context, d: Order) {
  const { q, user: u } = c
  const op = u.settings.operations.find((o) => o.active && o.id === d.kind)
  requireThat(op, '业务类型已停用或不存在')
  revCheck(u.configRev, d.configRev)
  const m = await getMember(q, u, d.member, true)
  requireThat(!m.archived, '归档会员不可变更库存')
  revCheck(m.rev, d.rev)
  requireThat(d.day <= c.now && (!m.joined || d.day >= m.joined), '请检查日期，不能早于入会日或晚于今天')
  if (m.cutoff) {
    const cutoff = new Date(m.cutoff)
    const cutoffDay = new Date(+cutoff + 8 * 3600_000).toISOString().slice(0, 10)
    requireThat(
      d.day > cutoffDay || (d.day === cutoffDay && d.day === c.now && +cutoff < Date.now()),
      '该日期已计入期初存货，请核对截止时间'
    )
  }
  requireThat(!op.reason || d.reason, '请填写业务依据或说明')
  const later = await q.one('SELECT id FROM bills WHERE team=$1 AND member=$2 AND day>$3 LIMIT 1', [
    u.team,
    d.member,
    d.day
  ])
  requireThat(!later, '此会员已有后续业务，不可直接插入更早的单据')
  const lines = prepare(d, u, op.mode)
  if (op.mode === 'return') {
    const source = (await returnSources(q, u, m.id)).find((b) => b.id === d.source)
    requireThat(source, '请关联有可退数量的新购记录')
    for (const item of d.lines) {
      const available = source.lines.find((l: Row) => l.sku === item.sku)
      requireThat(available && item.qty <= available.qty, '退货产品或数量超出原单可退范围')
    }
    await checkPhysicalReturns(q, u, d)
  } else requireThat(!d.source, '仅退货可以关联原单')
  return writeBill(c, d, op.name, op.mode, lines)
}
export async function reverseBill(c: Context) {
  const { q, user: u } = c
  const input = z
    .object({
      reason: z.string().trim().min(1).max(400),
      rev: z.number().int(),
      requestId: z.string().min(12)
    })
    .strict()
    .parse(c.body)
  return once(c, input, async () => {
    const b = await q.one('SELECT * FROM bills WHERE team=$1 AND id=$2 FOR UPDATE', [u.team, c.params.id])
    requireThat(b && !b.reverse_of, '不能冲正此单')
    const member = await getMember(q, u, b.member, true)
    requireThat(!member.archived, '请先恢复会员')
    revCheck(member.rev, input.rev)
    const related = await q.one(
      `SELECT 1 FROM bills d WHERE d.team=$1 AND (d.reverse_of=$2 OR
     (d.source=$2 AND d.reverse_of IS NULL AND NOT EXISTS(SELECT FROM bills a WHERE a.team=d.team AND a.reverse_of=d.id)))`,
      [u.team, b.id]
    )
    requireThat(!related, '该单已冲正或有后续关联，请先核对关联单')
    const used = await q.one(
      `SELECT 1 FROM bills n JOIN bills orig ON n.team=orig.team AND n.member=orig.member
      WHERE orig.team=$1 AND orig.id=$2 AND n.created>orig.created AND n.reverse_of IS NULL AND
      NOT EXISTS(SELECT FROM bills r WHERE r.team=n.team AND r.reverse_of=n.id)
      AND (n.source=orig.source OR EXISTS(
        SELECT FROM movements x JOIN movements y ON x.team=y.team AND x.sku=y.sku WHERE x.team=n.team AND x.bill=n.id AND y.bill=orig.id))`,
      [u.team, b.id]
    )
    requireThat(!used, '相关产品或原单已有后续变动，请从最近一单开始核查')
    const entries = await q.rows(
      `SELECT *,previous_observed::text AS previous_observed,previous_delivery::text AS previous_delivery FROM movements WHERE team=$1 AND bill=$2 ORDER BY line`,
      [u.team, b.id]
    )
    const moves: Move[] = entries.map((i) => ({
      sku: i.sku,
      delta: -i.delta,
      delivered: -i.delivered,
      actual: i.actual_sku,
      purchased: -i.purchased,
      detail: i
    }))
    // A reversal derives its lines from the locked record, never from client input.
    const d = order.omit({ lines: true }).parse({
      kind: b.kind,
      member: b.member,
      day: c.now,
      source: b.source || '',
      configRev: u.configRev,
      ...input
    })
    const reversal = await writeBill(c, d, '冲正 · ' + b.label, b.mode, moves, b)
    const task = await q.one(
      'UPDATE deliveries SET state=$3,rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND bill=$2 RETURNING id',
      [u.team, b.id, delivery.reversed.id]
    )
    if (task) await log(q, u, '配送提取已冲正', task.id, { bill: b.id, reversal: reversal.id })
    return reversal
  })
}
export async function report(c: Context) {
  const { q, user: u, input } = c
  const date = day.parse(input.get('day') || c.now)
  const bills = await q.rows(
    `SELECT b.id,b.number,b.member,m.name,b.label,b.mode,b.ticket,b.created,
   a.name AS operator,b.reverse_of,COALESCE((SELECT jsonb_agg(jsonb_build_object('product',l.label,'delta',l.delta,'qty',l.delivered,'unit',l.actual_unit,'actual',l.actual_name)
   ORDER BY l.line) FROM movements l WHERE b.team=l.team AND b.id=l.bill),'[]'::jsonb) AS lines
   FROM bills b JOIN members m ON b.team=m.team AND b.member=m.id JOIN staff a ON b.team=a.team AND b.actor=a.id
   WHERE b.team=$1 AND b.day=$2 ORDER BY b.created DESC`,
    [u.team, date]
  )
  const completed = await q.one(
    'SELECT count(*)::integer AS count FROM deliveries WHERE team=$1 AND completed_day=$2 AND state=$3',
    [u.team, date, delivery.done.id]
  )
  const otherDeliveries = await q.rows(
    `SELECT d.id,d.member,m.name,m.code,d.slot,staff.name AS operator,d.instructions,d.outcome,
       d.actual_extras AS items,d.completed_at AS finished,d.state=$3 AS reversed,b.number
     FROM deliveries d
     JOIN members m ON m.team=d.team AND m.id=d.member
     JOIN staff ON staff.team=d.team AND staff.id=d.owner_id
     LEFT JOIN bills b ON d.team=b.team AND d.bill=b.id
     WHERE d.team=$1 AND d.completed_day=$2 AND jsonb_array_length(d.actual_extras)>0
     ORDER BY d.completed_at DESC,d.id`,
    [u.team, date, delivery.reversed.id]
  )
  const members = new Set(bills.map((b) => b.member))
  for (const item of otherDeliveries) if (!item.reversed) members.add(item.member)
  const totals = { count: bills.length, customers: members.size }
  const goods = new Map<string, number>()
  for (const b of bills) {
    for (const l of b.lines)
      if (l.qty)
        goods.set(
          l.actual + '（' + l.unit + '）',
          (goods.get(l.actual + '（' + l.unit + '）') || 0) + l.qty
        )
  }
  return {
    date,
    bills,
    otherDeliveries,
    deliveredTasks: completed.count,
    totals,
    goods: Array.from(goods, ([name, quantity]) => ({ name, quantity }))
  }
}
