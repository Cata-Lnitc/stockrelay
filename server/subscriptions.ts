import { z } from 'zod'
import { log, nextDay, requireThat, stampCN } from './core.ts'
import type { Context } from './core.ts'
import type { DB } from './db.ts'
import type { NoticeChannel } from './providers.ts'

export function targetDay(stamp: string, time: string) {
  return stamp.slice(11) < time ? stamp.slice(0, 10) : nextDay(stamp.slice(0, 10))
}
export async function subscription(context: Context) {
  const { q, user: u, services } = context
  if (!u.owner || context.demo || !services?.wx) return null
  const date = targetDay(stampCN(), u.settings.thresholds.at)
  const pending = await q.one(
    'SELECT status FROM reminder_grants WHERE team=$1 AND actor=$2 AND day=$3 AND template=$4',
    [u.team, u.id, date, services.wx.template]
  )
  return { template: services.wx.template, date, queued: pending?.status === 'queued' }
}
export async function grant(c: Context) {
  const { q, user: u, services } = c
  requireThat(u.owner, '仅本组全权账号可开通提醒', 403)
  requireThat(!c.demo && services?.wx, '当前版本未启用外部提醒', 404)
  const d = z
    .object({
      date: z.string().date(),
      template: z.string().max(150),
      loginCode: z.string().min(5).max(240)
    })
    .strict()
    .parse(c.body)
  const info = await subscription(c)
  requireThat(info?.date === d.date && info.template === d.template, '下一次提醒时点已变化，请刷新', 409)
  if (info.queued) return { date: info.date, queued: true }
  const wxid = await services.wx.openid(d.loginCode)
  await q.run(
    'INSERT INTO reminder_grants(team,actor,day,template,wxid,status) VALUES($1,$2,$3,$4,$5,$6)',
    [u.team, u.id, d.date, d.template, wxid, 'queued']
  )
  await log(q, u, '订阅组长提醒', d.date)
  return { date: d.date, queued: true }
}
export async function cancel({ q, user: u, body }: Context) {
  requireThat(u.owner, '仅本组全权账号可取消提醒', 403)
  const date = z.string().date().parse(body.date)
  const deleted = await q.one(
    "DELETE FROM reminder_grants WHERE team=$1 AND actor=$2 AND day=$3 AND status='queued' RETURNING day",
    [u.team, u.id, date]
  )
  requireThat(deleted, '该次提醒已处理或不存在', 409)
  await log(q, u, '取消组长提醒', date)
  return { done: true }
}
// One claimed grant per recipient and day. Ambiguous transport results are never auto-replayed.
export async function dispatch(db: DB, channel: NoticeChannel, stamp = stampCN()) {
  const now = stamp.slice(0, 10)
  await db.run("DELETE FROM reminder_grants WHERE day<$1 AND (status='queued' OR wxid IS NOT NULL)", [now])
  const claimed = await db.rows(
    `WITH due AS (
   SELECT g.team,g.actor,g.day FROM reminder_grants g JOIN staff s ON g.team=s.team AND g.actor=s.id
    JOIN notices n ON n.team=g.team AND n.day=g.day
    JOIN teams t ON g.team=t.id
    WHERE g.day=$1 AND g.template=$2 AND g.status='queued' AND s.active AND (s.owner OR s.administrator) AND s.verified
     AND NOT s.sandbox AND t.config->'thresholds'->>'at'<=$3
     AND NOT EXISTS (SELECT FROM notice_reads r WHERE r.team=g.team AND r.day=g.day AND r.actor=g.actor)
   ORDER BY g.team LIMIT 10 FOR UPDATE OF g SKIP LOCKED
  ) UPDATE reminder_grants g SET status='claimed' FROM due
    WHERE g.team=due.team AND g.actor=due.actor AND g.day=due.day RETURNING g.team,g.actor,g.wxid`,
    [now, channel.template, stamp.slice(11)]
  )
  for (const g of claimed) {
    let accepted = false
    try {
      await channel.send(g.wxid, stamp)
      accepted = true
    } catch {}
    await db.tx(async (q) => {
      await q.run('UPDATE reminder_grants SET status=$4,wxid=NULL WHERE team=$1 AND actor=$2 AND day=$3', [
        g.team,
        g.actor,
        now,
        accepted ? 'accepted' : 'unconfirmed'
      ])
      await log(q, { team: g.team, id: g.actor }, accepted ? '微信已受理组长提醒' : '微信提醒未确认', now)
    })
  }
  return claimed.length
}
