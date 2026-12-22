import { z } from 'zod'
import { cap, json, log, nameText, requireThat, revCheck, safeList, uid } from './core.ts'
import type { Actor, Context } from './core.ts'
import type { Query } from './db.ts'
import { rules } from './workflow.ts'
import type { Area } from './workflow.ts'

export function canAddress(u: Actor) {
  return u.settings.fields.some(
    (f) => f.id === rules.addressField && f.active && (!f.internal || cap(u.perms, 'member.private'))
  )
}
export async function areaOptions(q: Query, team: string) {
  const row = await q.one('SELECT areas,area_rev FROM teams WHERE id=$1', [team])
  return { areas: (row.areas || []) as Area[], areaRev: Number(row.area_rev) }
}
export async function locationConfig(q: Query, u: Actor) {
  const { areas, areaRev } = await areaOptions(q, u.team)
  const shortcuts = await q.one('SELECT goods_rev,quick_goods FROM teams WHERE id=$1', [u.team])
  const presets: { name: string; unit: string }[] = shortcuts.quick_goods ?? rules.otherGoods.presets
  return {
    areas: canAddress(u) || cap(u.perms, 'settings.write') ? areas : [],
    areaRev,
    addressField: canAddress(u) ? rules.addressField : '',
    workflow: {
      delivery: rules.delivery,
      visit: rules.visit,
      channels: rules.channels,
      maxProducts: rules.maxProducts,
      otherGoods: {
        ...rules.otherGoods,
        presets,
        rev: shortcuts.goods_rev,
        units: [...new Set([...rules.otherGoods.units, ...presets.map((p) => p.unit)])]
      },
      maxAreas: rules.maxAreas,
      foregroundSeconds: rules.foregroundSeconds
    }
  }
}
export async function editAreas({ q, user: u, body }: Context) {
  const d = z
    .object({
      rev: z.number().int().positive(),
      areas: z
        .array(
          z
            .object({
              id: z.string().max(60).optional(),
              name: nameText,
              active: z.boolean()
            })
            .strict()
        )
        .max(rules.maxAreas)
    })
    .strict()
    .parse(body)
  const { areas: previous, areaRev } = await areaOptions(q, u.team)
  revCheck(areaRev, d.rev)
  const areas = d.areas.map((a) => {
    requireThat(!a.id || previous.some((old) => old.id === a.id), '片区已变化，请刷新')
    return { ...a, id: a.id || uid() }
  })
  requireThat(
    safeList(areas.map((a) => a.id)) && safeList(areas.map((a) => a.name.toLowerCase())),
    '片区名称或编号重复'
  )
  const used = await q.rows("SELECT DISTINCT area_id FROM members WHERE team=$1 AND area_id<>''", [u.team])
  const retired: string[] = []
  // Referenced areas are hidden from new selections, but retain their identity and remain searchable.
  for (const old of previous) {
    if (!areas.some((a) => a.id === old.id) && used.some((r) => r.area_id === old.id)) {
      retired.push(old.name)
      areas.push({ ...old, active: false })
    }
  }
  requireThat(
    areas.length <= rules.maxAreas && safeList(areas.map((a) => a.name.toLowerCase())),
    '已用片区会保留，请核对重复名称或数量上限'
  )
  await q.run('UPDATE teams SET areas=$2,area_rev=area_rev+1 WHERE id=$1', [u.team, json(areas)])
  await log(q, u, '维护配送片区', String(areaRev + 1), { previous, areas })
  return { areas, areaRev: areaRev + 1, retired }
}
