import { z } from 'zod'
import { json, log, requireThat, revCheck, safeList, uid } from './core.ts'
import type { Context } from './core.ts'
import { otherGoods as settings } from './workflow.ts'

// Quantities stay in the submitted unit. No conversion to, or automatic creation of, catalog products.
const text = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .regex(/^[^\u0000-\u001f\u007f]*$/u)
const quantity = z
  .number()
  .finite()
  .min(0)
  .max(settings.maxQuantity)
  .refine((v) => Number(v.toFixed(settings.decimalPlaces)) === v, '请核对其他货物数量的小数位')
export const otherItem = z
  .object({
    name: text(60).refine(Boolean),
    spec: text(settings.maxSpec).default(''),
    unit: text(settings.maxUnit).refine(Boolean),
    qty: quantity.refine((v) => v > 0, '其他货物数量必须大于 0')
  })
  .strict()
export const deliveredItem = z.object({ id: z.string().uuid(), qty: quantity }).strict()
type OtherItem = z.infer<typeof otherItem>
type Recorded = OtherItem & { id: string }
const clean = (v: string) =>
  v
    .normalize('NFKC')
    .replace(/[\s\u200b-\u200d\ufeff]/gu, '')
    .toLowerCase()

export function resolveOther(c: Context, items: OtherItem[]) {
  const catalog = new Set(c.user.settings.products.flatMap((p) => [p.name, p.id, ...p.aliases].map(clean)))
  requireThat(
    safeList(items.map((p) => JSON.stringify([p.name, p.spec, p.unit].map(clean)))),
    '相同货物、规格与单位请合并为一行'
  )
  return items.map((p) => {
    requireThat(clean(p.name) && clean(p.unit), '请填写其他货物名称和单位')
    requireThat(!catalog.has(clean(p.name)), p.name + ' 已建档，请从库存产品中选择。停用品请联系组长。')
    return { ...p, id: uid() }
  })
}

// Group-wide shortcuts have their own revision. Changing them must not invalidate
// pending invitations or rewrite any existing receipt.
const preset = otherItem.pick({ name: true, unit: true })
export async function editGoodsPresets({ q, user: u, body }: Context) {
  const d = z
    .object({ rev: z.number().int().positive(), presets: z.array(preset).max(settings.maxPresets) })
    .strict()
    .parse(body)
  const row = await q.one('SELECT quick_goods,goods_rev FROM teams WHERE id=$1 FOR UPDATE', [u.team])
  revCheck(row.goods_rev, d.rev)
  requireThat(safeList(d.presets.map((p) => clean(p.name))), '快捷货物名称重复，请合并后保存')
  const catalog = new Set(u.settings.products.flatMap((p) => [p.name, p.id, ...p.aliases].map(clean)))
  for (const p of d.presets) {
    requireThat(clean(p.name) && clean(p.unit), '请填写完整货名和单位')
    requireThat(!catalog.has(clean(p.name)), p.name + ' 已建档，请使用库存产品')
  }
  await q.run('UPDATE teams SET quick_goods=$2,goods_rev=goods_rev+1 WHERE id=$1', [
    u.team,
    json(d.presets)
  ])
  await log(q, u, '维护常用货物', String(d.rev + 1), {
    previous: row.quick_goods ?? settings.presets,
    presets: d.presets
  })
  return { rev: d.rev + 1, presets: d.presets }
}

export function receiveOther(plan: Recorded[], submitted: z.infer<typeof deliveredItem>[]) {
  const quantities = new Map(submitted.map((l) => [l.id, l.qty]))
  requireThat(
    quantities.size === plan.length &&
      submitted.length === plan.length &&
      plan.every((l) => quantities.has(l.id) && quantities.get(l.id)! <= l.qty),
    '请核对每种其他货物的实送数量，不得遗漏或超过计划'
  )
  const actual = plan.map(({ id, name, spec, unit, qty }) => {
    const delivered = quantities.get(id)!
    const remaining = Number((qty - delivered).toFixed(settings.decimalPlaces))
    return { id, name, spec, unit, planned: qty, delivered, remaining }
  })
  const remaining = actual
    .filter((l) => l.remaining > 0)
    .map(({ name, spec, unit, remaining: qty }) => ({ name, spec, unit, qty }))
  return { actual, remaining, delivered: actual.some((l) => l.delivered > 0) }
}
