import { z } from 'zod'
import { day, json, key, log, nameText, once, qty, requireThat, revCheck, safeList, uid } from './core.ts'
import type { Context } from './core.ts'
import type { Row } from './db.ts'
import { canAddress } from './areas.ts'
import { notifyTask, retire } from './alerts.ts'
import { getMember } from './members.ts'
import { postDeliveryPickup } from './ledger.ts'
import { permissionList } from './policy.ts'
import { delivery, rules } from './workflow.ts'
import { otherItem, deliveredItem, resolveOther, receiveOther } from './other-goods.ts'

const submission = { requestId: z.string().min(12).max(128) }
const version = z.number().int().positive()
const comment = z.string().trim().max(300).default('')
const planned = z.object({ sku: key, qty }).strict()
const plan = z
  .object({
    ...submission,
    rev: version.optional(),
    member: nameText,
    owner: nameText,
    day,
    slot: z.string().trim().max(50).default(''),
    instructions: comment,
    lines: z.array(planned).max(rules.maxProducts).default([]),
    extras: z.array(otherItem).max(rules.maxProducts).default([])
  })
  .strict()
const receipt = z
  .object({
    ...submission,
    rev: version,
    memberRev: version,
    configRev: version,
    outcome: comment,
    lines: z
      .array(z.object({ sku: key, qty: z.number().int().min(0).max(1000000) }).strict())
      .max(rules.maxProducts)
      .default([]),
    extras: z.array(deliveredItem).max(rules.maxProducts).default([]),
    remainingDay: day.optional()
  })
  .strict()
type Item = z.infer<typeof planned>
type ProductLine = Item & { name: string; unit: string }
export async function requireRecipient(c: Context, id: string, permission: string) {
  const { q, user: u } = c
  const r = await q.one('SELECT role,owner,administrator FROM staff WHERE team=$1 AND id=$2 AND active', [
    u.team,
    id
  ])
  requireThat(
    r && permissionList(u.settings, r.role, r.owner || r.administrator, u.personal).includes(permission),
    '请重新选择有权限的在岗同组人员',
    409
  )
}
function resolveLines(c: Context, lines: Item[]): ProductLine[] {
  requireThat(safeList(lines.map((l) => l.sku)), '同一产品请合并为一行')
  return lines.map((l) => {
    const p = c.user.settings.products.find((p) => p.id === l.sku && p.active)
    requireThat(p, '产品不存在或已经停用，请调整明细', 409)
    return { ...l, name: p.name, unit: p.unit }
  })
}
async function lockTask(c: Context, rev: number) {
  const { user: u, q } = c
  const task = await q.one(
    'SELECT *,day::text AS scheduled FROM deliveries WHERE team=$1 AND id=$2 FOR UPDATE',
    [u.team, c.params.id]
  )
  requireThat(
    task &&
      (u.owner ||
        (task.owner_id === u.id && task.owner_valid) ||
        (task.creator === u.id && task.creator_valid)),
    '无权处理此配送任务',
    403
  )
  requireThat(task.state === delivery.pending.id, '配送已处理，请刷新查看记录', 409)
  revCheck(task.rev, rev)
  return task
}
async function create(c: Context, d: z.infer<typeof plan>, lines: ProductLine[], parent?: Row) {
  const { q, user: u } = c
  const id = uid()
  const extras = resolveOther(c, d.extras)
  await q.run(
    `INSERT INTO deliveries(team,id,member,creator,owner_id,day,slot,lines,instructions,state,parent,extras)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      u.team,
      id,
      d.member,
      parent?.creator_valid ? parent.creator : u.id,
      d.owner,
      d.day,
      d.slot,
      json(lines),
      d.instructions,
      delivery.pending.id,
      parent?.id || null,
      json(extras)
    ]
  )
  await notifyTask(c, 'delivery', id, d.owner, d.day)
  await log(q, u, parent ? '安排余量续送' : '安排配送', id, {
    member: d.member,
    owner: d.owner,
    day: d.day,
    lines: d.lines,
    extras,
    parent: parent?.id
  })
  return id
}
export async function saveDelivery(c: Context) {
  const { q, user: u } = c
  const d = plan.parse(c.body)
  return once(c, { action: 'plan', ...d }, async () => {
    const task = c.params.id ? await lockTask(c, Number(d.rev)) : null
    requireThat(!task || task.member === d.member, '不能更换配送会员，请取消后重新派单', 409)
    const member = await getMember(q, u, d.member, true)
    requireThat(!member.archived, '会员已归档')
    requireThat(d.day >= c.now, '派送日期不能早于今天')
    await requireRecipient(c, d.owner, 'delivery.assign')
    requireThat(d.lines.length + d.extras.length > 0, '请至少添加一种库存产品或其他货物')
    requireThat(d.lines.length + d.extras.length <= rules.maxProducts, '单张配送单明细过多，请拆单派送')
    requireThat(
      !task?.extras?.length || Array.isArray(c.body.extras),
      '本单含其他货物，请刷新到新版后再调整',
      409
    )
    const lines = resolveLines(c, d.lines)
    if (!task) return { id: await create(c, d, lines), rev: 1 }
    const extras = resolveOther(c, d.extras)
    await q.run(
      `UPDATE deliveries SET day=$3,slot=$4,owner_id=$5,owner_valid=true,lines=$6,instructions=$7,extras=$8,
      rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2`,
      [u.team, task.id, d.day, d.slot, d.owner, json(lines), d.instructions, json(extras)]
    )
    await notifyTask(c, 'delivery', task.id, d.owner, d.day)
    await log(q, u, task.owner_id !== d.owner ? '转派配送' : '调整配送', task.id, {
      from: task.owner_id,
      owner: d.owner,
      day: d.day,
      lines: d.lines,
      extras,
      rev: d.rev
    })
    return { id: task.id, rev: task.rev + 1 }
  })
}
export async function cancelDelivery(c: Context) {
  const { q, user: u } = c
  const d = z
    .object({ ...submission, rev: version, reason: z.string().trim().min(1).max(300) })
    .strict()
    .parse(c.body)
  return once(c, { action: 'cancel', ...d }, async () => {
    const t = await lockTask(c, d.rev)
    requireThat(u.owner || (u.id === t.creator && t.creator_valid), '仅派单人或组长可取消配送', 403)
    await q.run(
      'UPDATE deliveries SET state=$3,outcome=$4,rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2',
      [u.team, t.id, delivery.cancel.id, d.reason]
    )
    await retire(q, u.team, 'delivery', t.id)
    await log(q, u, '取消配送', t.id, { reason: d.reason })
    return { done: true }
  })
}
export async function completeDelivery(c: Context) {
  const { q, user: u } = c
  const d = receipt.parse(c.body)
  return once(c, { action: 'receive', ...d }, async () => {
    const t = await lockTask(c, d.rev)
    requireThat(t.owner_id === u.id && t.owner_valid, '只有当前接单人可以确认实送', 403)
    const items = t.lines as ProductLine[]
    const bySku = new Map(d.lines.map((l) => [l.sku, l.qty]))
    requireThat(
      d.lines.length === items.length &&
        bySku.size === items.length &&
        items.every((l) => bySku.has(l.sku) && bySku.get(l.sku)! <= l.qty),
      '请逐项核对实送数量，超出计划须先修改派单明细'
    )
    const actual = d.lines.filter((l) => l.qty > 0)
    const extra = receiveOther(t.extras, d.extras)
    requireThat(actual.length || extra.delivered, '尚未送达任何货物，请改约或保留待派送')
    resolveLines(c, actual)
    const remaining = items.map((l) => ({ ...l, qty: l.qty - bySku.get(l.sku)! })).filter((l) => l.qty > 0)
    const hasRemainder = !!(remaining.length || extra.remaining.length)
    requireThat(!hasRemainder || d.outcome, '未全部送达，请注明差异及剩余安排')
    requireThat(!d.remainingDay || (hasRemainder && d.remainingDay >= c.now), '请核对未送明细及续送日期')
    // One database transaction covers the complete receipt, ledger, stock, audit and any residual task.
    let result
    if (actual.length) {
      result = await postDeliveryPickup(c, t, actual, d.memberRev, d.configRev, d.requestId)
    } else {
      // Confirm the same member/version even for a standalone non-stock receipt.
      revCheck(u.configRev, d.configRev)
      const member = await getMember(q, u, t.member, true)
      requireThat(!member.archived, '会员已归档')
      revCheck(member.rev, d.memberRev)
      result = { id: null, number: null, changes: [] }
    }
    // Keep zero-delivery lines on the receipt without creating zero movements or
    // turning an unverified position into a verified zero.
    const omitted = d.lines.filter((l) => !l.qty).map((l) => l.sku)
    const stockBySku = new Map<string, number>()
    if (omitted.length) {
      for (const row of await q.rows(
        'SELECT sku,qty FROM positions WHERE team=$1 AND member=$2 AND sku=ANY($3::text[])',
        [u.team, t.member, omitted]
      ))
        stockBySku.set(row.sku, row.qty)
    }
    const changes = items.map((l) => {
      const updated = result.changes.find((p) => p.sku === l.sku)
      const unchanged = stockBySku.get(l.sku) ?? null
      const line = updated || {
        sku: l.sku,
        name: l.name,
        unit: l.unit,
        delivered: 0,
        before: unchanged,
        after: unchanged
      }
      return { ...line, planned: l.qty, remaining: l.qty - line.delivered }
    })
    await q.run(
      `UPDATE deliveries SET state=$3,outcome=$4,actual=$5,bill=$6,actual_extras=$7,completed_day=$8,
      completed_at=statement_timestamp(),rev=rev+1,updated=clock_timestamp()
    WHERE team=$1 AND id=$2`,
      [u.team, t.id, delivery.done.id, d.outcome, json(changes), result.id, json(extra.actual), c.now]
    )
    await retire(q, u.team, 'delivery', t.id)
    let remainder = ''
    if (d.remainingDay) {
      const next = {
        requestId: d.requestId,
        member: t.member,
        owner: u.id,
        day: d.remainingDay,
        slot: '',
        instructions: ('余量续送 · ' + d.outcome).slice(0, 300),
        lines: remaining,
        extras: extra.remaining
      }
      remainder = await create(
        c,
        next,
        resolveLines(
          c,
          remaining.map(({ sku, qty }) => ({ sku, qty }))
        ),
        t
      )
    }
    await log(q, u, result.id ? '确认实送并扣减可提库存' : '记录实送，未扣库存', t.id, {
      member: t.member,
      bill: result.id,
      changes,
      extras: extra.actual,
      remainder
    })
    return {
      done: true,
      number: result.number,
      changes,
      extras: extra.actual,
      remainder,
      remainingDay: d.remainingDay || null
    }
  })
}
export async function deliveryList(c: Context, taskId = ''): Promise<Row[]> {
  const { q, user: u } = c
  if (!u.perms.includes('delivery.assign')) return []
  const visible = canAddress(u)
  const rows = await q.rows(
    `WITH scoped AS (
 SELECT d.* FROM deliveries d WHERE d.team=$1 AND
 (($2=d.owner_id AND d.owner_valid) OR ($2=d.creator AND d.creator_valid) OR $3::boolean)
 AND ($4='' OR d.id=$4)),
 listing AS ((SELECT * FROM scoped WHERE state=$5)
 UNION ALL (SELECT * FROM scoped WHERE state<>$5 ORDER BY updated DESC LIMIT 100))
 SELECT d.id,d.member,d.day::text,d.slot,d.instructions,d.lines,d.rev,d.state,d.outcome,d.actual,d.extras,d.actual_extras,d.completed_at,d.updated,d.parent,
  d.owner_id,d.creator,d.owner_valid,d.creator_valid,m.name,m.code,m.rev AS member_rev,
  CASE WHEN d.owner_valid AND d.owner_id=$2 AND d.state=$5 THEN m.phone ELSE '' END AS phone,
  CASE WHEN $6::boolean THEN m.area_id ELSE '' END AS area_id,m.profile->>($7::text) AS address,
  actor.name AS issued,staff.name AS assigned,staff.active,staff.role,staff.owner,staff.administrator,b.number,
  child.id AS remainder,child.day::text AS remainder_day,child.state AS remainder_state
 FROM listing d JOIN members m ON m.team=d.team AND m.id=d.member
 JOIN staff staff ON staff.team=d.team AND staff.id=d.owner_id JOIN staff actor ON actor.team=d.team AND actor.id=d.creator
 LEFT JOIN bills b ON b.team=d.team AND b.id=d.bill LEFT JOIN deliveries child ON child.team=d.team AND child.parent=d.id
 ORDER BY (d.state=$5) DESC,CASE WHEN d.state=$5 THEN d.day END,d.updated DESC`,
    [u.team, u.id, u.owner, taskId, delivery.pending.id, visible, visible ? rules.addressField : null]
  )
  return rows.map(
    ({
      role,
      administrator,
      owner,
      active,
      owner_valid,
      creator_valid,
      owner_id,
      creator,
      assigned,
      issued,
      ...row
    }) => {
      const valid =
        owner_valid &&
        active &&
        permissionList(u.settings, role, owner || administrator, u.personal).includes('delivery.assign')
      const mine = !!valid && owner_id === u.id
      const sent = creator_valid && creator === u.id
      const pending = row.state === delivery.pending.id
      return {
        ...row,
        owner: valid ? owner_id : '',
        assigned: valid ? assigned : '待重新分派',
        issued: creator_valid ? issued : '原派单人',
        mine,
        sent,
        pending,
        canCancel: pending && (sent || u.owner),
        canComplete: pending && mine,
        needsOwner: !valid
      }
    }
  )
}
export async function deliveryDetail(c: Context) {
  const task = (await deliveryList(c, c.params.id))[0]
  requireThat(task, '无权查阅此配送任务', 403)
  const positions = await c.q.rows('SELECT sku,qty FROM positions WHERE team=$1 AND member=$2', [
    c.user.team,
    task.member
  ])
  return { task, positions, configRev: c.user.configRev }
}
