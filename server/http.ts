import { saveDelivery, deliveryDetail, completeDelivery, cancelDelivery, deliveryList } from './delivery.ts'
import { manageVisits, verifyAttendance, finishFollow, visits } from './visits.ts'
import { alerts, markSeen, alertPulse, subscribeTask, cancelTaskSubscription } from './alerts.ts'
import http from 'node:http'
import { grant, subscription, cancel } from './subscriptions.ts'
import type { Services } from './providers.ts'
import { resolve, extname, sep } from 'node:path'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { latestDelivery, recentDelivery } from './delivery-history.ts'
import { check, dateCN, Fault, hash, requireThat, stampCN } from './core.ts'
import type { Actor, Context, Handler, Route } from './core.ts'
import type { DB } from './db.ts'
import { accountChange, accountList, getSettings, setConfig } from './policy.ts'
import { findActor, logout, me, options, sendCode, verify } from './auth.ts'
import { listMembers, detail, saveMember, setArchive, removeMember } from './members.ts'
import { editAreas } from './areas.ts'
import { editGoodsPresets } from './other-goods.ts'
import { postBill, reverseBill, report } from './ledger.ts'
import { assignments, assign, finish, getRoster, myTasks, seen, inbox } from './roster.ts'
import { blank, exportReport, exportRoster, importBook, inventoryExport } from './exchange.ts'

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const routes: Route[] = []
function route(method: string, path: string, auth: string, h: Handler, file = false) {
  routes.push({ method, path, permission: auth, handler: h, open: auth === 'guest', file })
}
route('GET', '/auth/options', 'guest', options)
route('POST', '/auth/code', 'guest', sendCode)
route('POST', '/auth/verify', 'guest', verify)
route('POST', '/auth/logout', 'session', logout)
route('GET', '/me', 'session', me)
route('POST', '/areas', 'settings.write', editAreas)
route('POST', '/goods-presets', 'settings.write', editGoodsPresets)
route('GET', '/members', 'member.read', listMembers)
route('POST', '/members', 'member.write', saveMember)
route('GET', '/members/:id', 'member.read', detail)
route('POST', '/members/:id', 'member.write', saveMember)
route('POST', '/members/:id/archive', 'member.archive', setArchive)
route('POST', '/members/:id/remove', 'member.delete', removeMember)
route('POST', '/bills', 'bill.post', postBill)
route('POST', '/bills/:id/reverse', 'bill.reverse', reverseBill)
route('GET', '/inventory/export', 'inventory.export', inventoryExport)
route('GET', '/report', 'report.read', report)
route('GET', '/report/export', 'report.export', exportReport)
route('GET', '/subscriptions', 'roster.read', async (c) => ({ next: await subscription(c) }))
route('POST', '/subscriptions', 'roster.read', grant)
route('POST', '/subscriptions/cancel', 'roster.read', cancel)
async function watchMember(c: Context) {
  const id = c.input.get('member')
  if (!id) return {}
  check(c.user, 'member.read')
  const row = await c.q.one(
    'SELECT rev FROM members WHERE team=$1 AND id=$2 AND (NOT archived OR $3::boolean)',
    [c.user.team, id, c.user.perms.includes('member.archive')]
  )
  return {
    watchedRev: row?.rev ?? null,
    watchedDelivery: row ? latestDelivery(await recentDelivery(c, id, true)) : ''
  }
}
route('GET', '/pulse', 'session', async (c) => ({
  ...(await alertPulse(c)),
  ...(await watchMember(c)),
  rev: c.user.configRev,
  areaRev: (await c.q.one('SELECT area_rev FROM teams WHERE id=$1', [c.user.team])).area_rev,
  now: c.now,
  role: c.user.role,
  ...(c.user.owner ? await inbox(c) : {})
}))
route('GET', '/inbox', 'roster.read', inbox)
route('GET', '/roster', 'roster.read', getRoster)
route('POST', '/roster/assign', 'roster.assign', assign)
route('POST', '/roster/:id/finish', 'roster.assign', finish)
route('POST', '/roster/seen', 'roster.read', seen)
route('GET', '/roster/export', 'roster.export', exportRoster)
route('GET', '/tasks', 'task.read', myTasks)
route('GET', '/work', 'task.read', async (c) => {
  requireThat(![...c.input.keys()].length, '只能查询本人任务', 403)
  // Take the change marker first. A concurrent submission will cause another
  // refresh even if this read only saw some of the changes.
  const marker = await alertPulse(c)
  const invitations = await assignments(c.q, c.user, c.now, null, true)
  const deliveries = await deliveryList(c)
  const follow = await visits(c)
  const notifications = await alerts(c)
  const current = new Set(
    [...invitations, ...deliveries.filter((d) => d.pending && d.mine), ...follow].map((t) => t.id)
  )
  return {
    now: c.now,
    invitations,
    deliveries,
    follow,
    ...notifications,
    rows: notifications.rows.filter((a) => current.has(a.target)),
    ...marker
  }
})
route('GET', '/visits', 'roster.assign', manageVisits)
route('POST', '/visits/:id', 'roster.assign', verifyAttendance)
route('POST', '/visits/:id/close', 'task.read', finishFollow)
route('POST', '/deliveries', 'delivery.assign', saveDelivery)
route('GET', '/deliveries/:id', 'delivery.assign', deliveryDetail)
route('POST', '/deliveries/:id', 'delivery.assign', saveDelivery)
route('POST', '/deliveries/:id/complete', 'delivery.assign', completeDelivery)
route('POST', '/deliveries/:id/cancel', 'delivery.assign', cancelDelivery)
route('POST', '/work/seen', 'task.read', markSeen)
route('POST', '/work/subscribe', 'task.read', subscribeTask)
route('POST', '/work/unsubscribe', 'task.read', cancelTaskSubscription)
route('GET', '/config', 'settings.write', getSettings)
route('POST', '/config', 'settings.write', setConfig)
route('GET', '/staff', 'staff.write', accountList)
route('POST', '/staff', 'staff.write', accountChange)
route('GET', '/transfer/template', 'import.write', blank)
route('POST', '/transfer/import', 'import.write', importBook, true)
route('GET', '/audit', 'audit.read', async ({ q, user: u }) =>
  q.rows(
    `SELECT a.seq::text,a.action,a.target,a.created,s.name
  FROM audit a LEFT JOIN staff s ON a.team=s.team AND a.actor=s.id WHERE a.team=$1 ORDER BY a.seq DESC LIMIT 120`,
    [u.team]
  )
)
function resolveRoute(path: string, method: string) {
  const inParts = path.split('/')
  for (const r of routes) {
    if (r.method !== method) continue
    const parts = r.path.split('/'),
      params: Record<string, string> = {}
    if (parts.length !== inParts.length) continue
    if (
      parts.every((seg, i) =>
        seg.startsWith(':') ? !!(params[seg.slice(1)] = decodeURIComponent(inParts[i])) : seg === inParts[i]
      )
    )
      return { r, params }
  }
  throw new Fault('未找到接口', 404)
}
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml'
}
export function buildServer(db: DB, demo: boolean, webRoot: string, services: Services = {}) {
  if (demo && (services.sendOtp || services.wx || services.taskWx)) throw Error('演示环境不能启用外部服务')
  const counts = new Map<string, { ts: number; n: number }>()
  function take(k: string, max: number) {
    const now = Date.now()
    for (const [key, v] of counts) if (v.ts < now) counts.delete(key)
    const r = counts.get(k) || { ts: now + 60000, n: 0 }
    r.n++
    counts.set(k, r)
    requireThat(r.n <= max, '操作频繁，请稍后再试', 429)
  }
  return http.createServer(async (req, res) => {
    const reply = (code: number, body: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    try {
      const host = req.headers.host || ''
      const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)
      const allowed = services.origin || 'http://' + host
      requireThat(services.origin ? host === new URL(services.origin).host : local, '访问地址不匹配', 403)
      const url = new URL(req.url || '/', allowed),
        method = req.method || 'GET'
      if (req.headers.origin)
        requireThat(
          req.headers.origin === allowed || (!demo && req.headers.origin === 'https://servicewechat.com'),
          '请从工作台操作',
          403
        )
      if (services.origin) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
      if (url.pathname === '/api/health') return reply(200, { app: 'stockrelay', local: demo, version })
      if (!url.pathname.startsWith('/api/')) {
        requireThat(method === 'GET' || method === 'HEAD', '页面不存在', 404)
        const dest = resolve(
          webRoot,
          '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)
        )
        const type = mime[extname(dest)]
        requireThat(dest.startsWith(resolve(webRoot) + sep) && type, '页面不存在', 404)
        const file = await readFile(dest).catch(() => null)
        requireThat(file, '页面文件尚未生成', 404)
        res.setHeader('Content-Type', type)
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
        )
        res.end(file)
        return
      }
      const { r, params } = resolveRoute(url.pathname.slice(4), method)
      const token = String(req.headers.authorization || '').replace(/^Bearer /, '')
      take(
        r.open ? 'open:' + req.socket.remoteAddress : 'endpoint:' + hash(token),
        r.open ? 100 : 500
      )
      if (!r.open) requireThat(/^[a-f0-9]{64}$/.test(token), '登录状态无效', 401)
      const chunks: Buffer[] = []
      let length = 0
      for await (const buf of req) {
        length += buf.length
        requireThat(length <= (r.file ? 6 * 1024 * 1024 : 768 * 1024), '请求过大，请拆成较小批次', 413)
        chunks.push(buf)
      }
      const raw = Buffer.concat(chunks)
      let body: any = {}
      if (method !== 'GET' && !r.file && length) {
        requireThat(req.headers['content-type']?.startsWith('application/json'), '需要 JSON 数据')
        try {
          body = JSON.parse(raw.toString())
        } catch {
          throw new Fault('无法解析输入')
        }
        requireThat(body && typeof body === 'object' && !Array.isArray(body), '请求格式有误')
      }
      const result = await db.tx(async (q) => {
        const user = r.open ? ({} as Actor) : await findActor(q, token, method !== 'GET')
        if (!r.open && r.permission !== 'session') check(user, r.permission!)
        if (r.handler === detail) take('view:' + user.team + user.id, 90)
        const ctx: Context = {
          q,
          user,
          db,
          token,
          demo,
          services,
          raw,
          params,
          input: url.searchParams,
          body,
          now: dateCN()
        }
        return r.handler(ctx)
      })
      if (result?.bytes) {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        res.setHeader(
          'Content-Disposition',
          "attachment; filename*=UTF-8''" + encodeURIComponent(result.filename)
        )
        res.end(result.bytes)
      } else if (typeof result?.code === 'number' && result?.body) reply(result.code, result.body)
      else reply(200, result ?? {})
    } catch (e: any) {
      if (e instanceof Fault) return reply(e.status, { message: e.message })
      if (e instanceof z.ZodError) {
        const issue = e.issues[0]
        return reply(400, { message: '填写不完整或格式不符（' + issue.path.join('.') + '）' })
      }
      if (e?.code === '23505') return reply(409, { message: '编号或纸质单号重复，请核实原记录' })
      if (e?.code === '23503') return reply(409, { message: '关联的业务记录不存在或仍受引用' })
      if (e?.code === '22007' || e?.code === '22008') return reply(400, { message: '日期不正确' })
      console.error(stampCN(), 'Request failed', e?.code || e?.name || 'unknown')
      return reply(500, { message: '系统未完成本次操作，请核对后重试' })
    }
  })
}
