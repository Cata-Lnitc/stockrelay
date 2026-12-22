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
  function round() {
    let index = 0
    let lines = []
    const snapshot = () => ({ step: steps[index], lines: lines.map(item => ({ ...item })) })
    function add({ name, unit, kind, available, planned }) {
      if (index !== 0 || !Object.hasOwn(kinds, kind)) throw Error('state')
      name = name.trim()
      unit = unit.trim()
      if (!name || !unit || name.length > 60 || unit.length > 10) throw Error('fields')
      const key = name.normalize('NFKC').replace(/\s/g, '').toLowerCase()
      if (lines.some(line => line.key === key)) throw Error('duplicate')
      const count = quantity(planned, kind)
      const stock = kinds[kind].tracksStock ? quantity(available, kind) : null
      if (count === null || count <= 0 || (kinds[kind].tracksStock && stock === null)) throw Error('quantity')
      if (stock !== null && count > stock) throw Error('over')
      lines.push({ key, name, unit, kind, stock, count })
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
        if (sent === null || sent > line.count) throw Error('receipt')
        return { ...line, sent, left: line.count - sent, after: line.stock === null ? null : line.stock - sent }
      })
      if (!updated.some(line => line.sent > 0)) throw Error('none')
      lines = updated
      index++
    }
    function resume() {
      if (index !== 2 || !lines.some(line => line.left)) throw Error('state')
      lines = lines.filter(line => line.left).map(({ key, name, unit, kind, after, left }) =>
        ({ key, name, unit, kind, stock: after, count: left }))
      index = 0
    }
    return Object.freeze({ snapshot, add, remove, assign, complete, resume })
  }
  const model = Object.freeze({ round, units, kinds, steps, max })
  if (typeof module !== 'undefined' && module.exports) module.exports = model
  else root.StockRelay = model
})(globalThis)
