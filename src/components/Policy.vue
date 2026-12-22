<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import {
  state as s,
  api,
  execute,
  error,
  ok,
  confirm,
  integer,
  uid,
  copy,
  stamp,
  label,
  refreshUser,
  scrollTop
} from '../work'
import type { Row } from '../work'
import Mark from './Mark.vue'
import UiIcon from './Icon.vue'
import Choice from './Choice.vue'
const props = defineProps<{ section: string }>()
const data = ref<Row | null>(null),
  conf = ref<any>(null),
  hist = ref<Row[]>([]),
  edit = ref<any>(null),
  list = ref('products'),
  raw = ref(''),
  advanced = ref(false)
const fields = [
  { key: 'low', name: '低存量上限（库存单位）' },
  { key: 'home', name: '家中临近用完（天）' },
  { key: 'window', name: '统计复购的时间窗（天）' },
  { key: 'orders', name: '频购最低笔数' },
  { key: 'cooldown', name: '联系后暂缓天数' },
  { key: 'deliveryCooldown', name: '配送后暂缓天数' },
  { key: 'fresh', name: '家中余量反馈有效期（天）' }
]
const factNames: Row = {
  entitled: '仍有可提',
  low: '可提量低',
  frequent: '购买频繁',
  known: '已核实家中余量',
  soon: '家中即将用完',
  recent: '近期已联系或交付',
  eligible: '有许可且可联系',
  zero: '可提量为零',
  due: '需核实余量'
}
const facts = computed(() => data.value?.facts.map((k: string) => ({ id: k, name: factNames[k] || k })))
const grants = computed(() =>
  Object.entries(data.value?.grants || {}).map(([k, v]) => ({ id: k, name: v as string }))
)
const sectionNames: Row = {
  products: '产品',
  bundles: '套装',
  roles: '角色',
  fields: '资料字段',
  operations: '业务类型',
  channels: '联系渠道',
  taskStates: '处理结果'
}
const views = computed(() =>
  props.section === 'products'
    ? ['products', 'bundles']
    : [...(s.me.personal ? [] : ['roles']), 'fields', 'operations', 'channels', 'taskStates']
)
const entries = computed(() => conf.value?.[list.value] || [])
const enabled = computed(() => conf.value.products.filter((p: Row) => p.active))
const modes = computed(() => {
  const mapped: Row = {}
  for (const o of conf.value.operations) mapped[o.mode] ||= { id: o.mode, name: o.name }
  return Object.values(mapped)
})
const roleChoices = computed(() => conf.value.roles.filter((o: Row) => o.active))
async function load() {
  try {
    const x = await api('/config')
    data.value = x
    conf.value = x.config
    hist.value = x.history
    edit.value = null
    raw.value = ''
    advanced.value = false
    list.value = views.value[0]
  } catch (e) {
    error(e)
  }
}
onMounted(load)
function start(item?: Row) {
  const k = list.value
  const basic = { id: 'I' + uid().slice(-10).replaceAll('-', ''), name: '', active: true }
  const inits: Row = {
    products: { unit: '', pack: 1, packUnit: '', aliases: [], low: null, watch: true },
    bundles: { lines: [{ sku: enabled.value[0]?.id || '', qty: 1 }] },
    roles: { permissions: ['member.read', 'task.read', 'delivery.assign'], readOnly: true },
    fields: { required: false, long: false, internal: false, choices: [] },
    tasks: {},
    channels: {},
    operations: { mode: conf.value.operations[0]?.mode, reason: false, hint: '' },
    taskStates: { open: false, contacted: true, decline: false, booksVisit: false }
  }
  const e = item ? copy(item) : { ...basic, ...inits[k] }
  edit.value = {
    record: e,
    persisted: !!item,
    low: e.low == null ? '' : String(e.low),
    aliases: (e.aliases || e.choices || []).join('、')
  }
  scrollTop()
}
function change(k: string) {
  list.value = k
  edit.value = null
}
function arrayToggle(a: string[], id: string) {
  const n = a.indexOf(id)
  if (n === -1) a.push(id)
  else a.splice(n, 1)
}
function apply() {
  const x = edit.value,
    k = list.value
  if (!x) return
  const row = copy<Row>(x.record)
  if (!row.name.trim()) throw Error('请填写名称')
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,35}$/.test(row.id)) throw Error('编号以字母开头，可含数字、下划线或短横线')
  const choices = String(x.aliases)
    .split(/[、,，]/)
    .map((v) => v.trim())
    .filter(Boolean)
  if (k === 'products') {
    row.low = x.low === '' ? null : integer(x.low, '低量上限')
    row.pack = integer(row.pack, '包装数量', 1)
    row.aliases = choices
    if (row.pack === 1) row.packUnit = row.unit
  }
  if (k === 'fields') row.choices = choices
  if (k === 'bundles') for (const l of row.lines) l.qty = integer(l.qty, '组合数量', 1)
  if (k === 'roles' && row.readOnly)
    row.permissions = row.permissions.filter((p: string) =>
      ['member.read', 'task.read', 'delivery.assign'].includes(p)
    )
  const items = conf.value[k],
    index = items.findIndex((p: Row) => p.id === row.id)
  if (index >= 0 && !x.persisted) throw Error('编号已经存在')
  if (index < 0) items.push(row)
  else items.splice(index, 1, row)
  edit.value = null
}
function addBundle() {
  const b = edit.value.record
  const item = enabled.value.find((p: Row) => !b.lines.some((l: Row) => l.sku === p.id))
  if (item) b.lines.push({ sku: item.id, qty: 1 })
}
function shift(i: number, n: number) {
  const a = conf.value.categories
  if (i + n < 0 || i + n >= a.length) return
  const [item] = a.splice(i, 1)
  a.splice(i + n, 0, item)
}
function toggleJson() {
  if (!advanced.value) raw.value = JSON.stringify(conf.value, null, 2)
  advanced.value = !advanced.value
}
function publish(rev?: number) {
  execute(async () => {
    if (!data.value) return
    const current = copy(conf.value)
    let value = current
    if (!rev) {
      if (advanced.value) {
        try {
          value = JSON.parse(raw.value)
        } catch {
          throw Error('配置不是完整的 JSON，请先检查格式')
        }
      } else {
        if (edit.value) {
          apply()
          value = copy(conf.value)
        }
        for (const f of fields) value.thresholds[f.key] = integer(value.thresholds[f.key], f.name)
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.thresholds.at))
          throw Error('提醒时间应写为 17:30 这样的 24 小时格式')
      }
    }
    if (
      !(await confirm(
        rev ? '恢复规则 v' + rev + '？' : '保存小组配置？',
        '变更会生成新版本。待联系的分派需要复核，历史单据保持原样。',
        '确认保存'
      ))
    )
      return
    await api('/config', { rev: data.value.rev, ...(rev ? { restore: rev } : { config: value }) })
    await refreshUser()
    await load()
    s.rosterCat = ''
    s.rosterSku = ''
    s.rosterFilter = ''
    s.rosterPage = 1
    s.refresh++
    ok('配置已保存')
    scrollTop()
  })
}
function local() {
  try {
    apply()
    ok('已加入待保存修改')
  } catch (e) {
    error(e)
  }
}
function summary(o: Row) {
  switch (list.value) {
    case 'products':
      return (
        o.id +
        ' · ' +
        o.unit +
        (o.pack > 1 ? ' · 1' + o.packUnit + '=' + o.pack + o.unit : '') +
        (o.watch ? ' · 每日复核' : '')
      )
    case 'bundles':
      return o.lines.map((l: Row) => label(conf.value.products, l.sku) + ' × ' + l.qty).join('、')
    case 'roles':
      return o.readOnly ? '档案只读 · 本人任务及获准的配送操作' : o.permissions.length + ' 项权限'
    case 'fields':
      return (o.internal ? '内部' : '本组') + ' · ' + (o.required ? '必填' : '选填')
    case 'operations':
      return o.hint || o.mode
    default:
      return o.id
  }
}
</script>
<template>
  <view v-if="data && conf" class="stack gap-16 policy">
    <view class="hint">
      当前版本 v{{ data.rev }} · 修改需点击“保存配置”才会生效。请先核实业务口径，停用的选项保留历史记录。
    </view>
    <template v-if="section === 'rules'">
      <view class="panel pad stack gap-16">
        <view class="section-heading">晚会提醒与复购条件</view>
        <view class="form-grid narrow">
          <view class="field">
            <text>站内提醒（北京时间）</text>
            <input v-model="conf.thresholds.at" class="input" placeholder="17:30" :maxlength="5" />
          </view>
          <view v-for="f in fields" :key="f.key" class="field">
            <text>{{ f.name }}</text>
            <input v-model="conf.thresholds[f.key]" class="input" type="number" :maxlength="4" />
          </view>
        </view>
        <view class="bold sub">允许分派的额外条件 · 需全部满足</view>
        <view class="row wrap gap-8">
          <button
            v-for="f in facts"
            :key="f.id"
            class="chip"
            :class="{ active: conf.rules.required.includes(f.id) }"
            @click="arrayToggle(conf.rules.required, f.id)"
          >
            {{ f.name }}
          </button>
        </view>
        <view class="mini">
          始终检查联系许可、暂停状态与冷却期。频购只统计有效新购，不把提货、赠品和退货当成新交易。
        </view>
      </view>
      <view class="panel pad stack gap-14">
        <view class="section-heading">分类优先级</view>
        <text class="meta">
          每种产品按顺序匹配首个分类。会员命中多种产品时会合并显示，优先列出可邀约记录。
        </text>
        <view v-for="(c, i) in conf.categories" :key="c.id" class="light stack gap-10">
          <view class="row between gap-8">
            <text class="bold">{{ Number(i) + 1 }}. {{ c.name }}</text>
            <view class="row gap-8">
              <button class="link" :disabled="Number(i) === 0" @click="shift(Number(i), -1)">上移</button>
              <button
                class="link"
                :disabled="Number(i) === conf.categories.length - 1"
                @click="shift(Number(i), 1)"
              >
                下移
              </button>
            </view>
          </view>
          <view class="row wrap gap-16">
            <Mark v-model="c.active" label="启用" />
            <Mark v-model="c.assignable" label="允许复核后分派" />
          </view>
          <view v-for="group in ['all', 'any']" :key="group" class="stack gap-6">
            <text class="mini">{{ group === 'all' ? '同时满足' : '至少一项' }} · 不选则不限</text>
            <view class="row wrap gap-6">
              <button
                v-for="f in facts"
                :key="f.id"
                class="chip fact"
                :class="{ active: c[group].includes(f.id) }"
                @click="arrayToggle(c[group], f.id)"
              >
                {{ f.name }}
              </button>
            </view>
          </view>
        </view>
      </view>
    </template>
    <template v-else>
      <view v-if="!advanced" class="panel pad">
        <view class="row wrap gap-8">
          <button
            v-for="k in views"
            :key="k"
            class="chip"
            :class="{ active: list === k }"
            @click="change(k)"
          >
            {{ sectionNames[k] }}
          </button>
        </view>
        <view v-if="list === 'roles'" class="field space">
          <text>默认受邀角色</text>
          <Choice v-model="conf.rolesDefault" :items="roleChoices" />
        </view>
        <view class="row between space">
          <text class="meta">{{ entries.length }} 项</text>
          <button class="btn primary small" @click="start()">
            <UiIcon name="plus" tone="w" :size="16" />
            新增{{ sectionNames[list] }}
          </button>
        </view>
        <view v-if="edit" class="light space stack gap-14">
          <view class="form-grid narrow">
            <view class="field">
              <text>编号 · 保存后锁定</text>
              <input v-model="edit.record.id" class="input" :disabled="edit.persisted" />
            </view>
            <view class="field">
              <text>名称</text>
              <input v-model="edit.record.name" class="input" placeholder="填写名称" />
            </view>
            <template v-if="list === 'products'">
              <view class="field">
                <text>最小库存单位</text>
                <input
                  v-model="edit.record.unit"
                  class="input"
                  :disabled="edit.persisted"
                  placeholder="库存单位"
                />
              </view>
              <view class="field">
                <text>外包装单位</text>
                <input v-model="edit.record.packUnit" class="input" placeholder="包装单位" />
              </view>
              <view class="field">
                <text>每包装含几单位</text>
                <input v-model="edit.record.pack" class="input" type="number" />
              </view>
              <view class="field">
                <text>低量上限</text>
                <input v-model="edit.low" class="input" type="number" placeholder="留空使用小组规则" />
              </view>
              <view class="field fit-row">
                <text>其他称呼</text>
                <input v-model="edit.aliases" class="input" placeholder="多个名称用顿号分开" />
              </view>
              <Mark v-model="edit.record.watch" label="纳入每日复核" />
            </template>
            <template v-if="list === 'fields'">
              <Mark v-model="edit.record.long" label="多行文字" />
              <Mark v-model="edit.record.required" label="必填" />
              <Mark v-model="edit.record.internal" label="内部可见" />
              <view class="field fit-row">
                <text>下拉选项 · 多项用顿号分开</text>
                <input v-model="edit.aliases" class="input" placeholder="留空表示文本输入" />
              </view>
            </template>
            <template v-if="list === 'operations'">
              <view class="field">
                <text>库存变动方式</text>
                <Choice v-model="edit.record.mode" :items="modes" :disabled="edit.persisted" />
              </view>
              <Mark v-model="edit.record.reason" label="要求填写依据" />
              <view class="field fit-row">
                <text>业务提示</text>
                <input v-model="edit.record.hint" class="input" :maxlength="140" />
              </view>
            </template>
            <template v-if="list === 'taskStates'">
              <Mark v-model="edit.record.open" label="待办中" />
              <Mark v-model="edit.record.contacted" label="更新最近联系" />
              <Mark v-model="edit.record.decline" label="撤回所选渠道许可" />
              <Mark v-model="edit.record.booksVisit" label="邀约成功，进入待核到场名单" />
            </template>
            <Mark v-model="edit.record.active" label="启用" />
          </view>
          <template v-if="list === 'bundles'">
            <view v-for="(l, i) in edit.record.lines" :key="i" class="row gap-8">
              <view class="grow"><Choice v-model="l.sku" :items="enabled" /></view>
              <input v-model="l.qty" class="input" style="width: 78px" type="number" />
              <button class="round-btn" aria-label="移除" @click="edit.record.lines.splice(i, 1)">
                <UiIcon name="x" tone="m" :size="15" />
              </button>
            </view>
            <button class="link" @click="addBundle">再加一个品种</button>
          </template>
          <template v-if="list === 'roles'">
            <Mark
              v-model="edit.record.readOnly"
              :disabled="edit.persisted"
              label="组员权限上限（档案只读）"
            />
            <view class="form-grid narrow">
              <Mark
                v-for="g in grants"
                :key="g.id"
                :model-value="edit.record.permissions.includes(g.id)"
                :disabled="
                  g.id === 'member.read' ||
                  (edit.record.readOnly && !['task.read', 'delivery.assign'].includes(g.id))
                "
                :label="g.name"
                @change="arrayToggle(edit.record.permissions, g.id)"
              />
            </view>
          </template>
          <view class="row end gap-8">
            <button class="btn small" @click="edit = null">取消</button>
            <button class="btn small" @click="local">加入待保存修改</button>
          </view>
        </view>
        <button v-for="o in entries" :key="o.id" class="data-line full left" @click="start(o)">
          <view class="grow">
            <view class="row gap-8">
              <text class="bold">{{ o.name }}</text>
              <text v-if="!o.active" class="pill gray">已停用</text>
            </view>
            <view class="mini mt-6 lines">{{ summary(o) }}</view>
          </view>
          <UiIcon name="pencil-simple" :size="18" />
        </button>
      </view>
      <template v-if="section === 'config'">
        <view class="panel pad stack gap-12">
          <view class="row between">
            <text class="section-heading">高级配置</text>
            <button class="link" @click="toggleJson">
              {{ advanced ? '放弃文本修改' : '编辑完整配置' }}
            </button>
          </view>
          <view v-if="advanced" class="alert">
            适合维护人员调整分类、交接表状态和其他配置。保存前将进行完整校验。
          </view>
          <textarea v-if="advanced" v-model="raw" class="code-editor" :maxlength="-1" />
        </view>
        <view class="panel pad">
          <view class="section-heading">版本历史</view>
          <view v-for="h in hist" :key="h.rev" class="data-line">
            <view>
              <text class="bold">v{{ h.rev }}</text>
              <view class="mini">{{ stamp(h.created) }} · {{ label(s.me.staff, h.actor) }}</view>
            </view>
            <button
              v-if="h.rev !== data.rev"
              class="btn small"
              :disabled="s.saving"
              @click="publish(h.rev)"
            >
              恢复此版
            </button>
            <text v-else class="pill">当前</text>
          </view>
        </view>
      </template>
    </template>
    <view v-if="s.error" class="alert bad">{{ s.error }}</view>
    <view class="bar-actions">
      <button class="btn" :disabled="s.saving" @click="load">重新加载</button>
      <button class="btn primary" :disabled="s.saving" @click="publish()">
        <UiIcon name="check" tone="w" :size="16" />
        保存配置
      </button>
    </view>
  </view>
</template>
<style>
.policy .fact {
  font-size: 12px;
  min-height: 32px;
  padding: 6px 9px;
}
.policy .bar-actions {
  bottom: calc(75px + env(safe-area-inset-bottom));
}
.desktop .policy .bar-actions {
  bottom: 14px;
}
.policy .code-editor {
  height: 450px;
  font:
    13px/1.65 Consolas,
    monospace;
}
.policy .data-line {
  white-space: normal;
}
</style>
