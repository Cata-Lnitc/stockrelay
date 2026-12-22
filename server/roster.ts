import { notifyTask, retire } from './alerts.ts'
import { visit, invalidateInvitations } from './workflow.ts'
import { z } from 'zod'
import { day, gap, json, key, log, nameText, nextDay, requireThat, revCheck, stampCN, uid } from './core.ts'
import type { DB, Query, Row } from './db.ts'
import { permissionList } from './policy.ts'
import type { Settings, facts } from './policy.ts'
import type { Actor, Context } from './core.ts'
import { getMember, checkOwners } from './members.ts'

type Fact = (typeof facts)[number]
export type Signals = Record<Fact, boolean>
export function classify(settings: Settings, signals: Signals) {
  return settings.categories.find(
    (c) =>
      c.active &&
      (!c.assignable ||
        (signals.eligible && !signals.recent && settings.rules.required.every((k) => signals[k]))) &&
      c.all.every((k) => signals[k]) &&
      (!c.any.length || c.any.some((k) => signals[k]))
  )
}
const elapsed = (d: string | null, now: string, period: number) => d != null && gap(d, now) < period
export async function compute(q: Query, u: Actor, now: string, specific?: string | string[]) {
  const scope = specific === undefined ? null : Array.isArray(specific) ? specific : [specific]
  if (scope && !scope.length) return []
  const cfg = u.settings,
    t = cfg.thresholds
  const data = await q.rows(
    `WITH purchases AS (
   SELECT member,sku,COUNT(DISTINCT id)::int AS cnt FROM current_purchases
   WHERE team=$1 AND day BETWEEN $2 AND $3 AND qty>0
     AND ($4::text[] IS NULL OR member=ANY($4::text[]))
   GROUP BY member,sku)
   SELECT p.member,p.sku,p.qty,p.home_days,p.observed::text,p.delivered::text,greatest(max(p.delivered) over (partition by p.member),x.last_delivery)::text AS last_ship,m.name,m.rev,m.code,m.owners,m.consent,m.paused,
    m.last_contact::text,m.phone,coalesce(o.cnt,0) AS purchases
   FROM current_positions p JOIN members m ON p.team=m.team AND p.member=m.id
     LEFT JOIN purchases o ON o.member=m.id AND o.sku=p.sku
     LEFT JOIN (SELECT member,max(last_delivery) AS last_delivery FROM actual_cross_delivery WHERE team=$1 GROUP BY member) x ON x.member=p.member
   WHERE p.team=$1 AND NOT m.archived AND ($4::text[] IS NULL OR p.member=ANY($4::text[])) ORDER BY m.code,p.sku`,
    [u.team, nextDay(now, 1 - t.window), now, scope]
  )
  const rows = new Map<string, Row>()
  const products = new Map(cfg.products.map((p) => [p.id, p]))
  const levels = cfg.categories
    .filter((c) => c.active)
    .sort((a, b) => Number(b.assignable) - Number(a.assignable))
  for (const r of data) {
    const p = products.get(r.sku)
    if (!p?.watch || !p.active) continue
    const channels = cfg.channels
      .filter((c) => c.active && r.consent[c.id]?.allowed === true && r.consent[c.id]?.evidence)
      .map((c) => c.id)
    const low = r.qty <= (p.low ?? t.low)
    const frequent = r.purchases >= t.orders
    const known =
      r.home_days !== null &&
      !!r.observed &&
      gap(r.observed, now) >= 0 &&
      gap(r.observed, now) <= t.fresh &&
      (!r.delivered || r.observed >= r.delivered)
    const remaining = known ? Math.max(0, r.home_days - gap(r.observed, now)) : null
    const soon = remaining !== null && remaining <= t.home
    const recent = elapsed(r.last_ship, now, t.deliveryCooldown) || elapsed(r.last_contact, now, t.cooldown)
    const eligible = !r.paused && channels.length > 0 && !!r.phone && !recent
    const signals = {
      known,
      soon,
      eligible,
      entitled: r.qty > 0,
      zero: r.qty === 0,
      low,
      frequent,
      recent,
      due: !known && (low || frequent)
    }
    const category = classify(cfg, signals)
    if (!category || (category.assignable && !eligible)) continue
    const priority = levels.findIndex((c) => c.id === category.id)
    const reasons = [
      p.name + '可提 ' + r.qty + p.unit,
      known ? '家中约余 ' + remaining + ' 天' : '家中余量待核',
      frequent ? '近 ' + t.window + ' 天购买 ' + r.purchases + ' 次' : '',
      recent ? '近期已联系或交付' : ''
    ].filter(Boolean)
    const hits = cfg.reviewFilters.filter((f) => f.active && signals[f.fact]).map((f) => f.id)
    const detail = {
      sku: p.id,
      hits,
      reason: reasons.join(' · '),
      category: category.name,
      categoryId: category.id,
      priority,
      remaining,
      focus: category.assignable && eligible,
      productName: p.name,
      unit: p.unit,
      quantity: r.qty
    }
    const row = rows.get(r.member) || {
      id: r.member,
      code: r.code,
      name: r.name,
      phone: r.phone,
      owners: r.owners,
      rev: r.rev,
      items: [],
      priority: Infinity
    }
    row.items.push(detail)
    if (priority < row.priority) {
      Object.assign(row, {
        category: category.id,
        categoryName: category.name,
        priority,
        assignable: category.assignable && eligible,
        channels: eligible ? channels : [],
        remaining,
        eligible,
        hold: r.paused
          ? '暂停联系'
          : !channels.length
            ? '无有效邀约许可'
            : !r.phone
              ? '无联系电话'
              : recent
                ? '暂缓联系'
                : ''
      })
    }
    rows.set(r.member, row)
  }
  return Array.from(rows.values()).sort(orderCandidates)
}
function orderCandidates(a: Row, b: Row) {
  return (
    a.priority - b.priority ||
    (a.remaining ?? Infinity) - (b.remaining ?? Infinity) ||
    a.code.localeCompare(b.code)
  )
}
export async function assignments(
  q: Query,
  u: Actor,
  now: string,
  date: string | null,
  ownOnly = false,
  items?: Row[]
) {
  const rows = await q.rows(
    `SELECT a.id,a.member,a.day::text,a.reasons,a.owner_id,a.event,a.channel,a.instructions,a.state,a.member_rev,a.config_rev,
   m.rev,m.name,m.code,m.phone,s.name AS assigned,s.active,s.owner,s.administrator,s.role,
   author.name AS assigned_by,a.updated
   FROM appointments a JOIN members m ON a.member=m.id AND m.team=a.team JOIN staff s ON s.team=a.team AND s.id=a.owner_id
   LEFT JOIN staff author ON author.team=a.team AND author.id=a.actor
   WHERE a.team=$1 AND (a.day=$2 OR ($2::date IS NULL AND a.day>=$4 AND a.state=ANY($5::text[]))) AND NOT m.archived AND ($3::text IS NULL OR a.owner_id=$3)
   ORDER BY a.updated DESC`,
    [
      u.team,
      date,
      ownOnly ? u.id : null,
      now,
      u.settings.taskStates.filter((s) => s.active && s.open).map((s) => s.id)
    ]
  )
  if (!rows.length) return []
  // Employee requests only evaluate the members already assigned to that authenticated account.
  const signal =
    items ||
    (await compute(
      q,
      u,
      now,
      rows.map((r) => r.member)
    ))
  const byId = new Map(signal.map((r) => [r.id, r]))
  const result = []
  for (const a of rows) {
    const state = u.settings.taskStates.find((s) => s.id === a.state)
    const row = byId.get(a.member)
    const sent = new Set<string>(a.reasons.filter((p: Row) => p.focus !== false).map((p: Row) => p.sku))
    const products: Row[] = (row?.items || []).filter((p: Row) => p.focus && sent.has(p.sku))
    const current =
      products.length > 0 &&
      products.length === sent.size &&
      !!state?.open &&
      state.active &&
      a.member_rev === a.rev &&
      a.config_rev === u.configRev &&
      a.active &&
      a.day >= now &&
      permissionList(u.settings, a.role, a.owner || a.administrator, u.personal).includes('task.read') &&
      !!row?.assignable &&
      row.channels.includes(a.channel)
    if (ownOnly && !current) continue
    result.push({
      id: a.id,
      member: a.member,
      name: a.name,
      code: a.code,
      day: a.day,
      owner: a.owner_id,
      assigned: a.assigned,
      assignedBy: a.assigned_by || '本组管理者',
      event: a.event,
      channel: a.channel,
      instructions: a.instructions,
      state: a.state,
      active: current,
      stateName: state?.open && !current ? '需重新核验' : state?.name || '已停用',
      updated: a.updated,
      ...(current
        ? {
            phone: a.phone,
            // Only display the products for this assignment. Never pass the roster row or its reasons.
            products: products.map((p: Row) => ({
              sku: p.sku,
              name: p.productName,
              unit: p.unit,
              quantity: p.quantity
            }))
          }
        : {}),
      ...(ownOnly ? {} : { canFinish: !!state?.open })
    })
  }
  return result
}
// Match the product and the stock condition on the same line before grouping.
export function byFilter(records: Row[], filter: string, sku = '') {
  if (!filter && !sku) return records
  const result: Row[] = []
  for (const row of records) {
    const items: Row[] = row.items.filter(
      (p: Row) => (!sku || p.sku === sku) && (!filter || p.hits.includes(filter))
    )
    if (!items.length) continue
    const top = items.reduce((a, b) => (a.priority <= b.priority ? a : b))
    result.push({
      ...row,
      items,
      category: top.categoryId,
      categoryName: top.category,
      priority: top.priority,
      assignable: top.focus,
      remaining: top.remaining
    })
  }
  return result.sort(orderCandidates)
}
export async function getRoster(c: Context) {
  const { q, user: u, now, input } = c
  const date = day.parse(input.get('day') || nextDay(now))
  const all = await compute(q, u, now)
  const tasks = await assignments(q, u, now, date, false, all)
  const items = byFilter(all, '', input.get('sku') || '')
  const notice = await noticeFor(q, u, now)
  const info: Row = {},
    filters: Row = {}
  for (const f of u.settings.reviewFilters.filter((f) => f.active))
    filters[f.id] = byFilter(items, f.id).length
  const pool = byFilter(items, input.get('filter') || '')
  for (const item of pool) info[item.category] = (info[item.category] || 0) + 1
  const category = input.get('category')
  const shown = category ? pool.filter((i) => i.category === category) : pool
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .parse(input.get('page') || 1)
  return {
    date,
    items: shown.slice((page - 1) * 40, page * 40),
    total: shown.length,
    all: pool.length,
    rawCount: items.length,
    filters,
    page,
    size: 40,
    counts: info,
    tasks,
    notice: notice || null
  }
}
export async function myTasks({ user: u, q, input, now }: Context) {
  requireThat(
    [...input.keys()].every((k) => k === 'day') && input.getAll('day').length <= 1,
    '仅可按日期查看本人任务',
    403
  )
  const date = day.parse(input.get('day') || nextDay(now))
  return { date, tasks: await assignments(q, u, now, date, true) }
}
export async function assign(c: Context) {
  const { body, q, user: u, now } = c
  const d = z
    .object({
      member: nameText,
      rev: z.number().int(),
      configRev: z.number().int(),
      day: day,
      owner: nameText,
      event: nameText,
      channel: key,
      sku: key.optional(),
      filter: key.optional(),
      instructions: z.string().trim().max(140).default(''),
      replace: z.string().optional(),
      updated: z.string().optional()
    })
    .strict()
    .parse(body)
  requireThat(d.day >= now, '不可分派到过去的场次')
  const m = await getMember(q, u, d.member, true)
  revCheck(m.rev, d.rev)
  revCheck(u.configRev, d.configRev)
  const row = byFilter(await compute(q, u, now, d.member), d.filter || '', d.sku)[0]
  requireThat(
    row?.assignable && row.channels.includes(d.channel),
    '会员情况或联系许可已变更，不能分派',
    409
  )
  await checkOwners(q, u, [d.owner])
  const recipient = await q.one(
    'SELECT owner, administrator, role FROM staff WHERE team=$1 AND id=$2 AND active',
    [u.team, d.owner]
  )
  requireThat(
    recipient &&
      permissionList(
        u.settings,
        recipient.role,
        recipient.owner || recipient.administrator,
        u.personal
      ).includes('task.read'),
    '该账号不能接收任务'
  )
  const saved = await q.one(
    'SELECT id,updated,state,attendance FROM appointments WHERE team=$1 AND member=$2 AND day=$3',
    [u.team, d.member, d.day]
  )
  requireThat(
    (!saved && !d.replace) ||
      (saved && saved.id === d.replace && new Date(saved.updated).toISOString() === d.updated),
    '该会员的分派已变化，请刷新后核对',
    409
  )
  requireThat(!saved?.attendance, '该场次已有到场记录，请在到场核实中处理', 409)
  const state = u.settings.taskStates.find((s) => s.active && s.open)!
  const id = saved?.id || uid()
  await q.run(
    `INSERT INTO appointments(team,id,member,day,owner_id,event,channel,instructions,state,member_rev,config_rev,reasons,actor)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
   ON CONFLICT(team,member,day) DO UPDATE SET owner_id=EXCLUDED.owner_id,event=EXCLUDED.event,channel=EXCLUDED.channel,
   instructions=EXCLUDED.instructions,state=EXCLUDED.state,member_rev=EXCLUDED.member_rev,config_rev=EXCLUDED.config_rev,
   reasons=EXCLUDED.reasons,actor=EXCLUDED.actor,updated=clock_timestamp()`,
    [
      u.team,
      id,
      d.member,
      d.day,
      d.owner,
      d.event,
      d.channel,
      d.instructions,
      state.id,
      m.rev,
      u.configRev,
      json(row.items.filter((p: Row) => p.focus)),
      u.id
    ]
  )
  await notifyTask(c, 'invite', id, d.owner, d.day)
  await log(q, u, saved ? '重新分派' : '安排邀约', id, {
    owner: d.owner,
    day: d.day,
    products: row.items.filter((p: Row) => p.focus).map((p: Row) => p.sku)
  })
  return { id }
}
export async function finish(c: Context) {
  const { q, user: u, body, params } = c
  const changed = u.settings.taskStates.find((s) => s.id === body.state && s.active && !s.open)
  requireThat(changed, '请选择有效的处理结果')
  const task = await q.one('SELECT * FROM appointments WHERE team=$1 AND id=$2 FOR UPDATE', [
    u.team,
    params.id
  ])
  requireThat(task && u.settings.taskStates.some((s) => s.id === task.state && s.open), '任务已处理', 409)
  requireThat(new Date(task.updated).toISOString() === body.updated, '任务已变更，请刷新', 409)
  if (changed.contacted || changed.decline) {
    const m = await getMember(q, u, task.member, true)
    await invalidateInvitations(q, u.team, m.id)
    const consent = m.consent
    if (changed.decline) consent[task.channel] = { allowed: false, evidence: c.now + ' 已撤回' }
    await q.run(
      'UPDATE members SET last_contact=$3,consent=$4,rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2',
      [u.team, m.id, c.now, json(consent)]
    )
  }
  await q.run(
    'UPDATE appointments SET state=$3,attendance=$4,visit_rev=visit_rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2',
    [u.team, task.id, changed.id, changed.booksVisit ? visit.pending.id : '']
  )
  await retire(q, u.team, 'invite', task.id)
  await log(q, u, '邀约结果', task.id, { state: changed.name })
  return { done: true }
}
export async function tick(db: DB, at = stampCN()) {
  // DB date key makes repeated ticks idempotent. A delayed start catches up within the same day.
  await db.run(
    `INSERT INTO notices(team,day) SELECT id,$1::date FROM teams
    WHERE config->'thresholds'->>'at' <= $2 ON CONFLICT DO NOTHING`,
    [at.slice(0, 10), at.slice(11)]
  )
}
function noticeFor(q: Query, u: Actor, now: string) {
  return q.one(
    `SELECT r.seen,n.created FROM notices n
   LEFT JOIN notice_reads r ON r.team=n.team AND r.day=n.day AND r.actor=$3
   WHERE n.team=$1 AND n.day=$2`,
    [u.team, now, u.id]
  )
}
export async function inbox({ q, user: u, now }: Context) {
  const notice = await noticeFor(q, u, now)
  return { notice: notice || null, now }
}
export async function seen({ q, user: u, now }: Context) {
  requireThat(u.owner, '仅本组全权账号可将晚会提醒标为已阅', 403)
  await q.run(
    `INSERT INTO notice_reads(team,day,actor)
    SELECT team,day,$3 FROM notices WHERE team=$1 AND day=$2 ON CONFLICT DO NOTHING`,
    [u.team, now, u.id]
  )
  return { done: true }
}
