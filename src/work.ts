import { reactive, computed } from 'vue'
import { version } from '../package.json'
export const release = 'V' + version
export type Row = Record<string, any>
export type RefItem = { id: string; name: string; [k: string]: any }
type Identity = {
  name: string
  id: string
  team: string
  teamName: string
  owner: boolean
  personal: boolean
  roleName: string
  permissions: string[]
  configRev: number
  config: Record<string, any>
  staff: RefItem[]
  areaRev: number
  areas: RefItem[]
  addressField: string
  workflow: Row
  demo: boolean
  now: string
}
function empty(): Identity {
  return {
    name: '',
    id: '',
    team: '',
    teamName: '',
    owner: false,
    personal: false,
    roleName: '',
    permissions: [],
    configRev: 0,
    config: { products: [], channels: [], fields: [] },
    staff: [],
    areaRev: 0,
    areas: [],
    addressField: '',
    workflow: {},
    demo: false,
    now: ''
  }
}
const key = 'stockrelay_v1_session'
export const state = reactive({
  me: empty(),
  token: String(uni.getStorageSync(key) || ''),
  boot: true,
  taskLanding: false,
  page: 'members',
  detail: null as Row | null,
  opened: '',
  previous: 'members',
  filter: '',
  addressFilter: '',
  areaFilter: '',
  archive: false,
  listPage: 1,
  refresh: 1,
  section: '',
  error: '',
  saving: false,
  notice: false,
  display: '',
  success: '',
  successId: '',
  desktop: false,
  safeTop: 0,
  navRight: 0,
  session: 0,
  rosterDay: '',
  rosterFilter: '',
  rosterSku: '',
  rosterCat: '',
  rosterPage: 1,
  rosterTab: false,
  reportDay: '',
  entryKind: '',
  taskDay: '',
  taskMode: 'pending',
  taskGroup: '',
  taskUnread: 0,
  taskStamp: '',
  dispatch: { mode: '', id: '', member: '', from: '', settled: false }
})
export const can = (key: string) => state.me.permissions.includes(key)
export const cfg = computed(() => state.me.config)
export const today = () => state.me.now || dateLocal()
export const dateLocal = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10)
export const plus = (str: string, n = 1) =>
  new Date(Date.parse(str) + n * 86400000).toISOString().slice(0, 10)
export const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
export const stamp = (str: string) =>
  str ? new Date(Date.parse(str) + 28800000).toISOString().slice(0, 16).replace('T', ' ') : ''
export const fmtDay = (d: string) =>
  d ? d.slice(0, 4) + ' 年 ' + Number(d.slice(5, 7)) + ' 月 ' + Number(d.slice(-2)) + ' 日' : ''
export const weekday = (d: string) =>
  d ? '周' + '日一二三四五六'[new Date(d + 'T00:00:00Z').getUTCDay()] : ''
export const integer = (v: any, name = '数量', min = 0) => {
  if (!/^\d{1,9}$/.test(String(v)) || Number(v) < min)
    throw Error(name + '请填写大于或等于 ' + min + ' 的整数')
  return Number(v)
}
export const one = (a: Row[] | undefined, id: string) => a?.find((p: Row) => p.id === id)
export const label = (a: Row[] | undefined, id: string) => String(one(a, id)?.name || '未指定')
export const names = (ids: string[]) =>
  ids?.map((v) => one(state.me.staff, v)?.name || '已离岗').join('、') || '待分配'
export const product = (sku: string): Row =>
  one(cfg.value.products, sku) || { id: sku, name: sku, unit: '', pack: 1 }
export function qtyLabel(sku: string, n: number, full = false) {
  const p = product(sku)
  const boxes = p.pack > 1 ? Math.floor(n / p.pack) : 0
  if (boxes > 0)
    return (
      boxes +
      p.packUnit +
      (n % p.pack ? ' ' + (n % p.pack) + p.unit : '') +
      (full ? '（' + n + p.unit + '）' : '')
    )
  return n + p.unit
}
export function uid() {
  return (
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2) +
    '-' +
    Math.random().toString(36).slice(2)
  )
}
export const copy = <T>(item: T): T => JSON.parse(JSON.stringify(item))
export const qs = (obj: Row) =>
  Object.entries(obj)
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
    .join('&')
export function scrollTop() {
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
export const areaName = (id: string) => state.me.areas.find((a) => a.id === id)?.name || ''
export const areaItems = (id?: string, all = false) =>
  state.me.areas
    .filter((a) => a.active || a.id === id || all)
    .map((a) => ({ ...a, name: a.name + (a.active ? '' : '（已停用）') }))
export function showDelivery(mode: string, id = '', member = '') {
  if (!can('delivery.assign') || state.saving) return
  state.dispatch = { mode, id, member, from: state.page, settled: false }
  move('delivery')
}
export function move(p: string) {
  if (p !== 'entry') state.entryKind = ''
  state.page = p
  state.error = ''
  state.section = ''
  uni.hideToast()
  scrollTop()
}
export function nav(p: string) {
  if (state.saving) return
  if (state.page === p && p === 'members') {
    state.addressFilter = ''
    state.areaFilter = ''
    state.filter = ''
    state.listPage = 1
  }
  state.previous = p
  state.detail = null
  state.opened = ''
  state.refresh++
  move(p)
}
export function goBack() {
  if (state.page === 'delivery') {
    state.refresh++
    move(state.dispatch.from || 'tasks')
  } else if (['new', 'view'].includes(state.page)) nav(state.previous || 'members')
  else if (['edit', 'entry', 'done'].includes(state.page)) {
    move(state.desktop && state.previous === 'members' ? 'members' : 'view')
    state.refresh++
  } else nav('members')
}
export function ok(message: string) {
  uni.showToast({ title: message, icon: 'none', duration: 2200 })
}
export function error(e: any) {
  state.error = String(e?.message || e?.errMsg || '请稍后再试')
  ok(state.error)
}
export async function confirm(
  title: string,
  content: string,
  yes = '确认',
  destructive = false
): Promise<boolean> {
  return await new Promise((resolve) =>
    uni.showModal({
      title,
      content,
      confirmColor: destructive ? '#a43f35' : '#176453',
      confirmText: yes,
      cancelText: '取消',
      success: (r) => resolve(r.confirm),
      fail: () => resolve(false)
    })
  )
}
export async function execute(action: () => Promise<void>) {
  if (state.saving) return
  state.error = ''
  state.saving = true
  try {
    await action()
  } catch (e) {
    error(e)
  } finally {
    state.saving = false
  }
}
let base = '/api'
// #ifdef MP-WEIXIN || APP-PLUS
base = String(import.meta.env.VITE_STOCKRELAY_API || '').replace(/\/+$/, '')
if (!/^https:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?\/api$/.test(base)) base = ''
// #endif
function purge() {
  const serial = state.session + 1
  Object.assign(state, {
    me: empty(),
    token: '',
    boot: false,
    page: 'members',
    detail: null,
    opened: '',
    previous: 'members',
    filter: '',
    addressFilter: '',
    areaFilter: '',
    archive: false,
    listPage: 1,
    refresh: state.refresh + 1,
    section: '',
    error: '',
    saving: false,
    notice: false,
    display: '',
    success: '',
    successId: '',
    session: serial,
    rosterDay: '',
    rosterFilter: '',
    rosterSku: '',
    rosterCat: '',
    rosterPage: 1,
    rosterTab: false,
    reportDay: '',
    entryKind: '',
    taskDay: '',
    taskMode: 'pending',
    taskGroup: '',
    taskUnread: 0,
    taskStamp: '',
    dispatch: { mode: '', id: '', member: '', from: '', settled: false }
  })
  uni.removeStorageSync(key)
}
function denied(status: number, body: any, token: string) {
  if ((status === 401 || status === 410) && token && token === state.token) purge()
  return new Error(body?.message || '请求失败（' + status + '）')
}
export function api(path: string, data?: any, raw = false): Promise<any> {
  const token = state.token,
    session = state.session
  return new Promise((resolve, reject) => {
    if (!base) return reject(Error('请先配置 VITE_STOCKRELAY_API 并重新编译'))
    uni.request({
      url: base + path,
      method: data === undefined ? 'GET' : 'POST',
      timeout: 45000,
      data,
      header: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data === undefined
          ? {}
          : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' })
      },
      success: (r) => {
        if (session !== state.session) return reject(Error('账号已更换，请重新打开'))
        if (r.statusCode < 200 || r.statusCode >= 300) return reject(denied(r.statusCode, r.data, token))
        resolve(r.data)
      },
      fail: () => reject(Error('未连接到工作台，请检查网络和服务是否可用'))
    })
  })
}
export async function refreshUser(token?: string) {
  if (token) {
    purge()
    state.token = token
  }
  try {
    const m = await api('/me')
    state.me = m
    state.taskUnread = m.taskUnread || 0
    state.taskStamp = m.taskStamp || ''
    if (token) uni.setStorageSync(key, token)
    if (!m.areas?.some((a: RefItem) => a.id === state.areaFilter)) state.areaFilter = ''
    if (state.taskLanding && can('task.read')) {
      state.taskLanding = false
      state.page = 'tasks'
      state.previous = 'tasks'
      state.taskMode = 'notices'
    }
    state.rosterDay ||= plus(m.now)
    state.reportDay ||= m.now
    state.error = ''
  } catch (e) {
    if (token) purge()
    throw e
  }
}
export async function checkInbox() {
  if (!state.me.owner || !can('roster.read')) return
  const r = await api('/inbox')
  state.notice = !!r.notice && !r.notice.seen
  if (r.now !== state.me.now) {
    state.me.now = r.now
    state.refresh++
  }
}
export async function logout() {
  try {
    if (state.token) await api('/auth/logout', {})
  } finally {
    purge()
  }
}
let selected = 0
export async function openMember(id: string, from = state.page, preserve = false) {
  const pending = ++selected
  state.error = ''
  if (from === 'members' && state.desktop && state.opened !== id) state.detail = null
  state.opened = id
  try {
    const r = await api('/members/' + encodeURIComponent(id))
    if (pending !== selected || state.opened !== id) return
    state.detail = r
    if (!preserve) {
      state.previous = from
      if (from !== 'members' || !state.desktop) move('view')
    }
  } catch (e) {
    if (pending === selected) {
      state.detail = null
      state.opened = ''
      error(e)
    }
  }
}
export async function copyText(s: string) {
  return await new Promise<void>((resolve, reject) =>
    uni.setClipboardData({
      data: s,
      success: () => {
        ok('已复制，请核对后使用')
        resolve()
      },
      fail: () => reject(Error('复制失败，请手动选择文字'))
    })
  )
}
export async function download(path: string, filename: string) {
  const token = state.token
  // #ifdef H5
  const res = await fetch(base + path, { headers: { Authorization: 'Bearer ' + token } })
  if (!res.ok) throw denied(res.status, await res.json(), token)
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = filename + '.xlsx'
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
  ok('已生成 Excel')
  // #endif
  // #ifdef MP-WEIXIN || APP-PLUS
  await new Promise<void>((resolve, reject) =>
    uni.downloadFile({
      url: base + path,
      header: { Authorization: 'Bearer ' + token },
      success: (r) => {
        if (r.statusCode !== 200) return reject(Error('未能导出，请核对数据与权限'))
        uni.openDocument({
          filePath: r.tempFilePath,
          fileType: 'xlsx',
          showMenu: true,
          success: () => resolve(),
          fail: () => reject(Error('请使用电脑工作台下载'))
        })
      },
      fail: () => reject(Error('暂时无法下载'))
    })
  )
  // #endif
}
export function chooseBook(): Promise<{ name: string; bytes: ArrayBuffer }> {
  return new Promise((resolve, reject) => {
    // #ifdef H5
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = '.xlsx'
    picker.oncancel = () => reject(Error('已取消选择'))
    picker.onchange = async () => {
      const file = picker.files?.[0]
      if (!file || file.size > 6 * 1024 * 1024) return reject(Error('请选择 6 MB 以内的 xlsx 文件'))
      try {
        resolve({ name: file.name, bytes: await file.arrayBuffer() })
      } catch (e) {
        reject(e)
      }
    }
    picker.click()
    // #endif
    // #ifdef APP-PLUS
    reject(Error("请在网页工作台或微信小程序选择导入文件"))
    // #endif
    // #ifdef MP-WEIXIN
    uni.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['xlsx'],
      success: (r) => {
        const f = r.tempFiles[0]
        if (f.size > 6 * 1024 * 1024) return reject(Error('请分批导入'))
        uni.getFileSystemManager().readFile({
          filePath: f.path,
          success: (v) => resolve({ name: f.name, bytes: v.data as ArrayBuffer }),
          fail: reject
        })
      },
      fail: () => reject(Error('未选择交接模板'))
    })
    // #endif
  })
}
