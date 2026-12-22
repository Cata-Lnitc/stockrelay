import { z } from 'zod'
import {
  cap,
  day,
  json,
  key,
  log,
  mask,
  nameText,
  once,
  requireThat,
  revCheck,
  safeList,
  uid
} from './core.ts'
import type { Context, Actor } from './core.ts'
import type { Query, Row } from './db.ts'
import { areaOptions, canAddress } from './areas.ts'
import { delivery, rules, invalidateInvitations } from './workflow.ts'
import { latestDelivery, recentDelivery } from './delivery-history.ts'
import { returnSources, billList } from './ledger.ts'

export const consentSchema = z.object({ allowed: z.boolean(), evidence: z.string().trim().max(120) })
export const memberForm = z
  .object({
    name: nameText,
    areaId: z.string().trim().max(60).optional(),
    code: z
      .string()
      .trim()
      .max(32)
      .regex(/^[0-9A-Za-z\u3400-\u9fff_.-]*$/)
      .default(''),
    phone: z
      .string()
      .trim()
      .regex(/^(?:[0-9]{7,15})?$/, '电话请填写7至15位数字')
      .default(''),
    joined: day.nullable(),
    owners: z.array(z.string().max(60)).max(40),
    profile: z.record(key, z.string().trim().max(500)),
    paused: z.boolean(),
    last_contact: day.nullable(),
    consent: z.record(key, consentSchema),
    home: z
      .array(
        z.object({ sku: key, days: z.number().int().min(0).max(3650).nullable(), observed: day.nullable() })
      )
      .max(200)
      .default([]),
    acknowledgePhone: z.boolean().optional(),
    rev: z.number().int().optional(),
    requestId: z.string().optional()
  })
  .strict()
export async function getMember(q: Query, u: Actor, id: string, lock = false) {
  const m = await q.one(
    `SELECT team,id,code,name,area_id,phone,joined::text,owners,profile,paused,consent,last_contact::text,archived,rev,cutoff,updated FROM members
  WHERE team=$1 AND id=$2` + (lock ? ' FOR UPDATE' : ''),
    [u.team, id]
  )
  requireThat(m && (!m.archived || cap(u.perms, 'member.archive')), '未找到该会员', 404)
  return m
}
export function publicMember(m: Row, u: Actor) {
  const profile: Row = {}
  const priv = cap(u.perms, 'member.private')
  for (const f of u.settings.fields)
    if (f.active && (!f.internal || priv)) profile[f.id] = m.profile[f.id] || ''
  return {
    id: m.id,
    code: m.code,
    name: m.name,
    phone: m.phone,
    joined: m.joined,
    owners: m.owners,
    profile,
    ...(canAddress(u) ? { areaId: m.area_id } : {}),
    archived: m.archived,
    rev: m.rev,
    updated: m.updated,
    ...(priv
      ? { paused: m.paused, last_contact: m.last_contact, consent: m.consent, cutoff: m.cutoff }
      : {})
  }
}
export async function listMembers({ user: u, q, input }: Context) {
  const search = (input.get('q') || '').trim().slice(0, 80)
  const archive = input.get('archive') === '1'
  requireThat(!archive || u.perms.includes('member.archive'), '不可查询归档数据', 403)
  requireThat(
    [...input.keys()].every((k) => ['q', 'page', 'archive', 'address', 'area'].includes(k)),
    '没有此筛选权限',
    403
  )
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .parse(input.get('page') || 1)
  const size = 20
  const query = (input.get('address') || '').trim().slice(0, 160)
  const area = (input.get('area') || '').trim()
  const readable = canAddress(u)
  requireThat(readable || (!query && !area), '无配送地址查询权限', 403)
  const { areas } = await areaOptions(q, u.team)
  requireThat(!area || areas.some((a) => a.id === area), '配送片区已变更，请刷新')
  // POSITION implements a literal contains query. User-supplied "%" and "_" are never wildcards.
  const pack = [
    u.team,
    archive,
    search,
    readable ? rules.addressField : null,
    query,
    area,
    readable
      ? areas.filter((a) => query && a.name.toLowerCase().includes(query.toLowerCase())).map((a) => a.id)
      : [],
    readable
      ? areas.filter((a) => search && a.name.toLowerCase().includes(search.toLowerCase())).map((a) => a.id)
      : []
  ]
  const where = ` FROM members WHERE team=$1 AND archived=$2 AND
   ($3='' OR position(lower($3) in lower(name))>0 OR position($3 in phone)>0 OR position(lower($3) in lower(code))>0
    OR position(lower($3) in lower(profile->>($4::text)))>0 OR area_id=ANY($8::text[]))
    AND ($5='' OR position(lower($5) in lower(profile->>($4::text)))>0 OR area_id=ANY($7::text[]))
    AND ($6='' OR area_id=$6) `
  const total = await q.one('SELECT COUNT(*)::int AS total' + where, pack)
  const rows = await q.rows(
    `SELECT id,code,name,phone,owners,joined::text,archived,rev,area_id,profile->>($4::text) AS address` +
      where +
      'ORDER BY (phone=$3 OR name=$3 OR code=$3) DESC,updated DESC,id LIMIT $9 OFFSET $10',
    [...pack, size, (page - 1) * size]
  )
  return {
    rows: rows.map(({ area_id, address, ...r }) => ({
      ...r,
      phone: mask(r.phone),
      ...(readable
        ? {
            address: address || '',
            areaId: area_id,
            areaName: areas.find((a) => a.id === area_id)?.name || ''
          }
        : {})
    })),
    total: total.total,
    page,
    size
  }
}
export async function detail(c: Context) {
  const { user: u, q, params } = c,
    m = await getMember(q, u, params.id)
  const positions = await q.rows(
    'SELECT sku,qty,home_days,observed::text,delivered::text,updated FROM current_positions WHERE team=$1 AND member=$2 ORDER BY sku',
    [u.team, m.id]
  )
  const stockHistory = cap(u.perms, 'bill.read')
  const receipts = await recentDelivery(c, m.id)
  await log(q, u, '查看单户', m.id)
  return {
    member: publicMember(m, u),
    positions,
    ...(cap(u.perms, 'delivery.assign') && { receipts, deliveryStamp: latestDelivery(receipts) }),
    ...(stockHistory
      ? { returnSources: await returnSources(q, u, m.id), bills: await billList(q, u, m.id) }
      : {})
  }
}
export async function checkOwners(q: Query, u: Actor, ids: string[]) {
  requireThat(safeList(ids), '负责人重复')
  if (ids.length) {
    const crew = await q.rows('SELECT id FROM staff WHERE active AND team=$1 AND id=ANY($2::text[])', [
      u.team,
      ids
    ])
    requireThat(crew.length === ids.length, '负责人中包含已停用或非本组账号')
  }
}
export async function saveMember(c: Context) {
  const { q, user: u, body, params } = c,
    data = memberForm.parse(body)
  return once(c, data, async () => {
    const m = params.id ? await getMember(q, u, params.id, true) : null
    if (m) {
      requireThat(!m.archived, '归档后请先恢复')
      revCheck(m.rev, Number(data.rev))
    }
    const id = m?.id || uid(),
      code = m?.code || data.code || 'M' + id.slice(0, 8).toUpperCase()
    requireThat(!m || !data.code || data.code === m.code, '会员编号不可更改')
    await checkOwners(q, u, data.owners)
    if (data.phone && data.phone !== m?.phone && !data.acknowledgePhone) {
      const dup = await q.one('SELECT id FROM members WHERE team=$1 AND phone=$2 AND id<>$3', [
        u.team,
        data.phone,
        id
      ])
      requireThat(!dup, '本组已有相同电话的会员。请核对是否为家属共用号码', 409)
    }
    requireThat(
      Object.keys(data.profile).every((k) => u.settings.fields.some((f) => f.id === k)),
      '资料项已变化，请刷新后重试'
    )
    const profile: Row = { ...(m?.profile || {}) }
    for (const f of u.settings.fields.filter((f) => f.active)) {
      if (f.internal && !cap(u.perms, 'member.private')) continue
      // A form loaded before a field was restored may omit it. An explicit blank still clears it.
      const v = data.profile[f.id] ?? profile[f.id] ?? ''
      requireThat(!f.required || v, '请填写' + f.name)
      requireThat(!v || !f.choices.length || f.choices.includes(v), '请检查' + f.name + '的选项')
      profile[f.id] = v
    }
    const consent: Row = {}
    for (const channel of u.settings.channels.filter((r) => r.active)) {
      const rec = data.consent[channel.id]
      requireThat(!rec?.allowed || rec.evidence, '请注明' + channel.name + '邀约许可的凭据或时间')
      if (rec) consent[channel.id] = rec
    }
    requireThat(
      (!data.joined || data.joined <= c.now) && (!data.last_contact || data.last_contact <= c.now),
      '入会或联系日不能晚于今天'
    )
    if (m && m.phone !== data.phone)
      for (const [k, r] of Object.entries(consent)) {
        requireThat(
          !r.allowed || r.evidence !== m.consent[k]?.evidence,
          '电话变更后需要重新确认许可或取消勾选'
        )
      }
    const areaId = data.areaId ?? m?.area_id ?? ''
    if (areaId !== (m?.area_id || '')) {
      requireThat(canAddress(u), '无配送片区修改权限', 403)
      const { areas } = await areaOptions(q, u.team)
      requireThat(
        !areaId || areas.some((a) => a.active && a.id === areaId),
        '片区已停用或不存在，请重新选择'
      )
    }
    const args = [
      u.team,
      id,
      code,
      data.name,
      data.phone,
      data.joined,
      data.owners,
      json(profile),
      json(consent),
      data.paused,
      data.last_contact,
      areaId
    ]
    if (m) {
      await q.run(
        `UPDATE members SET code=$3,name=$4,phone=$5,joined=$6,owners=$7::text[],profile=$8,consent=$9,paused=$10,last_contact=$11,area_id=$12,
      updated=clock_timestamp(),rev=rev+1 WHERE team=$1 AND id=$2`,
        args
      )
    } else {
      await q.run(
        `INSERT INTO members(team,id,code,name,phone,joined,owners,profile,consent,paused,last_contact,area_id)
      VALUES($1,$2,$3,$4,$5,$6,$7::text[],$8,$9,$10,$11,$12)`,
        args
      )
    }
    requireThat(safeList(data.home.map((p) => p.sku)), '同一产品请只填写一次')
    for (const p of data.home) {
      requireThat(p.days === null || (p.observed && p.observed <= c.now), '请核实家中余量的反馈日期')
      const ok = await q.one(
        `UPDATE positions SET home_days=$4,observed=$5,updated=clock_timestamp() WHERE team=$1 AND member=$2 AND sku=$3
        AND ($5::date IS NULL OR delivered IS NULL OR $5::date>=delivered)
        AND NOT EXISTS(SELECT 1 FROM actual_cross_delivery x WHERE x.team=$1 AND x.member=$2 AND x.sku=$3 AND x.last_delivery>$5::date)
        RETURNING sku`,
        [u.team, id, p.sku, p.days, p.days === null ? null : p.observed]
      )
      requireThat(ok, '该记录早于上次送货或该产品尚未核实')
    }
    if (m) await invalidateInvitations(q, u.team, m.id)
    await log(q, u, m ? '修改档案' : '新增档案', id, { configured: !!Object.keys(consent).length })
    return { id, code }
  })
}
export async function setArchive(c: Context) {
  const { user: u, q, params, body } = c
  const m = await getMember(q, u, params.id, true)
  revCheck(m.rev, body.rev)
  const archived = z.boolean().parse(body.archived)
  if (archived) {
    requireThat(
      !(await q.one('SELECT id FROM deliveries WHERE team=$1 AND member=$2 AND state=$3 LIMIT 1', [
        u.team,
        m.id,
        delivery.pending.id
      ])),
      '有待配送任务，请先完成或取消',
      409
    )
    await q.run(
      'UPDATE task_alerts SET retired=clock_timestamp() WHERE team=$1 AND target IN (SELECT id FROM appointments WHERE team=$1 AND member=$2) AND retired IS NULL',
      [u.team, m.id]
    )
  }
  await q.run(
    'UPDATE members SET archived=$3,rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2',
    [u.team, m.id, archived]
  )
  await log(q, u, archived ? '归档会员' : '恢复会员', m.id)
  return { done: true }
}
export async function removeMember({ q, user: u, params, body }: Context) {
  const m = await getMember(q, u, params.id, true)
  revCheck(m.rev, body.rev)
  requireThat(m.archived && m.code === body.code, '先归档并核对编号')
  const exists = await q.one(
    `SELECT EXISTS(SELECT FROM bills WHERE team=$1 AND member=$2 UNION ALL
    SELECT FROM positions WHERE team=$1 AND member=$2 UNION ALL SELECT FROM deliveries WHERE team=$1 AND member=$2 UNION ALL SELECT FROM appointments WHERE team=$1 AND member=$2) AS locked`,
    [u.team, m.id]
  )
  requireThat(!exists.locked, '有关联单据、存货或邀约记录，仅允许归档')
  await q.run('DELETE FROM members WHERE team=$1 AND id=$2', [u.team, m.id])
  await log(q, u, '删除空档案', m.id)
  return { done: true }
}
