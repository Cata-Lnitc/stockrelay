<script setup lang="ts">
import { computed, ref, reactive, watch, onMounted, onUnmounted } from 'vue'
import {
  state as s,
  api,
  areaItems,
  areaName,
  cfg,
  confirm,
  error,
  execute,
  goBack,
  integer,
  label,
  move,
  ok,
  plus,
  product,
  qs,
  refreshUser,
  scrollTop,
  today,
  uid
} from '../work'
import type { Row } from '../work'
import UiIcon from './Icon.vue'
import Choice from './Choice.vue'
import Day from './Day.vue'
import Mark from './Mark.vue'
import Pager from './Pager.vue'
import Empty from './Empty.vue'
import { goodsCount, itemKey, parseGoods } from '../otherGoods'
import type { QuickGood } from '../otherGoods'
const route = { ...s.dispatch }
const receiving = route.mode === 'receive'
const creating = route.mode === 'new'
const task = ref<Row | null>(null),
  client = ref<Row | null>(null),
  result = ref<Row | null>(null)
const loading = ref(true),
  showCancel = ref(false),
  retry = ref(false),
  configRev = ref(0)
const draft = reactive({
  owner: '',
  day: today(),
  slot: '',
  instructions: '',
  outcome: '',
  later: true,
  remainingDay: plus(today())
})
const position = ref<Record<string, number>>({})
const items = ref<Row[]>([])
const extras = ref<Row[]>([])
const limits = computed(() => s.me.workflow.otherGoods)
const readyStock = computed(() => items.value.filter((l) => !!l.sku))
const count = computed(() => readyStock.value.length + extras.value.length)
const editingExtras = computed(() => extras.value.some((l) => l.editing))
const full = computed(() => items.value.length + extras.value.length >= s.me.workflow.maxProducts)
const preview = computed(() => (receiving ? [] : parseGoods(draft.instructions, limits.value)))
const presetItems = computed(() =>
  (limits.value?.presets || []).filter((p: Row) => !cfg.value.products.some((r: Row) => r.name === p.name))
)
const unitsHint = computed(() => limits.value.units.slice(0, 3).join('、'))
function addExtra(line?: Row) {
  if (
    items.value.length === 1 &&
    items.value[0].placeholder &&
    !items.value[0].sku &&
    items.value[0].value === '1'
  )
    items.value = []
  extras.value.push({
    editing: !line,
    id: line?.id || uid(),
    name: line?.name || '',
    spec: line?.spec || '',
    unit: line?.unit || '',
    plan: line?.qty ?? 0,
    value: receiving ? '' : String(line?.qty ?? 1)
  })
  s.error = ''
}
function fold(l: Row) {
  if (!l.name.trim() || !l.unit.trim() || !goodsCount(l.value, limits.value))
    return error(Error('请填好货名、数量和单位'))
  l.editing = false
  s.error = ''
}
function stepStock(l: Row, delta: number) {
  const n = Number(l.value || 0) + delta
  if (!Number.isInteger(n) || n < (receiving ? 0 : 1) || n > 1000000)
    return error(Error('请核对' + (receiving ? '实送' : '计划') + '数量'))
  l.value = String(n)
  s.error = ''
}
function quantity(l: Row, n: number) {
  const previous = goodsCount(l.value, limits.value)
  if (!Number.isFinite(previous)) return error(Error('请先填写有效数量'))
  const value = Number((previous + n).toFixed(limits.value.decimalPlaces))
  if (value <= 0 || value > limits.value.maxQuantity) return error(Error('请核对其他货物数量'))
  l.value = String(value)
}
function quick(g: Row) {
  const existing = extras.value.find(
    (l) => l.name.trim() === g.name && !l.spec.trim() && l.unit.trim() === g.unit
  )
  if (existing) return quantity(existing, 1)
  const emptyRow = extras.value.find(
    (l) => !l.name.trim() && !l.spec.trim() && !l.unit.trim() && l.value === '1'
  )
  if (emptyRow) Object.assign(emptyRow, g)
  else if (!full.value) addExtra(g)
}
function extraText(p: Row, n: number) {
  return [p.name, p.spec, n + p.unit].filter(Boolean).join(' ')
}
function useNote() {
  const found = preview.value
  if (!found.length) return
  if (readyStock.value.length + extras.value.length + found.length > s.me.workflow.maxProducts)
    return error(Error('明细太多，请拆单安排'))
  if (found.some((g) => cfg.value.products.some((p: Row) => p.name === g.name)))
    return error(Error('清单中有已建档产品，请从库存产品中选择'))
  if (
    found.some((g) =>
      extras.value.some((l) => itemKey({ name: l.name, spec: l.spec, unit: l.unit }) === itemKey(g))
    )
  )
    return error(Error('清单中有已添加的货物，请检查后合并数量'))
  found.forEach((g) => addExtra(g))
  draft.instructions = ''
  ok('已加入明细，请核对后派单')
}
function readExtras(): QuickGood[] {
  const goods = extras.value.map((l, i) => {
    const name = l.name.trim(),
      unit = l.unit.trim(),
      spec = l.spec.trim()
    const n = goodsCount(l.value, limits.value)
    if (!name || !unit) throw Error('其他货物第 ' + (i + 1) + ' 行请填写货名和单位')
    if (cfg.value.products.some((p: Row) => p.name === name))
      throw Error(name + ' 已建档，请从库存产品中选择')
    if (!n)
      throw Error('请核对 ' + name + ' 数量，必须大于 0，最多 ' + limits.value.decimalPlaces + ' 位小数')
    return { name, unit, spec, qty: n }
  })
  if (new Set(goods.map(itemKey)).size !== goods.length) throw Error('相同货物、规格与单位请合并为一行')
  return goods
}
function brief(list: string[]) {
  const visible: string[] = []
  for (const v of list) {
    if (visible.length >= 5 || (visible.length && visible.join('、').length + v.length > 120)) break
    visible.push(v)
  }
  return visible.join('、') + (visible.length < list.length ? ' 等 ' + list.length + ' 项' : '')
}
const people = computed(() =>
  s.me.staff
    .filter((p) => p.canDeliver)
    .map((p) => ({ ...p, name: p.name + (p.id === s.me.id ? '（我）' : '') }))
)
const products = computed(() =>
  cfg.value.products
    .filter((p: Row) => p.active)
    .map((p: Row) => {
      const n = position.value[p.id]
      return { id: p.id, name: p.name + ' · ' + (n == null ? '未核' : '可提 ' + n + p.unit) }
    })
    .sort((a: Row, b: Row) => Number(!!position.value[b.id]) - Number(!!position.value[a.id]))
)
const bodyKey = uid()
function add(sku = '', amount?: number, placeholder = false) {
  items.value.push({
    id: uid(),
    placeholder,
    sku,
    plan: amount ?? 0,
    value: receiving ? '' : amount == null ? '1' : String(amount)
  })
}
function ready(positions: Row[]) {
  position.value = Object.fromEntries(positions.map((p) => [p.sku, p.qty]))
}
const search = ref(''),
  area = ref(''),
  page = ref(1)
const matches = ref<Row>({ rows: [], total: 0, size: 20 })
let timer: ReturnType<typeof setTimeout>,
  sequence = 0
async function find() {
  const seq = ++sequence
  try {
    const data = await api('/members?' + qs({ q: search.value.trim(), area: area.value, page: page.value }))
    if (seq === sequence) matches.value = data
  } catch (e) {
    if (seq === sequence) error(e)
  }
}
watch([search, area], () => {
  sequence++
  clearTimeout(timer)
  matches.value = { rows: [], total: 0, size: 20 }
  page.value = 1
  timer = setTimeout(find, 230)
})
onUnmounted(() => {
  clearTimeout(timer)
  sequence++
})
function changePage(n: number) {
  page.value = n
  find()
  scrollTop()
}
async function pick(id: string) {
  const seq = ++sequence
  clearTimeout(timer)
  try {
    loading.value = true
    const { member, positions } = await api('/members/' + encodeURIComponent(id))
    if (seq !== sequence) return
    if (member.archived) throw Error('会员已归档')
    client.value = { ...member, address: member.profile[s.me.addressField] || '' }
    ready(positions)
    items.value = []
    extras.value = []
    add('', undefined, true)
    scrollTop()
  } catch (e) {
    error(e)
  } finally {
    loading.value = false
  }
}
async function load() {
  loading.value = true
  retry.value = false
  s.error = ''
  try {
    await refreshUser()
    configRev.value = s.me.configRev
    if (creating) {
      if (route.member) await pick(route.member)
      if (!client.value) await find()
      return
    }
    const d = await api('/deliveries/' + route.id)
    const t = d.task
    if (!t.pending || (receiving && !t.canComplete)) throw Error('此任务已处理或已转派，请返回刷新')
    task.value = t
    configRev.value = d.configRev
    client.value = {
      id: t.member,
      rev: t.member_rev,
      name: t.name,
      code: t.code,
      phone: t.phone,
      areaId: t.area_id,
      address: t.address
    }
    draft.owner = t.owner
    draft.day = t.day < today() ? today() : t.day
    draft.slot = t.slot
    draft.instructions = t.instructions
    ready(d.positions)
    items.value = []
    for (const line of t.lines) add(line.sku, line.qty)
    extras.value = []
    for (const line of t.extras || []) addExtra(line)
  } catch (e) {
    retry.value = true
    error(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
function chooseAnother() {
  client.value = null
  items.value = []
  extras.value = []
  draft.instructions = ''
  find()
}
function fill() {
  for (const l of [...items.value, ...extras.value]) l.value = String(l.plan)
  s.error = ''
}
const checks = computed(() =>
  items.value.map((l) => {
    const v = String(l.value).trim(),
      known = position.value[l.sku],
      actual = /^\d{1,7}$/.test(v) ? Number(v) : NaN
    const p = product(l.sku)
    const invalid =
      receiving &&
      v &&
      (!Number.isInteger(actual) || actual > l.plan || actual > (known ?? 0) || (actual > 0 && !p.active))
    const after = known != null && Number.isInteger(actual) ? known - actual : null
    return { p, known, actual, after, invalid, short: Number.isInteger(actual) && actual < l.plan }
  })
)
const extraChecks = computed(() =>
  extras.value.map((l) => {
    const actual = goodsCount(l.value, limits.value)
    return {
      actual,
      invalid: receiving && String(l.value).trim() && (!Number.isFinite(actual) || actual > l.plan),
      short: Number.isFinite(actual) && actual < l.plan
    }
  })
)
const allChecks = computed(() => [...checks.value, ...extraChecks.value])
const partial = computed(() => receiving && allChecks.value.some((l) => l.short))
const complete = computed(
  () =>
    allChecks.value.every((l) => !l.invalid && Number.isFinite(l.actual)) &&
    allChecks.value.some((l) => l.actual > 0)
)
const mismatch = computed(() => allChecks.value.some((l) => l.invalid))
const stockReceived = computed(() => checks.value.some((l) => l.actual > 0))
const filled = computed(() => allChecks.value.filter((l) => Number.isFinite(l.actual) && !l.invalid).length)
function tasks(mode: string) {
  s.taskMode = mode
  s.taskGroup = s.me.workflow.channels.delivery.id
  s.taskDay = ''
  s.previous = 'tasks'
  s.opened = ''
  s.detail = null
  s.refresh++
  move('tasks')
}
function save() {
  execute(async () => {
    if (!client.value || !draft.owner || !people.value.some((p) => p.id === draft.owner))
      throw Error('请选择会员和接单人')
    if (draft.day < today()) throw Error('请选择今天或以后的配送日期')
    const goods = readExtras()
    const lines = items.value
      .filter((l) => !(l.placeholder && !l.sku && l.value === '1'))
      .map((l) => ({
        sku: l.sku,
        qty: integer(l.value, '计划数量', 1)
      }))
    if (!lines.length && !goods.length)
      throw Error(preview.value.length ? '请先将备注中的货物加入明细' : '请添加库存产品或其他货物')
    if (lines.some((l) => !l.sku)) throw Error('请选择库存产品或移除空行')
    if (lines.some((l) => l.qty > 1000000)) throw Error('计划数量超过单项上限，请核对')
    if (new Set(lines.map((l) => l.sku)).size !== lines.length) throw Error('同一产品请合并为一行')
    const productsText = [
      lines.length
        ? '库存产品 · ' + brief(lines.map((l) => product(l.sku).name + ' ' + l.qty + product(l.sku).unit))
        : '',
      goods.length ? '其他货物 · ' + brief(goods.map((p) => extraText(p, p.qty))) : ''
    ]
      .filter(Boolean)
      .join('\n')
    if (
      !(await confirm(
        creating ? '确认安排配送？' : '确认修改配送？',
        client.value.name +
          ' · ' +
          draft.day +
          ' ' +
          draft.slot +
          '\n接单人 ' +
          label(people.value, draft.owner) +
          '\n' +
          productsText +
          (lines.length ? '\n库存产品送达时按实送扣减。' : '') +
          (goods.length ? '\n其他货物只记录实送。' : '') +
          (preview.value.length ? '\n注意：备注中的货物尚未加入明细。' : ''),
        creating ? '派单' : '保存'
      ))
    )
      return
    await api('/deliveries' + (route.id ? '/' + route.id : ''), {
      requestId: bodyKey,
      member: client.value.id,
      rev: task.value?.rev,
      owner: draft.owner,
      day: draft.day,
      slot: draft.slot,
      lines,
      extras: goods,
      instructions: draft.instructions
    })
    tasks(draft.owner === s.me.id ? 'pending' : 'issued')
    ok(creating ? '已安排配送' : '配送任务已更新')
  })
}
function done() {
  execute(async () => {
    const t = task.value
    if (!t || !complete.value || mismatch.value) throw Error('请逐项核对实送数量与可提数量')
    if (partial.value && !draft.outcome.trim()) throw Error('请填写差异说明')
    if (partial.value && draft.later && draft.remainingDay < today()) throw Error('请选择续送日期')
    const lines = items.value.map((l) => ({ sku: l.sku, qty: integer(l.value) }))
    const received = extras.value.map((l, i) => ({ id: l.id, qty: extraChecks.value[i].actual }))
    const mainSummary = checks.value.map(
      (l) =>
        l.p.name + ' 送 ' + l.actual + l.p.unit + '，余 ' + (l.after == null ? '未核' : l.after + l.p.unit)
    )
    const otherSummary = extras.value.map((l, i) => extraText(l, received[i].qty))
    const summary = [brief(mainSummary), otherSummary.length ? '其他货物 · ' + brief(otherSummary) : '']
      .filter(Boolean)
      .join('\n')
    if (
      !(await confirm(
        '已送到 ' + t.name + ' 处？',
        summary +
          (partial.value
            ? draft.later
              ? '\n剩余另建 ' + draft.remainingDay + ' 的待派送任务'
              : '\n未送部分不再派单'
            : '') +
          (stockReceived.value
            ? '\n仅扣减实送的库存产品，确认后结单。'
            : '\n本次只记录实送，不扣会员库存。'),
        '确认送达'
      ))
    )
      return
    result.value = await api('/deliveries/' + t.id + '/complete', {
      requestId: bodyKey,
      rev: t.rev,
      memberRev: t.member_rev,
      configRev: configRev.value,
      lines,
      extras: received,
      outcome: draft.outcome,
      ...(partial.value && draft.later ? { remainingDay: draft.remainingDay } : {})
    })
    s.dispatch.from = 'tasks'
    s.dispatch.settled = true
    s.taskMode = 'pending'
    s.taskGroup = s.me.workflow.channels.delivery.id
    s.taskDay = ''
    s.refresh++
    scrollTop()
  })
}
function cancel() {
  execute(async () => {
    if (!draft.outcome.trim()) throw Error('请填写取消原因')
    if (!(await confirm('取消该配送？', '从接单人待办中移除，不扣减任何库存。', '取消配送', true))) return
    await api('/deliveries/' + route.id + '/cancel', {
      requestId: bodyKey,
      rev: task.value!.rev,
      reason: draft.outcome
    })
    tasks('issued')
    ok('已取消配送')
  })
}
</script>
<template>
  <view class="sheet stack gap-16 delivery-page">
    <view v-if="loading" class="panel pad meta">正在核对会员与库存…</view>
    <view v-else-if="retry" class="panel pad row between">
      <button class="btn" @click="goBack">返回</button>
      <button class="btn primary" @click="load">重新加载</button>
    </view>
    <view v-else-if="result" class="panel pad stack gap-16">
      <view class="receipt-focus">
        <view class="receipt-check"><UiIcon name="check" tone="w" :size="26" /></view>
        <view class="big">已配送完成</view>
        <view class="sub mt-6 lines">
          {{ client?.name }} · {{ result.number ? '提取记录 ' + result.number : '只记实送，会员库存未变' }}
        </view>
      </view>
      <view v-for="p in result.changes" :key="p.sku" class="light">
        <view class="row between gap-8">
          <text class="bold lines">{{ p.name }}</text>
          <text class="pill">实送 {{ p.delivered }}{{ p.unit }}</text>
        </view>
        <view v-if="p.remaining" class="mini mt-6">
          计划 {{ p.planned }}{{ p.unit }} · 未送 {{ p.remaining }}{{ p.unit }}
        </view>
        <view v-if="p.after == null" class="mt-10 sub">库存未核实，本项未扣减</view>
        <view v-else class="mt-10 sub">
          原存 {{ p.before }}{{ p.unit }}　送后余 {{ p.after }}{{ p.unit }}
        </view>
      </view>
      <view v-if="result.extras?.length" class="dispatch-item other-item stack gap-10">
        <view class="row between gap-6 wrap">
          <text class="bold">其他货物</text>
          <text class="mini">不扣会员库存</text>
        </view>
        <view v-for="p in result.extras" :key="p.id" class="row gap-8 between wrap">
          <view class="lines">
            <text class="bold">{{ p.name }}</text>
            <text v-if="p.spec" class="mini">　{{ p.spec }}</text>
          </view>
          <text class="pill gold">
            实送 {{ p.delivered }}{{ p.unit }}{{ p.remaining ? ' · 未送 ' + p.remaining + p.unit : '' }}
          </text>
        </view>
      </view>
      <view class="hint">
        {{ result.number ? '库存已按实送更新，无需重复登记提取。' : '已保存实送数量，会员库存不变。' }}
        <view v-if="result.remainder" class="mt-6">未送部分已生成续送任务 · {{ result.remainingDay }}</view>
        <view v-else-if="partial" class="mt-6">未送部分未扣库存，本次未安排续送。</view>
      </view>
      <view class="row gap-8">
        <button class="btn grow" @click="tasks('done')">查看已处理</button>
        <button class="btn primary grow" @click="tasks('pending')">返回待办</button>
      </view>
    </view>
    <view v-else-if="!client" class="panel pad stack gap-12">
      <view class="section-heading">
        <UiIcon name="address-book" />
        选择配送会员
      </view>
      <view class="search">
        <UiIcon name="magnifying-glass" tone="m" />
        <input
          v-model="search"
          placeholder="姓名、电话、编号或地址"
          :maxlength="80"
          confirm-type="search"
          @confirm="find"
        />
      </view>
      <Choice
        v-if="s.me.addressField"
        v-model="area"
        :items="areaItems('', true)"
        label="派送片区筛选"
        empty="全部片区"
      />
      <view class="meta">找到 {{ matches.total }} 位会员</view>
      <button v-for="m in matches.rows" :key="m.id" class="dispatch-choice" @click="pick(m.id)">
        <view class="grow">
          <view class="row gap-8 wrap">
            <text class="strong">{{ m.name }}</text>
            <text class="mini">{{ m.code }} · {{ m.phone }}</text>
          </view>
          <view v-if="m.areaName || m.address" class="meta mt-6 lines">
            {{ m.areaName }} {{ m.address }}
          </view>
        </view>
        <UiIcon name="caret-right" tone="m" :size="16" />
      </button>
      <Empty
        v-if="!matches.total"
        title="未找到配送会员"
        desc="换一个姓名、地址或片区再试"
        icon="magnifying-glass"
      />
      <Pager :page="page" :total="matches.total" :size="matches.size" @go="changePage" />
    </view>
    <template v-else>
      <view class="panel pad stack gap-12 dispatch-head">
        <view class="row between gap-8 wrap">
          <view class="row wrap gap-8">
            <text class="big lines">{{ client.name }}</text>
            <text class="pill gray">{{ client.code }}</text>
          </view>
          <button v-if="creating" class="link" @click="chooseAnother">更换会员</button>
        </view>
        <text v-if="client.phone" class="bold numeric" user-select>{{ client.phone }}</text>
        <view v-if="s.me.addressField" class="row gap-8">
          <UiIcon name="map-pin" :size="19" />
          <text class="meta lines grow">
            {{ areaName(client.areaId) }} {{ client.address || '未填详细地址' }}
          </text>
        </view>
        <template v-if="receiving">
          <view class="hint">
            {{ task?.issued }} 派给我 · {{ task?.day }} {{ task?.slot }}
            <view v-if="draft.instructions" class="lines mt-6">{{ draft.instructions }}</view>
          </view>
        </template>
        <template v-else>
          <view class="field">
            <text>接单人 *</text>
            <Choice v-model="draft.owner" :items="people" label="配送接单人" empty="选择同组人员或自己" />
          </view>
          <view class="form-grid narrow">
            <view class="field">
              <text>配送日期 *</text>
              <Day v-model="draft.day" label="配送日期" />
            </view>
            <view class="field">
              <text>时间段</text>
              <input v-model="draft.slot" class="input" :maxlength="50" placeholder="送达时间段" />
            </view>
          </view>
        </template>
      </view>
      <view class="panel pad stack gap-16">
        <view class="row gap-8 between wrap">
          <view class="section-heading">
            <UiIcon name="package" />
            {{ receiving ? '实送明细' : '库存产品' }}
          </view>
          <button v-if="receiving" class="btn small tint" @click="fill">按计划填入</button>
          <button v-else class="btn small tint" :disabled="full" @click="add()">
            <UiIcon name="plus" :size="16" />
            添加产品
          </button>
        </view>
        <view class="mini">
          {{
            receiving
              ? '按实送填写，未送填 0。只有库存产品会扣减可提数量。'
              : '派单时不扣库存。只送其他货物可跳过这里。'
          }}
        </view>
        <view v-for="(l, i) in items" :key="l.id" class="dispatch-item stack gap-12">
          <view v-if="receiving" class="row between gap-8 wrap">
            <text class="strong lines">{{ checks[i].p.name }}</text>
            <text class="meta">计划 {{ l.plan }}{{ checks[i].p.unit }}</text>
          </view>
          <view v-else class="row between gap-8">
            <view class="grow">
              <Choice v-model="l.sku" :items="products" :label="'配送产品 ' + (i + 1)" empty="选择产品" />
            </view>
            <button class="round-btn" aria-label="移除产品" @click="items.splice(i, 1)">
              <UiIcon name="trash" tone="r" :size="18" />
            </button>
          </view>
          <view class="row between wrap gap-8">
            <view class="row gap-8">
              <text class="sub bold">{{ receiving ? '实送' : '计划' }}</text>
              <view class="qty-box stock-steps">
                <button
                  :aria-label="'减少产品数量 ' + (i + 1)"
                  :disabled="!l.value || l.value <= (receiving ? 0 : 1)"
                  @click="stepStock(l, -1)"
                >
                  <UiIcon name="minus" :size="15" />
                </button>
                <input
                  v-model="l.value"
                  class="delivery-count"
                  :maxlength="7"
                  type="number"
                  :aria-label="(receiving ? '实送数量 ' : '计划数量 ') + (i + 1)"
                  :placeholder="receiving ? '实送数量' : '数量'"
                />
                <button
                  :aria-label="'增加产品数量 ' + (i + 1)"
                  :disabled="receiving && l.value >= l.plan"
                  @click="stepStock(l, 1)"
                >
                  <UiIcon name="plus" :size="15" />
                </button>
              </view>
              <text class="sub">{{ checks[i].p.unit }}</text>
            </view>
            <view v-if="l.sku" class="sub">
              <text class="meta">
                可提 {{ checks[i].known == null ? '未核' : checks[i].known + checks[i].p.unit }}
              </text>
              <text
                v-if="checks[i].after != null && checks[i].after >= 0 && !checks[i].invalid"
                class="bold"
              >
                → {{ receiving ? '余' : '预计余' }} {{ checks[i].after }}{{ checks[i].p.unit }}
              </text>
            </view>
          </view>
          <view v-if="checks[i].invalid" class="alert bad">
            请核对整数、计划数量及当前可提库存。需要更换产品时先修改派单。
          </view>
          <view v-else-if="!receiving && l.sku && (checks[i].known ?? 0) < checks[i].actual" class="mini">
            当前可提不足，送达前须由组长核实。
          </view>
        </view>
        <view v-if="!receiving || extras.length" class="extra-zone stack gap-12">
          <view class="row gap-8 between wrap">
            <view class="section-heading">
              <UiIcon name="folders" :size="19" />
              其他货物
            </view>
            <button v-if="!receiving" class="btn small other-add" :disabled="full" @click="addExtra()">
              <UiIcon name="plus" :size="16" />
              添加其他货物
            </button>
            <text v-else class="pill gold">不扣库存</text>
          </view>
          <text class="sub muted">
            {{
              receiving ? '只记录实送数量，不改变会员库存。' : '可单独派送或与库存产品一起送，只记实送。'
            }}
          </text>
          <view v-if="!receiving && presetItems.length" class="row gap-8 wrap">
            <button
              v-for="g in presetItems"
              :key="g.name"
              class="quick-extra"
              :disabled="full"
              @click="quick(g)"
            >
              <UiIcon name="plus" :size="15" />
              {{ g.name }} 1{{ g.unit }}
            </button>
          </view>
          <view
            v-for="(l, i) in extras"
            :key="l.id"
            class="dispatch-item other-item stack gap-10"
            :class="{ compactOther: !receiving && !l.editing }"
          >
            <template v-if="receiving">
              <view class="row between wrap gap-8">
                <text class="strong lines">{{ l.name }}</text>
                <text class="meta lines">计划 {{ l.plan }}{{ l.unit }}</text>
              </view>
              <view v-if="l.spec" class="sub lines">{{ l.spec }}</view>
              <view class="row gap-8 wrap">
                <text class="sub bold">实送</text>
                <input
                  v-model="l.value"
                  class="input delivery-count extra-count"
                  type="digit"
                  :maxlength="12"
                  placeholder="实送数量"
                  :aria-label="l.name + '实送数量'"
                />
                <text class="sub lines">{{ l.unit }}</text>
              </view>
              <view v-if="extraChecks[i].invalid" class="alert bad">
                实送不能超过计划，最多 {{ limits.decimalPlaces }} 位小数。
              </view>
            </template>
            <template v-else-if="!l.editing">
              <view class="row gap-10 between">
                <view class="grow">
                  <text class="bold lines">{{ l.name }}</text>
                  <view v-if="l.spec" class="mini mt-6 lines">{{ l.spec }}</view>
                </view>
                <text class="strong lines">{{ l.value }}{{ l.unit }}</text>
                <button class="round-btn edit-good" :aria-label="'编辑' + l.name" @click="l.editing = true">
                  <UiIcon name="pencil-simple" :size="18" />
                </button>
                <button
                  class="round-btn remove-good"
                  :aria-label="'移除其他货物 ' + (i + 1)"
                  @click="extras.splice(i, 1)"
                >
                  <UiIcon name="trash" tone="r" :size="17" />
                </button>
              </view>
            </template>
            <template v-else>
              <view class="row between gap-8">
                <text class="sub bold">货物 {{ i + 1 }}</text>
                <view class="grow" />
                <button class="link" @click="fold(l)">收起</button>
                <button
                  class="round-btn"
                  :aria-label="'移除其他货物 ' + (i + 1)"
                  @click="extras.splice(i, 1)"
                >
                  <UiIcon name="trash" tone="r" :size="18" />
                </button>
              </view>
              <input
                v-model="l.name"
                class="input"
                :maxlength="60"
                placeholder="货物名称，如香米"
                :aria-label="'其他货物名称 ' + (i + 1)"
              />
              <view class="extra-fields">
                <view class="field">
                  <text>数量</text>
                  <view class="qty-box">
                    <button
                      :aria-label="'减少数量 ' + (i + 1)"
                      @click="quantity(l, -1)"
                      :disabled="l.value <= 1"
                    >
                      <UiIcon name="minus" :size="15" />
                    </button>
                    <input
                      v-model="l.value"
                      class="extra-count"
                      type="digit"
                      :maxlength="12"
                      placeholder="数量"
                      :aria-label="'其他货物数量 ' + (i + 1)"
                    />
                    <button :aria-label="'增加数量 ' + (i + 1)" @click="quantity(l, 1)">
                      <UiIcon name="plus" :size="15" />
                    </button>
                  </view>
                </view>
                <view class="field">
                  <text>单位</text>
                  <input
                    v-model="l.unit"
                    class="input"
                    :maxlength="limits.maxUnit"
                    :placeholder="unitsHint"
                    :aria-label="'其他货物单位 ' + (i + 1)"
                  />
                </view>
              </view>
              <input
                v-model="l.spec"
                class="input"
                :maxlength="limits.maxSpec"
                placeholder="规格或说明（选填）"
                :aria-label="'其他货物规格 ' + (i + 1)"
              />
            </template>
          </view>
          <button
            v-if="!receiving && editingExtras"
            class="btn full other-add"
            :disabled="full"
            @click="addExtra()"
          >
            <UiIcon name="plus" :size="16" />
            再添一种货物
          </button>
        </view>
      </view>
      <view class="panel pad stack gap-12">
        <view class="field">
          <text>{{ receiving ? (partial ? '差异及剩余安排 *' : '送达说明') : '配送备注' }}</text>
          <textarea
            v-if="receiving"
            v-model="draft.outcome"
            :maxlength="300"
            placeholder="填写实际送达情况"
          />
          <textarea
            v-else
            v-model="draft.instructions"
            :maxlength="300"
            placeholder="选填送达要求"
          />
        </view>
        <view v-if="preview.length" class="hint stack gap-8">
          <view class="bold">备注中识别到 {{ preview.length }} 项货物</view>
          <view v-for="(p, i) in preview" :key="i" class="sub lines">
            {{ p.name }} · {{ p.qty }}{{ p.unit }}
          </view>
          <button class="btn full" @click="useNote">移入其他货物明细</button>
        </view>
        <view v-else-if="!receiving && presetItems.length" class="mini">
          按货物名称、数量、单位粘贴清单，核对后再转成明细。
        </view>
        <view v-if="partial" class="light stack gap-10">
          <Mark v-model="draft.later" label="将未送部分另建续送任务" />
          <Day v-if="draft.later" v-model="draft.remainingDay" label="续送日期" />
          <text class="mini">
            {{
              draft.later
                ? '由本人继续配送，可在新单中改期或转派。'
                : '未送部分不扣库存，不再创建派送任务。'
            }}
          </text>
        </view>
        <view v-if="receiving" class="row between gap-8 wrap">
          <text class="mini">如库存有变动，请重新核对。</text>
          <button class="link" @click="load">刷新并重填</button>
        </view>
      </view>
      <view v-if="task?.canCancel && !receiving" class="panel pad stack gap-12">
        <button v-if="!showCancel" class="link" @click="showCancel = true">取消这张配送单</button>
        <template v-else>
          <input v-model="draft.outcome" class="input" :maxlength="300" placeholder="填写取消原因" />
          <button class="btn risk" :disabled="s.saving" @click="cancel">确认取消派单</button>
        </template>
      </view>
      <view v-if="s.error" class="alert bad">{{ s.error }}</view>
      <view v-if="receiving && !complete && filled === count" class="alert">
        未送达任何货物，请返回待办调整配送日期。
      </view>
      <view class="bar-actions">
        <text class="mini grow delivery-progress" :class="{ green: complete }">
          {{ receiving ? '已填 ' + filled + '/' + count + ' 项' : '共 ' + count + ' 项' }}
        </text>
        <button class="btn" :disabled="s.saving" @click="goBack">返回</button>
        <button v-if="receiving" class="btn primary grow" :disabled="s.saving || !complete" @click="done">
          {{ s.saving ? '正在提交…' : '已配送完成' }}
        </button>
        <button v-else class="btn primary grow" :disabled="s.saving" @click="save">
          {{ s.saving ? '正在提交…' : creating ? '确认派单' : '保存配送调整' }}
        </button>
      </view>
    </template>
  </view>
</template>
<style>
.delivery-page {
  width: 100%;
  max-width: 720px;
}
.dispatch-choice {
  padding: 12px 0;
  display: flex;
  align-items: center;
  text-align: left;
  gap: 10px;
  border-top: 1px solid #ebefec;
}
.dispatch-item {
  border: 1px solid #e0e9e3;
  padding: 15px;
  border-radius: 13px;
  background: #f7faf7;
}
.delivery-count.input {
  width: 100px;
  text-align: center;
  font-size: 16px;
  font-weight: 650;
  background: #fff;
}
.delivery-page .bar-actions {
  position: sticky;
  bottom: 0;
  bottom: env(safe-area-inset-bottom);
  box-shadow: 0 -5px 20px rgba(22, 64, 51, 0.055);
  z-index: 5;
  align-items: center;
  background: #fff;
}
.delivery-page textarea {
  min-height: 74px;
  height: 82px;
}
.dispatch-head {
  background: linear-gradient(150deg, #eff9f4 0%, #fff 65%);
}
.dispatch-head .numeric {
  color: #105745;
  font-size: 17px;
}
.extra-zone {
  padding-top: 16px;
  border-top: 1px solid #dce6df;
}
.extra-zone .other-add {
  color: #145b4a;
  background: #fff;
  border: 1px solid #a9cbbd;
}
.quick-extra {
  background: #f3f7f4;
  border: 1px solid #deebe4;
  color: #154f40;
  padding: 0 12px;
  min-height: 40px;
  border-radius: 11px;
  font-size: 14px;
  font-weight: 550;
  display: flex;
  align-items: center;
  gap: 5px;
}
.dispatch-item.other-item {
  background: #fdf9f1;
  border-color: #ede1c8;
}
.other-item .input {
  background: white;
}
.extra-fields {
  display: grid;
  grid-template-columns: minmax(128px, 1.2fr) minmax(0, 1fr);
  gap: 10px;
}
.qty-box {
  background: #fff;
  border: 1px solid #d3e2db;
  display: flex;
  border-radius: 11px;
  height: 44px;
  align-items: center;
}
.qty-box button {
  width: 39px;
  height: 42px;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-shrink: 0;
}
.qty-box input {
  min-width: 0;
  flex: 1;
  font-size: 16px;
  font-weight: 650;
  text-align: center;
  height: 40px;
  padding: 0;
}
.receipt-focus {
  background: #e9f6ee;
  text-align: center;
  padding: 24px 14px;
  border-radius: 14px;
  color: #165b49;
}
.receipt-check {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 12px;
  width: 48px;
  height: 48px;
  background: #146951;
  border-radius: 50%;
}
@media (max-width: 365px) {
  .dispatch-item {
    padding: 12px;
  }
  .extra-fields {
    gap: 8px;
    grid-template-columns: minmax(118px, 1.2fr) minmax(0, 1fr);
  }
  .qty-box button {
    width: 32px;
  }
  .quick-extra {
    padding: 0 8px;
  }
  .delivery-page .bar-actions {
    gap: 6px;
    padding: 9px;
  }
  .delivery-page .bar-actions .btn {
    padding: 0 11px;
  }
}
.delivery-page .compactOther {
  padding: 8px 10px 8px 14px;
}
.compactOther .strong {
  max-width: 34%;
  overflow-wrap: anywhere;
}
.compactOther .round-btn {
  background: rgba(255, 255, 255, 0.9);
  width: 36px;
  min-height: 36px;
  height: 36px;
}
.delivery-page .delivery-progress {
  font-weight: 600;
  font-size: 13px;
}
.delivery-page .extra-zone .quick-extra:active {
  background: #e2efe5;
}
@media (max-width: 365px) {
  .compactOther .row {
    gap: 6px;
  }
  .compactOther .strong {
    font-size: 15px;
  }
}
.qty-box.stock-steps {
  width: 159px;
}
.stock-steps .delivery-count {
  width: 0;
  padding: 0;
}
.stock-steps .input-placeholder {
  font-size: 13px;
}
@media (max-width: 365px) {
  .qty-box.stock-steps {
    width: 136px;
  }
}
</style>
