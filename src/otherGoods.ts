// Shared by the H5 and WeChat builds. A note is never silently submitted as a line.
export type QuickGood = { name: string; spec: string; unit: string; qty: number }
export type ExtraRules = {
  units: string[]
  maxQuantity: number
  decimalPlaces: number
  maxUnit: number
  maxSpec: number
}
export function goodsCount(text: string, rules: ExtraRules) {
  const v = String(text ?? '').trim()
  if (!/^\d+(?:\.\d+)?$/.test(v) || (v.split('.')[1]?.length || 0) > rules.decimalPlaces) return NaN
  const n = Number(v)
  return Number.isFinite(n) && n <= rules.maxQuantity ? n : NaN
}
export function itemKey(p: { name: string; spec?: string; unit: string }) {
  return [p.name, p.spec || '', p.unit].map((v) => v.replace(/\s+/g, '').toLowerCase()).join('\u0001')
}
export function parseGoods(input: string, rules: ExtraRules): QuickGood[] {
  const text = input.trim().replace(/([０-９．])/g, (v) => String.fromCharCode(v.charCodeAt(0) - 65248))
  if (!text || !rules.units.length) return []
  const units = rules.units
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length)
  const token = new RegExp(
    '^([^、，,；;\\s×*]+?)\\s*[×*]?\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(' +
      units.join('|') +
      ')(?:[、，,；;\\s]+|$)'
  )
  const items = new Map<string, QuickGood>()
  let rest = text
  while (rest) {
    const m = token.exec(rest)
    if (!m || m[1].length > 60 || !/[^\d.]/.test(m[1])) return []
    const qty = goodsCount(m[2], rules)
    if (!qty) return []
    const good = { name: m[1], spec: '', unit: m[3], qty }
    const id = itemKey(good)
    good.qty = Number((qty + (items.get(id)?.qty || 0)).toFixed(rules.decimalPlaces))
    if (good.qty > rules.maxQuantity) return []
    items.set(id, good)
    rest = rest.slice(m[0].length)
  }
  return Array.from(items.values())
}
