import type { Services } from './providers.ts'
import crypto from 'node:crypto'
import { z } from 'zod'
import type { DB, Query, Row } from './db.ts'
import type { Settings } from './policy.ts'

export class Fault extends Error {
  status: number
  constructor(msg: string, status = 400) {
    super(msg)
    this.status = status
  }
}
export function requireThat(test: any, msg: string, status = 400): asserts test {
  if (!test) throw new Fault(msg, status)
}
export const uid = () => crypto.randomUUID()
export const hash = (text: string | Buffer) => crypto.createHash('sha256').update(text).digest('hex')
export const json = (v: unknown) => JSON.stringify(v)
export const dateCN = (d: Date | number = new Date()) =>
  new Date(Number(d) + 8 * 3600_000).toISOString().slice(0, 10)
export const stampCN = (d: Date | number = new Date()) =>
  new Date(Number(d) + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')
export const nextDay = (s: string, n = 1) =>
  new Date(Date.parse(s) + n * 86400_000).toISOString().slice(0, 10)
export const gap = (s: string, t: string) => Math.round((Date.parse(t) - Date.parse(s)) / 86400_000)
export const day = z.string().date()
export const key = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,35}$/)
  .refine((s) => !['constructor', 'prototype', 'toString', 'valueOf'].includes(s), '编号不合法')
export const nameText = z.string().trim().min(1).max(60)
export const qty = z.number().int().positive().max(1_000_000)
export const mobile = z
  .string()
  .trim()
  .regex(/^1[0-9]{10}$/, '需要 11 位手机号')
export const mask = (p: string) => (p ? p.slice(0, 3) + '****' + p.slice(-4) : '')
export const safeList = <T>(a: T[]) => new Set(a).size === a.length
export const cap = (list: string[], p: string) => list.includes(p)
export type Actor = {
  team: string
  teamName: string
  id: string
  name: string
  owner: boolean
  personal: boolean
  administrator: boolean
  role: string
  perms: string[]
  settings: Settings
  configRev: number
}
export type Reply = { code?: number; body?: any; bytes?: Buffer; filename?: string }
export type Context = {
  db: DB
  services?: Services
  q: Query
  user: Actor
  body: any
  params: Record<string, string>
  input: URLSearchParams
  token: string
  raw: Buffer
  demo: boolean
  now: string
}
export type Handler = (ctx: Context) => Promise<any>
export type Route = {
  method: string
  path: string
  permission?: string
  handler: Handler
  open?: boolean
  file?: boolean
}
export async function log(
  q: Query,
  user: Pick<Actor, 'team' | 'id'>,
  action: string,
  target = '',
  data: Row = {}
) {
  await q.run('INSERT INTO audit(team,actor,action,target,data) VALUES($1,$2,$3,$4,$5)', [
    user.team,
    user.id,
    action,
    target,
    json(data)
  ])
}
export function check(user: Actor, perm: string) {
  requireThat(cap(user.perms, perm), '当前账号未获此权限', 403)
}
export async function once<T>(c: Context, body: any, run: () => Promise<T>): Promise<T> {
  const { q, user: u } = c
  const request = z.string().min(12).max(128).parse(body.requestId)
  const fingerprint = hash(json({ args: body, path: c.params }))
  const r = await q.one('SELECT fingerprint,response FROM receipts WHERE team=$1 AND actor=$2 AND key=$3', [
    u.team,
    u.id,
    request
  ])
  if (r) {
    requireThat(r.fingerprint === fingerprint, '该提交编号已用于其他内容。请刷新后重试', 409)
    return r.response
  }
  const result = await run()
  await q.run('INSERT INTO receipts(team,actor,key,fingerprint,response) VALUES($1,$2,$3,$4,$5)', [
    u.team,
    u.id,
    request,
    fingerprint,
    json(result)
  ])
  return result
}
export function revCheck(current: number, requested: number) {
  requireThat(current === requested, '资料已更新，请刷新后重新核对', 409)
}
export function inRange(value: string, from: string, to: string) {
  return value >= from && value <= to
}
