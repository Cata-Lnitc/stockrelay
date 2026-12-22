import type { Query } from './db.ts'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { key, nameText, requireThat, safeList } from './core.ts'

const state = z.object({ id: key, name: nameText })
export const areaSchema = state.extend({ active: z.boolean() }).strict()
export type Area = z.infer<typeof areaSchema>
const channel = state.extend({ message: nameText })
export const rules = z
  .object({
    addressField: key,
    areas: z.array(areaSchema),
    delivery: z.object({ pending: state, done: state, cancel: state, reversed: state }),
    visit: z.object({ pending: state, arrived: state, missed: state, closed: state }),
    channels: z.object({ invite: channel, delivery: channel, follow: channel }),
    deliveryOperation: key,
    historyLength: z.number().int().min(1).max(30),
    foregroundSeconds: z.number().int().min(3).max(300),
    messageQueueSeconds: z.number().int().min(5).max(300),
    maxProducts: z.number().int().min(1).max(80),
    otherGoods: z.object({
      maxPresets: z.number().int().positive().max(40),
      maxQuantity: z.number().int().positive().max(1000000),
      decimalPlaces: z.number().int().min(0).max(3),
      maxUnit: z.number().int().positive().max(20),
      maxSpec: z.number().int().positive().max(120),
      presets: z.array(z.object({ name: nameText, unit: nameText })).max(40),
      units: z.array(nameText).max(40)
    }),
    maxAreas: z.number().int().positive()
  })
  .parse(JSON.parse(await readFile(new URL('./workflow.json', import.meta.url), 'utf8')))
for (const group of [rules.delivery, rules.visit, rules.channels, rules.areas]) {
  requireThat(safeList(Object.values(group).map((s) => s.id)), '任务配置存在重复编号')
}
export const { delivery, visit, channels, otherGoods } = rules
requireThat(
  otherGoods.presets.length <= otherGoods.maxPresets &&
    otherGoods.presets.every((p) => p.unit.length <= otherGoods.maxUnit) &&
    otherGoods.units.every((unit) => unit.length <= otherGoods.maxUnit) &&
    safeList(otherGoods.presets.map((p) => p.name)) &&
    safeList(otherGoods.units),
  '其他货物预设或单位配置有误'
)
export type Channel = keyof typeof channels

// Invitations are snapshots of the member/config revision. Invalidate their notice
// in the same transaction as the revision change, including pending WeChat jobs.
export async function invalidateInvitations(q: Query, team: string, member?: string) {
  await q.run(
    `UPDATE task_alerts n SET retired=clock_timestamp()
   WHERE n.team=$1 AND n.kind=$2 AND n.retired IS NULL
    AND ($3::text IS NULL OR EXISTS(SELECT FROM appointments a WHERE a.team=n.team AND a.id=n.target AND a.member=$3))`,
    [team, channels.invite.id, member || null]
  )
}
