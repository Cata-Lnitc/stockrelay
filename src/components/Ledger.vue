<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  state as s,
  cfg,
  api,
  today,
  product,
  one,
  openMember,
  confirm,
  execute,
  move,
  goBack,
  nav,
  ok,
  qtyLabel,
  copy,
  copyText
} from '../work'
import type { Row } from '../work'
import { newLine, layout, fresh, estimate, draftPrefix, serialize, receiptText, units } from '../posting'
import UiIcon from './Icon.vue'
import Day from './Day.vue'
import Choice from './Choice.vue'
import Empty from './Empty.vue'
const detail = s.detail!,
  m = detail.member
const key = draftPrefix(s.me) + m.id
const prior = ref<any>(uni.getStorageSync(key) || null)
const stale = computed(
  () =>
    prior.value &&
    (!one(cfg.value.operations, prior.value.kind) ||
      prior.value.memberRev !== m.rev ||
      prior.value.configRev !== s.me.configRev)
)
const valid = (list: Row[]) => list.filter((t) => t.active)
const choices = valid(cfg.value.products)
const stock = (sku: string) => detail.positions.find((r: any) => r.sku === sku)?.qty
function defaults(o: Row) {
  const base = detail.positions.find((r: Row) => r.qty > 0)
  const unknown = choices.find((p: Row) => stock(p.id) === undefined)
  if (layout(o).link) return fresh(o, undefined, m.rev, s.me.configRev)
  const first = o?.mode === 'adjust' ? unknown?.id : base?.sku
  return fresh(o, first || choices[0]?.id, m.rev, s.me.configRev)
}
const d = ref<Row>(defaults(one(cfg.value.operations, s.entryKind) || cfg.value.operations[0]))
const op = computed<any>(() => one(cfg.value.operations, d.value.kind))
const display = computed(() => layout(op.value)),
  completed = ref<Row | null>(null),
  receipt = ref(''),
  saved = ref(false)
const expanded = ref(false)
const displayed = computed(() =>
  expanded.value || s.desktop
    ? cfg.value.operations
    : cfg.value.operations.filter((o: Row, i: number) => i < 2 || o.id === d.value.kind)
)
const enabled = computed(() => cfg.value.operations.length > 0)
const withBase = computed(() => choices.map((p) => ({ ...p, name: p.name + ' · ' + p.unit })))
const linkRequired = computed(() => display.value.link)
const sources = computed(() =>
  (detail.returnSources || []).map((b: Row) => ({
    ...b,
    name: b.number + ' · ' + b.lines.map((l: Row) => l.label + ' ' + l.qty + l.unit).join('、')
  }))
)
const source = computed(() => one(sources.value, d.value.source))
const goods = computed(() => {
  const items = cfg.value.products.filter((p: Row) =>
    display.value.link
      ? source.value?.lines.some((l: Row) => l.sku === p.id && l.qty > 0)
      : p.active || (stock(p.id) > 0 && display.value.actual)
  )
  return items.map((p: Row) => ({
    ...p,
    name: p.name + ' · ' + (stock(p.id) == null ? '待核' : qtyLabel(p.id, stock(p.id)))
  }))
})
function discard() {
  uni.removeStorageSync(key)
  prior.value = null
  saved.value = false
}
function restore() {
  if (prior.value && !stale.value) {
    d.value = copy(prior.value)
    prior.value = null
    ok('草稿已恢复')
  }
}
watch(
  d,
  () => {
    if (completed.value || prior.value || !d.value.kind) return
    try {
      uni.setStorageSync(key, copy(d.value))
      saved.value = true
    } catch {
      saved.value = false
    }
  },
  { deep: true }
)
async function changeOp(o: Row) {
  if (o.id === d.value.kind) return
  const v = d.value
  if (
    (v.lines.some((l: Row) => l.qty !== '' || l.give) || v.reason || v.ticket) &&
    !(await confirm('切换业务？', '将清空当前单据中已填的产品和数量。', '切换'))
  )
    return
  discard()
  expanded.value = false
  d.value = defaults(o)
  if (o.mode === 'return') d.value.lines = []
  s.error = ''
}
function setProduct(i: number, id: string) {
  d.value.lines.splice(i, 1, newLine(id))
}
function newItem() {
  const p = goods.value.find((p: Row) => !d.value.lines.some((l: Row) => l.sku === p.id))
  if (!p) {
    ok('没有更多可选择的品种')
    return
  }
  d.value.lines.push(newLine(p.id))
}
function loadBundle(id?: string) {
  const b = one(cfg.value.bundles, id ?? d.value.bundle)
  if (!b) {
    d.value.lines = []
    newItem()
    return
  }
  const sets = Number(d.value.sets)
  d.value.lines = b.lines.map((p: Row) => newLine(p.sku, sets > 0 ? String(p.qty * sets) : ''))
}
function orgChanged(id: string) {
  if (!display.value.link) return
  const item = one(sources.value, id)?.lines[0]
  d.value.lines = item ? [newLine(item.sku)] : []
}
function after(l: Row) {
  return estimate(l, op.value.mode, stock(l.sku) || 0)
}
function addMore() {
  goBack()
}
function save() {
  execute(async () => {
    const data = serialize(d.value, m, op.value)
    const items = data.lines.map(
      (l: Row, i: number) =>
        product(l.sku).name +
        ' ' +
        l.qty +
        product(l.sku).unit +
        ' · 可提余 ' +
        after(d.value.lines[i]) +
        (l.give ? ' · 当场取 ' + l.give : '') +
        (l.hand ? ' · 实物退回 ' + l.hand : '') +
        (l.actual ? ' · 实交 ' + product(l.actual).name + l.actualQty + product(l.actual).unit : '') +
        (l.toSku ? ' · 换入 ' + product(l.toSku).name + l.toQty : '')
    )
    const lines = [
      m.name + ' · ' + m.code,
      data.day,
      ...items,
      source.value ? '对应新购记录 ' + source.value.number : ''
    ].filter(Boolean)
    if (!(await confirm('确认' + op.value.name + '？', lines.join('\n'), '确认提交'))) return
    const bill = await api('/bills', data)
    completed.value = bill
    receipt.value = receiptText(m, bill, data.day, op.value)
    discard()
    s.refresh++
    move('done')
    await openMember(m.id, s.previous, true)
  })
}
function copyReceipt() {
  execute(() => copyText(receipt.value))
}
function togglePack(line: Row) {
  line.pack = !line.pack
  line.qty = ''
}
function takeAll(line: Row) {
  line.pack = false
  line.qty = String(stock(line.sku))
}
</script>
<template>
  <view class="sheet stack gap-16">
    <view v-if="completed" class="panel pad stack gap-16">
      <view class="success-medal"><UiIcon name="check" tone="w" :size="33" /></view>
      <view class="big green row center">库存已更新</view>
      <view class="meta row center">{{ completed.number }}</view>
      <view class="light lines receipt-preview" user-select>{{ receipt }}</view>
      <view class="mini">摘要不含电话，不会自动发到微信群。复制前请核实使用范围。</view>
      <view class="row gap-10 wrap">
        <button class="btn" @click="copyReceipt">
          <UiIcon name="copy" :size="17" />
          复制摘要
        </button>
        <button class="btn" @click="nav('members')">下一位会员</button>
        <button class="btn primary grow" :disabled="s.saving" @click="addMore">查看最新存货</button>
      </view>
    </view>
    <Empty v-else-if="!enabled" title="暂无启用的业务" desc="请组长在规则中启用库存操作。" />
    <template v-else>
      <view class="panel pad row gap-12 wrap">
        <view class="avatar">{{ m.name.slice(0, 1) }}</view>
        <view class="grow">
          <view class="strong">{{ m.name }}</view>
          <view class="mini">{{ m.code }} · {{ m.phone || '待核实电话' }}</view>
        </view>
        <text class="pill">{{ detail.positions.length }} 种已核库存</text>
      </view>
      <view v-if="prior" class="alert">
        <view class="bold">本机有未提交的草稿 · {{ prior.day }}</view>
        <view class="mt-6">
          {{ stale ? '档案或规则已有变化，旧草稿不可直接提交。' : '恢复后请核对日期、品种和数量。' }}
        </view>
        <view v-if="stale" class="mt-6">
          <view v-for="l in prior.lines" :key="l.id">
            {{ product(l.sku).name }} · {{ l.qty || '未填'
            }}{{ l.pack ? product(l.sku).packUnit : product(l.sku).unit }}
          </view>
        </view>
        <view class="row end gap-8 mt-10">
          <button class="btn small" @click="discard">放弃草稿</button>
          <button v-if="!stale" class="btn primary small" @click="restore">恢复草稿</button>
        </view>
      </view>
      <template v-else>
        <view class="panel pad stack gap-16 op-card">
          <view class="row between gap-8">
            <view class="section-heading">本次业务</view>
            <text class="mini">{{ saved ? '草稿已存本机' : '提交前不改变库存' }}</text>
          </view>
          <view class="op-choices">
            <button
              v-for="o in displayed"
              :key="o.id"
              class="chip"
              :class="{ active: d.kind === o.id }"
              @click="changeOp(o)"
            >
              {{ o.name }}
            </button>
            <button
              v-if="!s.desktop && cfg.operations.length > 2"
              class="chip"
              @click="expanded = !expanded"
            >
              {{ expanded ? '收起' : '更多业务' }}
              <UiIcon name="caret-down" :size="12" />
            </button>
          </view>
          <view v-if="s.desktop || expanded" class="hint">{{ op.hint }}</view>
          <view class="form-grid narrow">
            <view class="field">
              <text>业务日期</text>
              <Day v-model="d.day" :end="today()" :start="m.joined || ''" />
            </view>
            <view class="field">
              <text>纸质单号</text>
              <input v-model="d.ticket" class="input" :maxlength="64" placeholder="如有，请填写" />
            </view>
            <view v-if="display.bundle && cfg.bundles.length" class="field">
              <text>按套装录入</text>
              <Choice v-model="d.bundle" :items="cfg.bundles" empty="按单品录入" @change="loadBundle" />
            </view>
            <view v-if="d.bundle" class="field">
              <text>套数</text>
              <input v-model="d.sets" class="input" type="number" :maxlength="5" @input="loadBundle()" />
            </view>
            <view v-if="linkRequired" class="field fit-row">
              <text>关联新购记录 *</text>
              <Choice v-model="d.source" :items="sources" empty="请选择原单" @change="orgChanged" />
              <view v-if="!sources.length" class="alert">该会员暂无可退货的新购记录。</view>
              <view v-if="source && display.hand" class="row wrap gap-8 mini">
                <text v-for="l in source.lines" :key="l.sku">
                  {{ l.label }} · 可退 {{ l.qty }}{{ l.unit }}
                </text>
              </view>
            </view>
          </view>
        </view>
        <view v-if="display.qty" class="panel pad">
          <view class="row between gap-8">
            <view class="section-heading">
              <UiIcon name="package" />
              产品明细
            </view>
            <button v-if="!d.bundle && (!linkRequired || source)" class="link" @click="newItem">
              <UiIcon name="plus" :size="16" />
              添加产品
            </button>
          </view>
          <view v-for="(l, i) in d.lines" :key="l.id" class="line-form">
            <view class="row between gap-8 mb-12">
              <text class="meta">第 {{ Number(i) + 1 }} 项</text>
              <view class="grow" />
              <text class="pill" :class="{ red: after(l) < 0 }">
                可提 {{ stock(l.sku) ?? '待核' }} → {{ after(l) }}{{ product(l.sku).unit }}
              </text>
              <button
                v-if="!d.bundle"
                class="round-btn shrink"
                aria-label="移除产品"
                @click="d.lines.splice(i, 1)"
              >
                <UiIcon name="x" tone="m" :size="15" />
              </button>
            </view>
            <view class="form-grid">
              <view class="field single-sm">
                <text>{{ display.exchange ? '换出产品' : '产品及当前可提' }}</text>
                <Choice
                  :model-value="l.sku"
                  :items="goods"
                  :disabled="!!d.bundle"
                  label="产品"
                  @change="setProduct(Number(i), $event)"
                />
              </view>
              <view class="field" :class="{ 'single-sm': product(l.sku).pack > 1 }">
                <text>
                  {{ display.qty }}（{{ l.pack ? product(l.sku).packUnit : product(l.sku).unit }}）*
                </text>
                <view class="row gap-8">
                  <input
                    v-model="l.qty"
                    class="input grow"
                    type="number"
                    :maxlength="7"
                    :disabled="!!d.bundle"
                    placeholder="数量"
                  />
                  <button
                    v-if="product(l.sku).pack > 1 && !d.bundle"
                    class="btn small"
                    @click="togglePack(l)"
                  >
                    改用{{ l.pack ? product(l.sku).unit : product(l.sku).packUnit }}
                  </button>
                </view>
                <text v-if="l.pack" class="mini">
                  1{{ product(l.sku).packUnit }} = {{ product(l.sku).pack }}{{ product(l.sku).unit }}，本次
                  {{ Number(l.qty) * units(l) }}{{ product(l.sku).unit }}
                </text>
              </view>
              <view v-if="display.actual && stock(l.sku) > 0" class="field pick-rest">
                <button class="chip" @click="takeAll(l)">
                  取完 {{ stock(l.sku) }}{{ product(l.sku).unit }}
                </button>
              </view>
              <view v-if="display.actual" class="field single-sm">
                <text>实交产品</text>
                <Choice v-model="l.actual" :items="withBase" empty="与提取品种相同" label="实交产品" />
              </view>
              <view v-if="display.actual && l.actual" class="field">
                <text>实交（{{ product(l.actual).unit }}）</text>
                <input v-model="l.actualQty" class="input" type="number" placeholder="实交数量" />
              </view>
              <view v-if="display.exchange" class="field single-sm">
                <text>换入产品</text>
                <Choice v-model="l.toSku" :items="withBase" empty="请选择换入品种" />
              </view>
              <view v-if="display.exchange" class="field">
                <text>换入（{{ product(l.toSku).unit }}）</text>
                <input v-model="l.toQty" class="input" type="number" placeholder="换入总数" />
              </view>
              <view v-if="display.delivery" class="field">
                <text>{{ display.delivery }}（{{ product(l.toSku || l.sku).unit }}）</text>
                <input v-model="l.give" class="input" type="number" placeholder="0" />
              </view>
              <view v-if="display.hand" class="field">
                <text>实物退回（{{ product(l.sku).unit }}）</text>
                <input v-model="l.hand" class="input" type="number" placeholder="其余从存货扣" />
              </view>
              <view
                v-if="
                  (display.actual && !l.actual) ||
                  (display.delivery && Number(l.give) > 0 && !display.exchange)
                "
                class="field"
              >
                <text>交付后家中够用几天</text>
                <input
                  v-model="l.homeDays"
                  class="input"
                  type="number"
                  :maxlength="4"
                  placeholder="未知留空"
                />
              </view>
            </view>
          </view>
          <button v-if="!d.bundle" class="btn full mt-10" @click="newItem">
            <UiIcon name="plus" :size="17" />
            再加一种产品
          </button>
        </view>
        <view class="panel pad field">
          <text>业务依据与备注{{ op.reason ? ' *' : '' }}</text>
          <textarea
            v-model="d.reason"
            :maxlength="400"
            placeholder="交付差异、换货折算或其他需要核对的情况"
          />
        </view>
        <view v-if="s.error" class="alert bad">{{ s.error }}</view>
        <view class="bar-actions">
          <button class="btn" :disabled="s.saving" @click="goBack">暂存返回</button>
          <button class="btn primary" :disabled="s.saving || (linkRequired && !source)" @click="save">
            <UiIcon name="receipt" tone="w" :size="19" />
            {{ s.saving ? '处理中…' : '核对并提交' }}
          </button>
        </view>
      </template>
    </template>
  </view>
</template>
<style>
.compact .op-card {
  gap: 12px;
}
.op-choices {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}
.op-choices .chip {
  padding-left: 5px;
  padding-right: 5px;
}
.line-form {
  padding: 16px 0;
  margin-top: 10px;
  border-top: 1px solid #e4ebe6;
}
.line-form .shrink {
  width: 29px;
  min-height: 29px;
  height: 29px;
}
.pick-rest {
  align-self: end;
  justify-content: center;
  min-height: 44px;
}
.pick-rest .chip {
  background: #eef7f1;
  color: #236151;
}
.success-medal {
  background: #177157;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 63px;
  height: 63px;
  border-radius: 50%;
  margin: 10px auto 0;
}
.receipt-preview {
  line-height: 2;
  font-size: 15px;
  padding: 20px;
}
@media (max-width: 700px) {
  .op-choices {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
}
@media (max-width: 360px) {
  .op-choices .chip {
    font-size: 13px;
  }
}
.op-card .op-choices .chip {
  min-height: 42px;
  border-radius: 10px;
}
.op-card .op-choices .active {
  background: #155b48;
  color: #fff;
  border-color: #155b48;
}
.line-form .shrink {
  min-width: 36px;
  min-height: 36px;
}
.receipt-preview {
  border: 1px dashed #cfded4;
  color: #224e3e;
  line-height: 1.8;
}
</style>
