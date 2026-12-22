import crypto from 'node:crypto'
import { z } from 'zod'
import { hash, log, mobile, requireThat } from './core.ts'
import type { Query, Row } from './db.ts'
import type { Actor, Context } from './core.ts'
import { alertPulse } from './alerts.ts'
import { locationConfig } from './areas.ts'
import { permissionList, publicConfig, staffList } from './policy.ts'
import type { Settings } from './policy.ts'

export const authForm = z.object({ team: z.string().min(1).max(40), phone: mobile })
const otpSecret = crypto.randomBytes(32)
function codeHash(team: string, id: string, code: string) {
  return crypto.createHmac('sha256', otpSecret).update([team, id, code].join('|')).digest('hex')
}
const credentials = { minutes: 5, attempts: 5, resend: 45, hours: 12 }
export async function findActor(q: Query, token: string, write = false): Promise<Actor> {
  requireThat(token, '请先登录', 401)
  const row = await q.one(
    `SELECT a.id,a.name,a.role,a.owner,a.administrator,a.team,t.personal,t.name AS team_name,t.config,t.rev
    FROM sessions s JOIN staff a ON s.team=a.team AND s.staff_id=a.id JOIN teams t ON a.team=t.id
    WHERE s.token=$1 AND s.expires>now() AND a.active AND a.verified ` + (write ? 'FOR UPDATE OF t' : ''),
    [hash(token)]
  )
  requireThat(row, '登录已过期或账号已停用', 401)
  const s = row.config as Settings
  const fullAccess = !!(row.owner || row.administrator)
  const perms = permissionList(s, row.role, fullAccess, row.personal)
  requireThat(perms.length, '此角色未启用', 403)
  return {
    team: row.team,
    teamName: row.team_name,
    id: row.id,
    name: row.name,
    owner: fullAccess,
    administrator: row.administrator,
    personal: row.personal,
    role: row.role,
    settings: s,
    perms,
    configRev: row.rev
  }
}
async function issue(q: Query, r: Row) {
  const token = crypto.randomBytes(32).toString('hex')
  await q.run(`UPDATE staff SET verified=true WHERE team=$1 AND id=$2`, [r.team, r.id])
  await q.run('DELETE FROM sessions WHERE expires<=now()')
  await q.run(
    `INSERT INTO sessions(token,team,staff_id,expires) VALUES($1,$2,$3,now()+$4*INTERVAL '1 hour')`,
    [hash(token), r.team, r.id, credentials.hours]
  )
  await log(q, { team: r.team, id: r.id }, '员工登录')
  return { token }
}
export async function options({ demo }: Context) {
  return { local: demo }
}
export async function sendCode({ q, demo, body, services, now }: Context) {
  const { team, phone } = authForm.parse(body)
  const row = await q.one('SELECT id FROM staff WHERE team=$1 AND active AND phone=$2 FOR UPDATE', [
    team,
    phone
  ])
  if (!row && !demo) return { wait: credentials.resend }
  requireThat(row, '未受邀或账号已停用，请联系本组组长', 403)
  if (!demo) {
    const rate = await q.one(
      `INSERT INTO sms_limit(team,actor,day) VALUES($1,$2,$3)
    ON CONFLICT(team,actor) DO UPDATE SET last_sent=now(),day=$3,
      sent=CASE WHEN sms_limit.day=$3 THEN sms_limit.sent+1 ELSE 1 END
    WHERE sms_limit.last_sent<=now()-$4*INTERVAL '1 second' AND (sms_limit.day<>$3 OR sms_limit.sent<$5) RETURNING sent`,
      [team, row.id, now, credentials.resend, 10]
    )
    requireThat(rate, '获取次数过多，请稍后再试', 429)
  }
  const existing = await q.one(
    `SELECT id FROM (SELECT staff_id AS id FROM credentials WHERE team=$1 AND staff_id=$2 AND issued>now()-$3*INTERVAL '1 second') t`,
    [team, row.id, credentials.resend]
  )
  requireThat(!existing, '请求过于频繁，稍后再试', 429)
  const otp = String(crypto.randomInt(100000, 1000000))
  await q.run(
    `INSERT INTO credentials(team,staff_id,digest,expires) VALUES($1,$2,$3,now()+$4*INTERVAL '1 minute')
    ON CONFLICT(team,staff_id) DO UPDATE SET digest=EXCLUDED.digest,expires=EXCLUDED.expires,failures=0,issued=now()`,
    [team, row.id, codeHash(team, row.id, otp), credentials.minutes]
  )
  if (demo) {
    // Development only. The caller must also have access to the local terminal.
    if (!process.stdout.isTTY) throw new Error('Use an interactive terminal for local sign-in')
    process.stdout.write('StockRelay / local sign-in  ' + otp + '\n')
    return { wait: credentials.resend }
  }
  requireThat(services?.sendOtp, '尚未接入已审核的短信服务', 503)
  await services.sendOtp(phone, otp, credentials.minutes)
  return { wait: credentials.resend }
}
export async function verify({ q, body }: Context) {
  const { team, phone, code } = authForm.extend({ code: z.string().regex(/^[0-9]{6}$/) }).parse(body)
  const item = await q.one(
    `SELECT a.id,a.team,c.digest FROM credentials c JOIN staff a ON a.team=c.team AND a.id=c.staff_id
    WHERE a.team=$1 AND a.phone=$2 AND a.active AND c.expires>now() AND c.failures<$3 FOR UPDATE OF c`,
    [team, phone, credentials.attempts]
  )
  if (
    !item ||
    !crypto.timingSafeEqual(Buffer.from(item.digest), Buffer.from(codeHash(team, item.id, code)))
  ) {
    if (item)
      await q.run('UPDATE credentials SET failures=failures+1 WHERE team=$1 AND staff_id=$2', [
        team,
        item.id
      ])
    return { code: 401, body: { message: '验证码错误或已失效' } }
  }
  await q.run('DELETE FROM credentials WHERE team=$1 AND staff_id=$2', [team, item.id])
  return issue(q, item)
}
export async function logout({ q, token }: Context) {
  await q.run('DELETE FROM sessions WHERE token=$1', [hash(token)])
  return { done: true }
}
export async function me(c: Context) {
  const { user: u, q, demo, now } = c
  return {
    name: u.name,
    id: u.id,
    team: u.team,
    teamName: u.teamName,
    owner: u.owner,
    personal: u.personal,
    roleName: u.administrator
      ? '开发管理者'
      : u.owner
        ? '组长'
        : u.personal
          ? '业务员'
          : u.settings.roles.find((r) => r.id === u.role)?.name,
    permissions: u.perms,
    configRev: u.configRev,
    config: publicConfig(u),
    ...(await locationConfig(q, u)),
    ...(await alertPulse(c)),
    demo,
    now,
    staff: await staffList(q, u)
  }
}
