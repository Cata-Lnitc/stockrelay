/* A single, in-memory handoff. Production writes belong to the authenticated API. */
(function (root) {
  'use strict'
  const kinds = Object.freeze({
    catalog: Object.freeze({ tracksStock: true, decimals: 0 }),
    extra: Object.freeze({ tracksStock: false, decimals: 3 })
  })
  const steps = Object.freeze(['plan', 'receive', 'inventory'])
  const scale = Math.max(...Object.values(kinds).map(kind => kind.decimals))
  const max = 1_000_000
  const factor = 10 ** scale
  function quantity(text, kind) {
    const raw = String(text).trim()
    if (!/^\d+(?:\.\d+)?$/.test(raw)) return null
    const [whole, fraction = ''] = raw.split('.')
    if (!Object.hasOwn(kinds, kind) || fraction.length > kinds[kind].decimals) return null
    const value = Number(whole) * factor + Number(fraction.padEnd(scale, '0'))
    return Number.isSafeInteger(value) && value <= max * factor ? value : null
  }
  function units(value) {
    return String(value / factor)
  }
  // Apply steps in scaled units, keeping a fractional quantity exact.
  function nudge(text, kind, direction, ceiling = null) {
    const raw = String(text).trim()
    const amount = raw ? quantity(raw, kind) : 0
    if (amount === null || (!raw && direction < 0)) return text
    const limit = ceiling == null ? max * factor : ceiling
    if (direction < 0) return units(Math.max(0, amount - factor))
    return amount >= limit ? text : units(Math.min(limit, amount + factor))
  }
  function fillMissing(lines, inputs) {
    return inputs.map((value, i) => String(value).trim() ? value : units(lines[i].count))
  }
  function invalid(code, field, position) {
    throw Object.assign(Error(code), { field, position })
  }
  function round() {
    let index = 0
    let lines = []
    const snapshot = () => ({ step: steps[index], lines: lines.map(item => ({ ...item })) })
    function put({ name, unit, kind, available, planned }, position) {
      if (index !== 0 || !Object.hasOwn(kinds, kind)) throw Error('state')
      if (position != null && (!Number.isInteger(position) || !lines[position])) throw Error('state')
      name = name.trim()
      unit = unit.trim()
      if (!name || name.length > 60) invalid('fields', 'item')
      if (!unit || unit.length > 10) invalid('fields', 'unit')
      const key = name.normalize('NFKC').replace(/\s/g, '').toLowerCase()
      if (lines.some((line, i) => i !== position && line.key === key)) invalid('duplicate', 'item')
      const count = quantity(planned, kind)
      const stock = kinds[kind].tracksStock ? quantity(available, kind) : null
      if (kinds[kind].tracksStock && stock === null) invalid('stockError', 'available')
      if (count === null || count <= 0) invalid('quantity', 'planned')
      if (stock !== null && count > stock) invalid('over', 'planned')
      lines[position ?? lines.length] = { key, name, unit, kind, stock, count }
    }
    function remove(position) {
      if (index !== 0 || !Number.isInteger(position) || !lines[position]) throw Error('state')
      lines.splice(position, 1)
    }
    function assign() {
      if (index !== 0 || !lines.length) throw Error('empty')
      index++
    }
    function complete(actual) {
      if (index !== 1 || !Array.isArray(actual) || lines.length !== actual.length) throw Error('state')
      const updated = lines.map((line, i) => {
        const sent = quantity(actual[i], line.kind)
        if (sent === null || sent > line.count) invalid('receipt', 'actual', i)
        return { ...line, sent, left: line.count - sent, after: line.stock === null ? null : line.stock - sent }
      })
      if (!updated.some(line => line.sent > 0)) invalid('none', 'actual', 0)
      lines = updated
      index++
    }
    function resume() {
      if (index !== 2 || !lines.some(line => line.left)) throw Error('state')
      lines = lines.filter(line => line.left).map(({ key, name, unit, kind, after, left }) =>
        ({ key, name, unit, kind, stock: after, count: left }))
      index = 0
    }
    function update(position, entry) {
      if (position == null) throw Error('state')
      put(entry, position)
    }
    const add = entry => put(entry, null)
    return Object.freeze({ snapshot, add, update, remove, assign, complete, resume })
  }
  const model = Object.freeze({ round, units, quantity, nudge, fillMissing, kinds, steps, max })
  if (typeof module !== 'undefined' && module.exports) module.exports = model
  else root.StockRelay = model
})(globalThis)
