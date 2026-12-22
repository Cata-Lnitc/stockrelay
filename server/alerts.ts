import { z } from 'zod'
import { hash, log, requireThat, stampCN } from './core.ts'
import type { Context } from './core.ts'
import type { DB, Query } from './db.ts'
import type { NoticeChannel } from './providers.ts'
import { permissionList } from './policy.ts'
import { channels } from './workflow.ts'
import type { Channel } from './workflow.ts'

export async function retire(q: Query, team: string, kind: Channel, target: string) {
  await q.run(
    'UPDATE task_alerts SET retired=clock_timestamp() WHERE team=$1 AND kind=$2 AND target=$3 AND retired IS NULL',
    [team, channels[kind].id, target]
  )
}
function external(c: Context) {
  return !c.demo ? c.services?.taskWx : undefined
}
export async function notifyTask(c: Context, kind: Channel, target: string, owner: string, day: string) {
  const { q, user: u } = c
  await retire(q, u.team, kind, target)
  const wx = external(c)
  const allowed =
    wx &&
    (await q.one('SELECT 1 FROM task_grants WHERE team=$1 AND recipient=$2 AND template=$3', [
      u.team,
      owner,
      wx.template
    ]))
  await q.run(
    'INSERT INTO task_alerts(team,recipient,kind,target,day,wx_status) VALUES($1,$2,$3,$4,$5,$6)',
    [u.team, owner, channels[kind].id, target, day, allowed ? 'queued' : 'local']
  )
}
export async function alertPulse(c: Context) {
  if (!c.user.perms.includes('task.read')) return {}
  const { q, user: u } = c
  const row = await q.one(
    `SELECT count(*) FILTER (WHERE seen IS NULL)::int AS unread,coalesce(max(seq),0)::text AS latest,
 count(*)::int AS open,
 (SELECT max(d.updated)::text FROM deliveries d WHERE d.team=$1) AS deliveries,
 (SELECT max(t.updated)::text FROM appointments t WHERE t.team=$1) AS visits,
 (SELECT max(m.updated)::text FROM members m WHERE m.team=$1) AS profiles,
 (SELECT jsonb_agg(jsonb_build_array(s.id,s.name,s.role,s.active) ORDER BY s.id) FROM staff s WHERE s.team=$1) AS crew,
 string_agg(wx_status,',' ORDER BY seq) AS states
 FROM task_alerts WHERE team=$1 AND recipient=$2 AND retired IS NULL AND (kind<>$3 OR day>=$4)`,
    [u.team, u.id, channels.invite.id, c.now]
  )
  // A sender needs updates when another employee signs, even when the sender's
  // own unread count did not change. Read-only events such as opening a profile
  // must not invalidate every teammate's task list. Only return an opaque digest.
  return { taskUnread: row.unread, taskStamp: hash(JSON.stringify([u.team, u.id, c.now, row])) }
}
export async function alerts(c: Context) {
  const { q, user: u } = c
  const rows = await q.rows(
    `SELECT seq::text AS id,kind,target,day::text,created,seen,wx_status AS status FROM task_alerts
 WHERE team=$1 AND recipient=$2 AND retired IS NULL AND (kind<>$3 OR day>=$4) ORDER BY seq DESC`,
    [u.team, u.id, channels.invite.id, c.now]
  )
  const wx = external(c)
  const queued =
    wx &&
    !!(await q.one('SELECT 1 FROM task_grants WHERE team=$1 AND recipient=$2 AND template=$3', [
      u.team,
      u.id,
      wx.template
    ]))
  return { rows, subscription: wx ? { template: wx.template, queued } : null }
}
export async function markSeen(c: Context) {
  const { q, user: u } = c
  const ids = z
    .array(z.string().regex(/^\d{1,18}$/))
    .max(5000)
    .parse(c.body.ids)
  await q.run(
    'UPDATE task_alerts SET seen=clock_timestamp() WHERE team=$1 AND recipient=$2 AND seq=ANY($3::bigint[]) AND seen IS NULL AND retired IS NULL',
    [u.team, u.id, ids]
  )
  return alertPulse(c)
}
export async function subscribeTask(c: Context) {
  const { q, user: u } = c
  const wx = external(c)
  requireThat(wx, '未开通微信任务订阅', 404)
  const d = z
    .object({ template: z.string().max(150), loginCode: z.string().min(5).max(240) })
    .strict()
    .parse(c.body)
  requireThat(d.template === wx.template, '订阅模板已变化，请刷新', 409)
  requireThat(
    await q.one('SELECT id FROM staff WHERE team=$1 AND id=$2 AND active AND verified AND NOT sandbox', [
      u.team,
      u.id
    ]),
    '此账号无法订阅',
    403
  )
  const wxid = await wx.openid(d.loginCode)
  await q.run(
    `INSERT INTO task_grants(team,recipient,template,wxid) VALUES($1,$2,$3,$4)
 ON CONFLICT(team,recipient) DO UPDATE SET template=excluded.template,wxid=excluded.wxid,created=clock_timestamp()`,
    [u.team, u.id, wx.template, wxid]
  )
  await log(q, u, '订阅下一条任务通知')
  return { queued: true }
}
export async function cancelTaskSubscription(c: Context) {
  const { q, user: u } = c
  requireThat(external(c), '未开通微信任务订阅', 404)
  await q.run('DELETE FROM task_grants WHERE team=$1 AND recipient=$2', [u.team, u.id])
  await q.run(
    "UPDATE task_alerts SET wx_status='local' WHERE team=$1 AND recipient=$2 AND wx_status='queued'",
    [u.team, u.id]
  )
  await log(q, u, '取消下一条任务通知')
  return { queued: false }
}
// A grant belongs to one user and one notification. Commit its consumption BEFORE
// the network call. A timeout must not cause a duplicate send. Only generic text leaves the service.
export async function dispatchTasks(db: DB, channel: NoticeChannel, stamp = stampCN()) {
  await db.run(
    "UPDATE task_alerts SET wx_status='unconfirmed' WHERE wx_status='claimed' AND attempted<now()-interval '10 minutes'"
  )
  const jobs = await db.tx(async (q) => {
    const rows = await q.rows(
      `SELECT g.team,g.recipient,g.wxid,a.seq,a.kind,a.day::text,t.config,t.personal,s.role,s.owner,s.administrator
 FROM task_grants g JOIN staff s ON s.team=g.team AND s.id=g.recipient JOIN teams t ON t.id=g.team
 CROSS JOIN LATERAL (SELECT seq,kind,day FROM task_alerts n
   WHERE n.team=g.team AND n.recipient=g.recipient AND n.created>=g.created AND n.retired IS NULL
     AND n.wx_status='queued' AND (n.kind<>$2 OR n.day>=$3) ORDER BY seq LIMIT 1) a
 WHERE s.active AND s.verified AND NOT s.sandbox AND g.template=$1
 ORDER BY a.seq LIMIT 20 FOR UPDATE OF g SKIP LOCKED`,
      [channel.template, channels.invite.id, stamp.slice(0, 10)]
    )
    const claimed = []
    for (const r of rows) {
      const perms = permissionList(r.config, r.role, r.owner || r.administrator, r.personal)
      const topic = Object.values(channels).find((x) => x.id === r.kind)
      const active =
        topic && perms.includes(r.kind === channels.delivery.id ? 'delivery.assign' : 'task.read')
      const row = await q.one(
        `UPDATE task_alerts SET wx_status=$2,attempted=clock_timestamp()
    WHERE seq=$1 AND retired IS NULL AND wx_status='queued' RETURNING seq`,
        [r.seq, active ? 'claimed' : 'local']
      )
      if (!row) continue
      await q.run('DELETE FROM task_grants WHERE team=$1 AND recipient=$2', [r.team, r.recipient])
      await q.run(
        "UPDATE task_alerts SET wx_status='local' WHERE team=$1 AND recipient=$2 AND wx_status='queued'",
        [r.team, r.recipient]
      )
      if (active)
        claimed.push({
          recipient: r.recipient,
          seq: r.seq,
          team: r.team,
          wxid: r.wxid,
          day: r.day,
          message: topic.message
        })
    }
    return claimed
  })
  for (const r of jobs) {
    let accepted = false
    try {
      if (await db.one('SELECT 1 FROM task_alerts WHERE seq=$1 AND retired IS NULL', [r.seq])) {
        await channel.send(r.wxid, stamp, { message: r.message, day: r.day })
        accepted = true
      }
    } catch {}
    await db.tx(async (q) => {
      await q.run('UPDATE task_alerts SET wx_status=$2 WHERE seq=$1', [
        r.seq,
        accepted ? 'accepted' : 'unconfirmed'
      ])
      await log(
        q,
        { team: r.team, id: r.recipient },
        accepted ? '微信已受理任务通知' : '微信任务通知未确认',
        String(r.seq)
      )
    })
  }
  return jobs.length
}
