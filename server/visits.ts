import { z } from 'zod'
import { day, gap, log, nameText, once, requireThat, revCheck } from './core.ts'
import type { Context } from './core.ts'
import type { Row } from './db.ts'
import { notifyTask, retire } from './alerts.ts'
import { requireRecipient } from './delivery.ts'
import { visit, invalidateInvitations } from './workflow.ts'

function contactPolicy(c: Context, row: Row) {
  const { thresholds, channels } = c.user.settings
  const ch = channels.find((x) => x.id === row.channel && x.active)
  const permit = row.consent[row.channel]
  const block = row.paused
    ? '会员已暂停联系'
    : !ch || !row.phone || !permit?.allowed || !permit.evidence
      ? '该渠道未获有效许可'
      : (row.last_contact && gap(row.last_contact, c.now) < thresholds.cooldown) ||
          (row.last_delivery && gap(row.last_delivery, c.now) < thresholds.deliveryCooldown)
        ? '近期已联系或配送，请勿重复打扰'
        : ''
  return { block, channelName: ch?.name || '', phone: block ? '' : row.phone }
}
const contactColumns = `m.paused,m.consent,m.phone,m.last_contact::text,
  (SELECT max(p.delivered)::text FROM current_positions p WHERE p.team=m.team AND p.member=m.id) AS last_delivery`
// Only explicit human confirmation creates a no-show. Date expiry alone has no such effect.
export async function visits(c: Context, management = false): Promise<Row[]> {
  const { q, user: u } = c
  const date = management && c.input.get('day') ? day.parse(c.input.get('day')) : null
  const rows = await q.rows(
    `SELECT a.id,a.member,a.day::text,a.event,a.channel,a.attendance AS state,a.visit_rev AS rev,
  a.follow_owner,a.follow_note AS note,a.owner_id,a.verified_at,a.finished_at,m.code,m.name,s.name AS assigned,
  f.name AS responsible,verifier.name AS checked_by,a.reasons,` +
      contactColumns +
      `
  FROM appointments a JOIN members m ON m.team=a.team AND m.id=a.member
  LEFT JOIN staff s ON s.team=a.team AND s.id=a.owner_id
  LEFT JOIN staff f ON f.team=a.team AND f.id=a.follow_owner
  LEFT JOIN staff verifier ON verifier.team=a.team AND verifier.id=a.verified_by
  WHERE a.team=$1 AND NOT m.archived AND a.attendance<>''
   AND ($2::boolean OR (a.follow_owner=$3 AND a.attendance=ANY($4::text[])))
   AND (($5::date IS NOT NULL AND a.day=$5) OR ($5::date IS NULL AND
    (a.attendance=ANY($6::text[]) OR a.updated>=now()-interval '30 days')))
  ORDER BY CASE WHEN a.attendance=$7 THEN 0 WHEN a.attendance=$8 THEN 1 ELSE 2 END,
   CASE WHEN a.attendance=ANY($6::text[]) THEN a.day END,a.updated DESC`,
    [
      u.team,
      management,
      u.id,
      [visit.missed.id, visit.closed.id],
      date,
      [visit.pending.id, visit.missed.id],
      visit.pending.id,
      visit.missed.id
    ]
  )
  return rows.map((r) => ({
    id: r.id,
    member: r.member,
    day: r.day,
    name: r.name,
    code: r.code,
    event: r.event,
    state: r.state,
    rev: r.rev,
    assigned: r.assigned,
    owner: r.follow_owner,
    responsible: r.responsible || '',
    note: r.note,
    checkedBy: r.checked_by,
    verifiedAt: r.verified_at,
    finishedAt: r.finished_at,
    products: r.reasons
      .filter((p: Row) => p.focus !== false)
      .map((p: Row) => p.productName)
      .filter(Boolean),
    ...(management ? { original: r.owner_id } : {}),
    ...(r.state === visit.missed.id ? contactPolicy(c, r) : {})
  }))
}
export async function manageVisits(c: Context) {
  requireThat(
    [...c.input.keys()].every((k) => k === 'day'),
    '仅可按场次日期查询',
    400
  )
  return { rows: await visits(c, true) }
}
const command = { requestId: z.string().min(12).max(128), rev: z.number().int().positive() }
export async function verifyAttendance(c: Context) {
  const { user: u, q } = c
  const d = z
    .object({
      ...command,
      state: z.string(),
      owner: nameText.optional(),
      ended: z.boolean().default(false)
    })
    .strict()
    .parse(c.body)
  const arrived = d.state === visit.arrived.id,
    missed = d.state === visit.missed.id
  requireThat(arrived || missed, '请确认实际到场结果')
  return once(c, { action: 'attendance', ...d }, async () => {
    const t = await q.one(
      `SELECT a.id,a.visit_rev,a.attendance,a.follow_owner,a.day::text FROM appointments a JOIN members m ON m.team=a.team AND m.id=a.member
   WHERE a.team=$1 AND a.id=$2 AND NOT m.archived FOR UPDATE OF a`,
      [u.team, c.params.id]
    )
    requireThat(t && Object.values(visit).some((v) => v.id === t.attendance), '此任务未登记邀约成功', 409)
    revCheck(t.visit_rev, d.rev)
    requireThat(t.day <= c.now, '场次尚未开始，不能登记到场结果', 409)
    requireThat(!missed || d.ended, '须在场次结束并核对签到后确认未到')
    requireThat(
      t.attendance !== d.state || (missed && t.follow_owner !== d.owner),
      '请勿重复登记同一结果',
      409
    )
    if (missed) {
      requireThat(d.owner, '请指定跟进业务员')
      await requireRecipient(c, d.owner, 'task.read')
    }
    await q.run(
      `UPDATE appointments SET attendance=$3,follow_owner=$4,follow_note='',verified_by=$5,
      verified_at=clock_timestamp(),finished_at=NULL,visit_rev=visit_rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2`,
      [u.team, t.id, d.state, missed ? d.owner : null, u.id]
    )
    if (missed) await notifyTask(c, 'follow', t.id, d.owner!, t.day)
    else await retire(q, u.team, 'follow', t.id)
    await log(
      q,
      u,
      arrived ? '核实已到场' : t.attendance === d.state ? '重新分派未到跟进' : '核实未到场',
      t.id,
      { from: t.attendance, owner: d.owner }
    )
    return { done: true }
  })
}
export async function finishFollow(c: Context) {
  const { q, user: u } = c
  const d = z
    .object({ ...command, note: z.string().trim().min(1).max(300), contacted: z.boolean().default(false) })
    .strict()
    .parse(c.body)
  return once(c, { action: 'follow', ...d }, async () => {
    const t = await q.one(
      `SELECT a.id,a.channel,a.member,a.visit_rev,a.attendance,a.follow_owner,` +
        contactColumns +
        `
    FROM appointments a JOIN members m ON m.team=a.team AND m.id=a.member
    WHERE a.team=$1 AND a.id=$2 AND NOT m.archived FOR UPDATE OF a,m`,
      [u.team, c.params.id]
    )
    requireThat(
      t && (t.follow_owner === u.id || u.perms.includes('roster.assign')),
      '只能处理分给本人的跟进',
      403
    )
    requireThat(t.attendance === visit.missed.id, '到场情况已更新，请刷新', 409)
    revCheck(t.visit_rev, d.rev)
    if (d.contacted) {
      const { block } = contactPolicy(c, t)
      requireThat(!block, block, 409)
      await invalidateInvitations(q, u.team, t.member)
      await q.run(
        'UPDATE members SET last_contact=$3,rev=rev+1,updated=clock_timestamp() WHERE team=$1 AND id=$2',
        [u.team, t.member, c.now]
      )
    }
    await q.run(
      `UPDATE appointments SET attendance=$3,follow_note=$4,finished_at=clock_timestamp(),visit_rev=visit_rev+1,
      updated=clock_timestamp() WHERE team=$1 AND id=$2`,
      [u.team, t.id, visit.closed.id, d.note]
    )
    await retire(q, u.team, 'follow', t.id)
    await log(q, u, '完成未到跟进', t.id, { contacted: d.contacted })
    return { done: true }
  })
}
