// Works in a browser, a server-side JS runtime, or an app with a fetch adapter.
// This module has no global session and never persists credentials.
export class RelayError extends Error {
  constructor(status, message) {
    super(message || 'Request failed')
    this.name = 'RelayError'
    this.status = status
  }
}

function endpoint(address) {
  const url = new URL(address)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.search || url.hash || url.username || url.password ||
      !(url.protocol === 'https:' || (loopback && url.protocol === 'http:'))) {
    throw new TypeError('Choose HTTPS or a local loopback endpoint')
  }
  return url.href.replace(/\/+$/, '')
}

const segment = value => {
  if (!/^[\w-]+$/.test(value) || typeof value !== 'string') throw new TypeError('Invalid resource ID')
  return encodeURIComponent(value)
}

export function stockRelay({ base, token = '', transport = globalThis.fetch } = {}) {
  const root = endpoint(base ?? new URL('/api', globalThis.location.href).href)
  if (typeof transport !== 'function') throw new TypeError('A fetch-compatible transport is required')
  if (token && !/^[a-f0-9]{64}$/.test(token)) throw new TypeError('Malformed session')
  async function send(path, payload, signal) {
    const headers = { Accept: 'application/json' }
    if (token) headers.Authorization = 'Bearer ' + token
    if (payload !== undefined) headers['Content-Type'] = 'application/json'
    const response = await transport(root + path, {
      method: payload === undefined ? 'GET' : 'POST',
      headers, body: payload === undefined ? undefined : JSON.stringify(payload),
      redirect: 'error', credentials: 'omit', cache: 'no-store', signal
    })
    const result = await response.json().catch(() => null)
    if (!response.ok || !result) throw new RelayError(response.status, result?.message)
    return result
  }
  const deliveryPath = id => '/deliveries/' + segment(id)
  return Object.freeze({
    health: signal => send('/health', undefined, signal),
    requestCode: (team, phone) => send('/auth/code', { team, phone }),
    async signIn(team, phone, code) {
      const session = await send('/auth/verify', { team, phone, code })
      if (!session.token) throw new RelayError(401, 'Missing session')
      return stockRelay({ base: root, token: session.token, transport })
    },
    signOut: () => send('/auth/logout', {}),
    me: signal => send('/me', undefined, signal),
    work: signal => send('/work', undefined, signal),
    members: (filters = {}, signal) => send('/members?' + new URLSearchParams(filters), undefined, signal),
    member: (id, signal) => send('/members/' + segment(id), undefined, signal),
    delivery: (id, signal) => send(deliveryPath(id), undefined, signal),
    dispatch: plan => send('/deliveries', plan),
    revise: (id, plan) => send(deliveryPath(id), plan),
    cancel: (id, change) => send(deliveryPath(id) + '/cancel', change),
    complete: (id, receipt) => send(deliveryPath(id) + '/complete', receipt),
    visits: signal => send('/visits', undefined, signal),
    closeFollowUp: (id, result) => send('/visits/' + segment(id) + '/close', result),
    report: (day, signal) => send('/report?' + new URLSearchParams(day ? { day } : {}), undefined, signal)
  })
}

// The caller must have explicitly confirmed each quantity. Never copy the planned
// quantity into a receipt on behalf of a recipient. Keep the request ID for retries.
export function prepareReceipt(detail, { stock, extras, requestId, remainingDay, outcome = '' }) {
  const { task, configRev } = detail
  if (!task.canComplete) throw new TypeError('The current user cannot complete this delivery')
  if (!requestId || requestId.length < 12) throw new TypeError('Provide a stable request ID')
  function collect(lines, actual, key, integral) {
    if (!(actual instanceof Map) || actual.size !== lines.length) throw new TypeError('Check every line')
    return lines.map(line => {
      const qty = actual.get(line[key])
      if (!Number.isFinite(qty) || qty < 0 || qty > line.qty || (integral && !Number.isInteger(qty)))
        throw new RangeError('Check actual quantity')
      return { [key]: line[key], qty }
    })
  }
  const lines = collect(task.lines, stock, 'sku', true)
  const other = collect(task.extras, extras, 'id', false)
  if (![...lines, ...other].some(line => line.qty > 0)) throw new RangeError('Enter a delivered quantity')
  return {
    requestId, rev: task.rev, memberRev: task.member_rev, configRev, lines, extras: other,
    outcome, ...(remainingDay ? { remainingDay } : {})
  }
}
