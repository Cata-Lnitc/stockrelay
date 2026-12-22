import { z } from 'zod'
import {
  check,
  json,
  key,
  log,
  mobile,
  nameText,
  qty,
  requireThat,
  revCheck,
  safeList,
  uid
} from './core.ts'
import type { Actor, Context } from './core.ts'
import type { Query, Row } from './db.ts'
import { invalidateInvitations } from './workflow.ts'

// These are protected server capabilities, not user-facing role names.
export const capabilities = {
  'member.read': '查询本组全部会员',
  'member.write': '新增和编辑会员',
  'member.archive': '归档及恢复',
  'member.delete': '删除空档',
  'member.private': '查看内部备注',
  'bill.post': '登记业务',
  'bill.reverse': '冲正业务单',
  'bill.read': '查看库存记录',
  'report.read': '查看日报',
  'inventory.export': '导出全组存货',
  'report.export': '导出日报',
  'roster.read': '晚会候选名单',
  'roster.assign': '确认和分派',
  'roster.export': '导出邀约名单',
  'task.read': '查看本人任务及反馈跟进',
  'delivery.assign': '安排配送及本人签收扣存',
  'import.write': '导入已核资料',
  'audit.read': '操作追溯',
  'settings.write': '管理团队规则',
  'staff.write': '管理账号及授权'
}
// Scoped delivery actions never grant access to general inventory or invitation lists.
const personalAccess = ['delivery.assign', 'member.read', 'task.read']
const ownerOnly = ['settings.write', 'staff.write', 'inventory.export']
export const grantable = Object.keys(capabilities).filter((k) => !ownerOnly.includes(k))
export const features = z.object({ id: key, name: nameText, active: z.boolean().default(true) }).strict()
const product = features.extend({
  unit: z.string().trim().min(1).max(10),
  aliases: z.array(nameText).max(16),
  pack: qty,
  packUnit: nameText,
  low: z.number().int().min(0).max(9999).nullable(),
  watch: z.boolean()
})
const bundle = features.extend({
  lines: z
    .array(z.object({ sku: key, qty }).strict())
    .min(1)
    .max(40)
})
// Business labels are configurable. New stock operations need explicit quantity semantics.
export const modes = ['sale', 'pickup', 'return', 'gift', 'swap', 'adjust'] as const
const operation = features.extend({ mode: z.enum(modes), hint: z.string().max(140), reason: z.boolean() })
const role = features.extend({
  readOnly: z.boolean(),
  permissions: z.array(z.string().refine((s) => grantable.includes(s))).max(grantable.length)
})
// Customer context is descriptive. Pricing and transaction fields stay outside the member schema.
export function isProfileField(f: { id: string; name: string }) {
  const blocked =
    /^(?:unitPrice|salePrice|price|cash|credit|debt|balance|payment|income|amount|cost|profit|paid|refund|receivable|repayment|remittance|settlement|salesTotal|totalPrice)(?:Cents|Yuan)?$/i
  const label =
    /金额|[欠收余还付回汇货退借尾]款|价格|[成售单总定计进原批差]价|收支|收入|预付|预存款|余额|账款|财务|货币|现金|收[帐账]|记[帐账]|应收|实收|欠[费帐账]|支付|结算|分期|销售额|利润|成本|流水账/
  return !blocked.test(f.id) && !label.test(f.name.replace(/\s/g, ''))
}
const profileField = features.extend({
  internal: z.boolean(),
  required: z.boolean(),
  long: z.boolean(),
  choices: z.array(nameText).max(40)
})
const positive = z.number().int().min(1).max(3650)
const thresholds = z
  .object({
    at: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    low: z.number().int().min(0).max(9999),
    home: positive,
    window: positive,
    orders: positive,
    cooldown: z.number().int().min(0).max(365),
    deliveryCooldown: z.number().int().min(0).max(365),
    fresh: positive
  })
  .strict()
// Match against allowed facts only, in configured priority order. No executable expressions.
export const facts = [
  'entitled',
  'low',
  'frequent',
  'known',
  'soon',
  'recent',
  'eligible',
  'zero',
  'due'
] as const
const category = features.extend({
  all: z.array(z.enum(facts)).max(facts.length),
  any: z.array(z.enum(facts)).max(facts.length),
  assignable: z.boolean()
})
const state = features.extend({
  open: z.boolean(),
  contacted: z.boolean(),
  decline: z.boolean(),
  booksVisit: z.boolean().default(false)
})
export const schema = z
  .object({
    products: z.array(product).max(500),
    bundles: z.array(bundle).max(150),
    operations: z.array(operation).min(1).max(60),
    channels: z
      .array(features.extend({ importColumn: nameText.optional() }))
      .min(1)
      .max(20),
    importRules: z
      .object({ approved: nameText, allowed: nameText, denied: z.array(nameText).min(1) })
      .strict(),
    reviewFilters: z.array(features.extend({ fact: z.enum(facts) })).max(16),
    rules: z.object({ required: z.array(z.enum(facts)) }).strict(),
    categories: z.array(category).max(30),
    fields: z.array(profileField).max(48),
    roles: z.array(role).min(1).max(40),
    taskStates: z.array(state).min(2).max(20),
    rolesDefault: key,
    thresholds
  })
  .strict()
export type Settings = z.infer<typeof schema>
export function validateSettings(raw: unknown): Settings {
  const s = schema.parse(raw)
  requireThat(s.fields.every(isProfileField), '资料项可记录会员情况，请勿设置计价、收账或资金统计字段')
  for (const list of [
    s.products,
    s.bundles,
    s.roles,
    s.fields,
    s.reviewFilters,
    s.channels,
    s.operations,
    s.taskStates,
    s.categories
  ]) {
    requireThat(
      safeList(list.map((r) => r.id)) && safeList(list.map((r) => r.name)),
      '同类配置的编号或名称不能重复'
    )
  }
  for (const b of s.bundles) {
    requireThat(
      safeList(b.lines.map((r) => r.sku)) &&
        b.lines.every((l) => s.products.some((p) => p.id === l.sku && (!b.active || p.active))),
      '组合中的产品无效或重复，请检查'
    )
  }
  requireThat(
    !s.importRules.denied.includes(s.importRules.allowed) &&
      safeList(s.channels.map((c) => c.importColumn || c.name + '邀约')),
    '请检查许可状态与导入列'
  )
  for (const r of s.roles) {
    const ps = r.permissions
    requireThat(
      !r.readOnly || ps.every((p) => personalAccess.includes(p)),
      '业务员仅可查会员、处理本人任务及派送'
    )
    requireThat(ps.includes('member.read'), '员工至少应能查阅本组会员')
    for (const [action, base] of [
      ['delivery.assign', 'task.read'],
      ['roster.assign', 'roster.read'],
      ['roster.export', 'roster.read'],
      ['report.export', 'report.read'],
      ['bill.post', 'bill.read'],
      ['bill.reverse', 'bill.read'],
      ['member.write', 'member.private']
    ]) {
      requireThat(
        !ps.includes(action) || ps.includes(base),
        '请同时授权 ' + capabilities[base as keyof typeof capabilities]
      )
    }
  }
  requireThat(
    s.roles.some((r) => r.id === s.rolesDefault && r.active),
    '请选择有效默认角色'
  )
  requireThat(
    s.taskStates.filter((r) => r.open && r.active).length === 1,
    '需要且只允许一个进行中的任务状态'
  )
  requireThat(
    s.taskStates.every((r) => !r.open || (!r.contacted && !r.decline)),
    '进行中的状态不可登记联系结果'
  )
  requireThat(
    s.taskStates.every((r) => !r.booksVisit || (!r.open && r.contacted && !r.decline)),
    '登记到场须为已联系且未撤回许可的邀约结果'
  )
  requireThat(
    s.channels.some((r) => r.active),
    '请保留至少一种有效渠道'
  )
  requireThat(
    safeList(s.products.flatMap((p) => [p.name, ...p.aliases].map((x) => x.trim().toLowerCase()))),
    '请勿重复定义产品名称或别名'
  )
  return s
}
export function permissionList(s: Settings, id: string, full: boolean, personal = false) {
  if (full) return Object.keys(capabilities)
  if (personal) return [...personalAccess]
  return s.roles.find((r) => r.active && r.id === id)?.permissions || []
}
export async function staffList(q: Query, u: Actor) {
  const rows = await q.rows(
    `SELECT id,name,role,owner,administrator,phone,count(*) OVER(PARTITION BY name)::int AS copies
     FROM staff WHERE team=$1 AND active ORDER BY owner DESC,administrator DESC,created,id`,
    [u.team]
  )
  return rows.map((r) => ({
    id: r.id,
    name: r.copies > 1 ? r.name + ' · ' + r.phone.slice(-4) + ' · ' + r.id.slice(-4) : r.name,
    ...(u.perms.includes('roster.assign') || u.perms.includes('delivery.assign')
      ? {
          canReceive: permissionList(u.settings, r.role, r.owner || r.administrator, u.personal).includes(
            'task.read'
          ),
          canDeliver: permissionList(u.settings, r.role, r.owner || r.administrator, u.personal).includes(
            'delivery.assign'
          )
        }
      : {})
  }))
}
export function publicConfig(u: Actor) {
  const s = u.settings
  const allowed = (k: string) => u.perms.includes(k)
  return {
    products: s.products.map((p) =>
      allowed('bill.read')
        ? p
        : { id: p.id, name: p.name, unit: p.unit, pack: p.pack, packUnit: p.packUnit, active: p.active }
    ),
    fields: s.fields.filter((f) => f.active && (!f.internal || allowed('member.private'))),
    channels: s.channels.filter((c) => c.active),
    ...(allowed('bill.post')
      ? {
          operations: s.operations.filter((o) => o.active),
          bundles: s.bundles.filter((b) => b.active)
        }
      : {}),
    ...(allowed('roster.read')
      ? {
          watchedProducts: s.products
            .filter((p) => p.active && p.watch)
            .map(({ id, name }) => ({ id, name })),
          reviewFilters: s.reviewFilters.filter((f) => f.active),
          categories: s.categories
            .filter((b) => b.active)
            .map((c) => ({ id: c.id, name: c.name, assignable: c.assignable })),
          taskStates: s.taskStates.filter((s) => s.active),
          at: s.thresholds.at
        }
      : {})
  }
}
export async function getSettings({ q, user: u }: Context) {
  const history = await q.rows(
    'SELECT rev,created,actor FROM config_history WHERE team=$1 ORDER BY rev DESC LIMIT 30',
    [u.team]
  )
  return {
    rev: u.configRev,
    config: u.settings,
    grants: Object.fromEntries(Object.entries(capabilities).filter(([id]) => grantable.includes(id))),
    facts,
    history
  }
}
export async function setConfig({ q, user: u, body }: Context) {
  revCheck(u.configRev, body.rev)
  const previous = body.restore
    ? await q.one('SELECT config FROM config_history WHERE team=$1 AND rev=$2', [
        u.team,
        z.number().int().positive().parse(body.restore)
      ])
    : null
  const old = u.settings
  requireThat(!body.restore || previous, '没有找到此配置版本')
  if (previous) {
    previous.config.reviewFilters ??= old.reviewFilters
    // A pre-delivery version has no attendance flags. Only adapt the copy being restored.
    const legacy = previous.config.taskStates.every((s: Row) => s.booksVisit === undefined)
    if (legacy) {
      for (const status of previous.config.taskStates)
        status.booksVisit =
          !!old.taskStates.find((x) => x.id === status.id)?.booksVisit &&
          !status.open &&
          status.contacted &&
          !status.decline
      for (const r of previous.config.roles)
        if (
          r.permissions.includes('task.read') &&
          !r.permissions.includes('delivery.assign') &&
          (u.personal || old.roles.find((x) => x.id === r.id)?.permissions.includes('delivery.assign'))
        )
          r.permissions.push('delivery.assign')
    }
    // Preserve references from documents produced since the selected revision.
    for (const k of ['products', 'channels', 'operations', 'fields', 'roles', 'taskStates'] as const)
      for (const item of old[k])
        if (!previous.config[k].some((r: any) => r.id === item.id))
          previous.config[k].push({ ...item, active: false })
  }
  const cfg = validateSettings(previous ? previous.config : body.config)
  if (u.personal) {
    const fallback = cfg.roles.find((r) => r.id === cfg.rolesDefault)
    requireThat(
      fallback?.readOnly && personalAccess.every((k) => fallback.permissions.includes(k)),
      '试点账号应保留查会员、本人任务和派送权限'
    )
  }
  for (const r of old.roles)
    if (r.readOnly)
      requireThat(cfg.roles.find((v) => v.id === r.id)?.readOnly, '不可取消只读限制，请分配其他角色')
  for (const k of ['products', 'channels', 'operations', 'fields', 'roles', 'taskStates'] as const) {
    for (const item of old[k]) {
      const to = cfg[k].find((r) => r.id === item.id)
      requireThat(to, '已有配置不能直接删除，可停用')
      if ('unit' in item && 'unit' in to)
        requireThat(item.unit === to.unit, '已经使用的产品不能改变库存单位，请新增规格')
      if ('mode' in item && 'mode' in to)
        requireThat(item.mode === to.mode, '请新增业务类型保留历史库存规则')
    }
  }
  const occupied = await q.rows(
    'SELECT DISTINCT role FROM staff WHERE team=$1 AND active AND NOT owner AND NOT administrator',
    [u.team]
  )
  requireThat(
    occupied.every((r) => cfg.roles.some((x) => x.active && x.id === r.role)),
    '有在岗员工使用此角色，请先调整员工权限'
  )
  const rev = u.configRev + 1
  await q.run('UPDATE teams SET config=$1,rev=$2 WHERE id=$3', [json(cfg), rev, u.team])
  await q.run('INSERT INTO config_history(team,rev,actor,config) VALUES($1,$2,$3,$4)', [
    u.team,
    rev,
    u.id,
    json(cfg)
  ])
  await invalidateInvitations(q, u.team)
  await log(q, u, '配置发布', String(rev), { restore: body.restore || null })
  return { rev }
}
export async function accountList({ q, user: u }: Context) {
  return q.rows(
    'SELECT id,name,phone,role,owner,administrator,active,verified,sandbox FROM staff WHERE team=$1 ORDER BY owner DESC,administrator DESC,created,id',
    [u.team]
  )
}
export async function accountChange({ q, user: u, body }: Context) {
  check(u, 'staff.write')
  const account = z
    .object({
      id: z.string().max(70).optional(),
      name: nameText,
      phone: mobile,
      role: key.optional(),
      active: z.boolean()
    })
    .strict()
    .parse(body)
  const roleId = account.role ?? u.settings.rolesDefault
  requireThat(!u.personal || roleId === u.settings.rolesDefault, '小组账号仅允许默认业务员权限', 403)
  requireThat(
    u.settings.roles.some((r) => r.id === roleId && r.active),
    '无效的员工角色'
  )
  const id = account.id || uid()
  if (account.id) {
    const current = await q.one(
      'SELECT owner,administrator,phone,sandbox FROM staff WHERE id=$1 AND team=$2',
      [id, u.team]
    )
    requireThat(current && !current.owner && !current.administrator, '此入口不能更改全权账号', 403)
    requireThat(!current.sandbox || account.phone === current.phone, '本机初始账号不可换号')
    await q.run(
      'UPDATE staff SET name=$3,phone=$4,role=$5,active=$6,verified=verified AND phone=$4 WHERE team=$1 AND id=$2',
      [u.team, id, account.name, account.phone, roleId, account.active]
    )
    if (current.phone !== account.phone || !account.active) {
      await q.run('DELETE FROM task_grants WHERE team=$1 AND recipient=$2', [u.team, id])
      await q.run(
        'UPDATE task_alerts SET retired=clock_timestamp() WHERE team=$1 AND recipient=$2 AND retired IS NULL',
        [u.team, id]
      )
      await q.run(
        `UPDATE deliveries SET owner_valid=owner_valid AND owner_id<>$2, creator_valid=creator_valid AND creator<>$2,
       rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND (owner_id=$2 OR creator=$2)`,
        [u.team, id]
      )
      await q.run(
        'UPDATE appointments SET follow_owner=NULL,visit_rev=visit_rev+1 WHERE team=$1 AND follow_owner=$2',
        [u.team, id]
      )
      // A new phone holder may never inherit the former employee's pending calls.
      await q.run(
        `UPDATE appointments SET member_rev=-1, updated=clock_timestamp()
        WHERE team=$1 AND owner_id=$2 AND state=ANY($3::text[])`,
        [u.team, id, u.settings.taskStates.filter((s) => s.open).map((s) => s.id)]
      )
    }
    await q.run('DELETE FROM sessions WHERE team=$1 AND staff_id=$2', [u.team, id])
    await q.run('DELETE FROM credentials WHERE team=$1 AND staff_id=$2', [u.team, id])
  } else {
    await q.run('INSERT INTO staff(team,id,name,phone,role,active) VALUES($1,$2,$3,$4,$5,$6)', [
      u.team,
      id,
      account.name,
      account.phone,
      roleId,
      account.active
    ])
  }
  await log(q, u, account.id ? '员工权限调整' : '邀请员工', id, {
    role: roleId,
    active: account.active
  })
  return { id }
}
