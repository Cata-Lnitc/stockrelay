<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  state as s,
  api,
  showDelivery,
  areaName,
  can,
  cfg,
  stamp,
  confirm,
  gap,
  names,
  move,
  openMember,
  nav,
  execute,
  copyText,
  ok,
  product,
  qtyLabel,
  uid,
  today
} from '../work'
import type { Row } from '../work'
import UiIcon from './Icon.vue'
import Empty from './Empty.vue'
const d = computed(() => s.detail!),
  m = computed(() => d.value.member)
const expandedReceipts = ref(false)
const receipts = computed(() => (expandedReceipts.value ? d.value.receipts : d.value.receipts?.slice(0, 1)))
const tab = ref('stock'),
  exp = ref(''),
  reason = ref(''),
  removing = ref(false),
  typed = ref('')
const positions = computed(() =>
  d.value.positions.map((p: any) => {
    const age = p.observed ? gap(p.observed, today()) : null
    const home = p.home_days != null && age != null ? Math.max(0, p.home_days - age) : null
    return { ...p, product: product(p.sku), home, known: p.home_days != null }
  })
)
const brief = computed(() => cfg.value.fields.filter((f: any) => !f.internal).slice(0, 2))
function archive() {
  execute(async () => {
    if (
      !(await confirm(
        m.value.archived ? '恢复会员' : '归档会员',
        m.value.archived ? '恢复后组员将可查阅此档案。' : '保留历史业务，暂停该会员的库存操作和任务分派。',
        m.value.archived ? '恢复' : '归档'
      ))
    )
      return
    await api('/members/' + m.value.id + '/archive', { rev: m.value.rev, archived: !m.value.archived })
    nav('members')
    ok('已更新档案')
  })
}
function remove() {
  execute(async () => {
    if (
      !(await confirm(
        '永久删除空档案',
        '仅适用于没有存货、流水和任务的空档。删除后无法从归档恢复。',
        '删除',
        true
      ))
    )
      return
    await api('/members/' + m.value.id + '/remove', { rev: m.value.rev, code: typed.value.trim() })
    nav('members')
    ok('空档案已删除')
  })
}
function reverse(b: any) {
  execute(async () => {
    if (!reason.value.trim()) throw Error('请写明冲正原因')
    if (
      !(await confirm(
        '冲正 ' + b.number + '？',
        '系统会撤销原单的数量变动，并保留原记录和冲正原因。',
        '确认冲正',
        true
      ))
    )
      return
    const id = m.value.id
    await api('/bills/' + b.id + '/reverse', { rev: m.value.rev, reason: reason.value, requestId: uid() })
    reason.value = ''
    exp.value = ''
    await openMember(id, s.previous, true)
    ok('已冲正并生成新单据')
  })
}
function toggle(b: any) {
  exp.value = exp.value === b.id ? '' : b.id
  reason.value = ''
}
function copyPhone() {
  execute(() => copyText(m.value.phone))
}
function edit() {
  move('edit')
}
const adjustOp = computed(() => cfg.value.operations?.find((o: Row) => o.mode === 'adjust'))
function checkStock() {
  s.entryKind = adjustOp.value.id
  move('entry')
}
function book() {
  s.entryKind = ''
  move('entry')
}
function refresh() {
  openMember(m.value.id, s.previous, true)
}
</script>
<template>
  <view class="stack gap-16 profile">
    <view class="panel profile-intro">
      <view class="row gap-14 wrap">
        <view class="row gap-14 grow identity">
          <view class="avatar large">{{ m.name.slice(0, 1) }}</view>
          <view class="grow">
            <view class="row gap-8 wrap">
              <text class="big lines">{{ m.name }}</text>
              <text class="pill gray">{{ m.code }}</text>
              <text v-if="m.archived" class="pill gold">已归档</text>
            </view>
            <button v-if="m.phone" class="copy-phone mt-6" @click="copyPhone">
              <UiIcon name="phone" :size="17" />
              <text>{{ m.phone }}</text>
              <UiIcon name="copy" :size="15" />
            </button>
            <text v-else class="meta">暂无联系电话</text>
          </view>
        </view>
        <view v-if="!m.archived && s.desktop" class="row gap-8 wrap">
          <button v-if="can('member.write')" class="btn" @click="edit">
            <UiIcon name="note-pencil" :size="18" />
            编辑
          </button>
          <button v-if="can('bill.post')" class="btn primary" @click="book">
            <UiIcon name="truck" tone="w" :size="20" />
            登记业务
          </button>
        </view>
      </view>
      <view class="row person-line wrap">
        <view>
          入会
          <text>{{ m.joined || '待核实' }}</text>
        </view>
        <view>
          负责人
          <text>{{ names(m.owners) }}</text>
        </view>
      </view>
      <view
        v-if="s.me.addressField || (!m.archived && can('delivery.assign'))"
        class="row between wrap mt-10 gap-10"
      >
        <view v-if="s.me.addressField" class="row gap-8 grow">
          <UiIcon name="map-pin" :size="18" />
          <text class="meta lines grow">
            {{
              [areaName(m.areaId), m.profile[s.me.addressField]].filter(Boolean).join(' · ') ||
              '尚未登记配送地址'
            }}
          </text>
        </view>
        <button
          v-if="!m.archived && can('delivery.assign')"
          class="btn tint small"
          @click="showDelivery('new', '', m.id)"
        >
          <UiIcon name="truck" :size="17" />
          安排配送
        </button>
      </view>
      <view v-if="m.paused" class="alert space">已暂停联系 · 不安排邀约</view>
    </view>
    <view class="panel profile-data">
      <view class="row between gap-6">
        <view class="tabs line grow">
          <button :class="{ active: tab === 'stock' }" @click="tab = 'stock'">可提存货</button>
          <button :class="{ active: tab === 'info' }" @click="tab = 'info'">会员资料</button>
          <button v-if="d.bills" :class="{ active: tab === 'history' }" @click="tab = 'history'">
            库存记录
          </button>
        </view>
        <button class="refresh" aria-label="更新记录" @click="refresh">
          <UiIcon name="arrows-clockwise" tone="m" :size="19" />
        </button>
      </view>
      <view v-if="tab === 'stock'">
        <view v-if="positions.length">
          <view class="goods-grid goods-head">
            <text>产品名称</text>
            <text>剩余可提</text>
            <text>家中余量</text>
            <text v-if="s.desktop" class="right">上次配送</text>
          </view>
          <view v-for="p in positions" :key="p.sku" class="goods-grid">
            <view class="row gap-10">
              <view v-if="s.desktop" class="sku-icon"><UiIcon name="package" :size="20" /></view>
              <view class="grow">
                <view class="bold lines">{{ p.product.name }}</view>
                <view class="mini">
                  {{
                    p.product.pack > 1
                      ? '1' + p.product.packUnit + ' = ' + p.product.pack + p.product.unit
                      : p.sku
                  }}
                </view>
              </view>
            </view>
            <view>
              <text class="strong" :class="p.qty > 0 ? 'green' : 'muted'">
                {{ p.qty > 0 ? qtyLabel(p.sku, p.qty) : '已取完' }}
              </text>
              <view v-if="p.product.pack > 1 && p.qty > 0" class="mini">
                共 {{ p.qty }}{{ p.product.unit }}
              </view>
            </view>
            <view>
              <text class="sub">{{ p.known ? '约 ' + p.home + ' 天' : '待核实' }}</text>
              <view v-if="p.known" class="mini">{{ p.observed.slice(5) }} 反馈</view>
            </view>
            <text v-if="s.desktop" class="meta right">{{ p.delivered || '—' }}</text>
          </view>
          <view class="stock-foot row start gap-8">
            <UiIcon name="shield-check" tone="m" :size="17" />
            <text class="mini">可提指已购未取。家中余量按反馈日期估算，实际消耗以会员反馈为准。</text>
          </view>
        </view>
        <Empty v-else title="还没有核实存货" desc="未核实的品种不会按零库存处理。" />
        <view
          v-if="can('bill.post') && !m.archived && adjustOp"
          class="row between wrap gap-10 pad dashed-up"
        >
          <text class="mini grow">已取完填 0，未知品种先不录。核实存量不计销售。</text>
          <button class="btn small" @click="checkStock">{{ adjustOp.name }}</button>
        </view>
      </view>
      <view v-else-if="tab === 'info'" class="profile-fields">
        <view v-if="m.areaId" class="data-line start">
          <text>配送片区</text>
          <text class="grow lines">{{ areaName(m.areaId) }}</text>
        </view>
        <view v-for="f in cfg.fields" :key="f.id" class="data-line start">
          <view class="field-label">
            {{ f.name }}
            <view v-if="f.internal" class="mini amber">内部可见</view>
          </view>
          <text class="grow lines">{{ m.profile[f.id] || '未填写' }}</text>
        </view>
        <view v-if="m.consent" class="data-line start">
          <view class="field-label">邀约许可</view>
          <view class="grow stack gap-8">
            <view v-for="c in cfg.channels" :key="c.id">
              <text>{{ c.name }} · {{ m.consent[c.id]?.allowed ? '已确认' : '暂无许可' }}</text>
              <view v-if="m.consent[c.id]?.evidence" class="mini lines">
                {{ m.consent[c.id].evidence }}
              </view>
            </view>
          </view>
        </view>
        <view v-if="m.consent" class="data-line">
          <text class="field-label">上次联系</text>
          <text class="grow">{{ m.last_contact || '暂无记录' }}</text>
        </view>
        <view class="data-line">
          <text class="field-label">最近更新</text>
          <text class="grow">{{ stamp(m.updated) }}</text>
        </view>
        <view v-if="can('member.archive')" class="actions">
          <button
            v-if="m.archived && can('member.delete')"
            class="link danger"
            @click="removing = !removing"
          >
            删除空档案
          </button>
          <button class="btn small" :disabled="s.saving" @click="archive">
            {{ m.archived ? '恢复会员' : '归档会员' }}
          </button>
        </view>
        <view v-if="removing" class="row space gap-8">
          <input v-model="typed" class="input grow" placeholder="输入完整会员编号" />
          <button class="btn risk" :disabled="typed !== m.code || s.saving" @click="remove">
            永久删除
          </button>
        </view>
      </view>
      <view v-else class="profile-fields">
        <view v-for="b in d.bills" :key="b.id" class="bill">
          <button class="full row between left gap-10" @click="toggle(b)">
            <view class="grow">
              <view class="row gap-8 wrap">
                <text class="bold">{{ b.label }}</text>
                <text v-if="b.reversed_by" class="pill gray">已冲正</text>
                <text v-if="b.ticket" class="mini">纸单 {{ b.ticket }}</text>
              </view>
              <view class="mini mt-6">{{ b.day }} · {{ b.operator }} · {{ b.number }}</view>
            </view>
            <text class="sub">{{ b.lines.length }} 项</text>
            <UiIcon name="caret-down" :size="15" />
          </button>
          <view v-if="exp === b.id" class="light mt-10 stack gap-10 sub">
            <view v-for="line in b.lines" :key="line.line" class="lines">
              <text class="bold">{{ line.label }}</text>
              · 可提 {{ line.before_qty }} → {{ line.after_qty }}{{ line.unit }}
              <view v-if="line.delivered" class="meta">
                实交 {{ line.actual_name }} {{ line.delivered }}{{ line.actual_unit }}
              </view>
            </view>
            <view v-if="b.linked || b.data.related" class="mini">
              关联 {{ b.linked || b.data.related }}
            </view>
            <view v-if="b.reason" class="meta lines">{{ b.reason }}</view>
            <view
              v-if="can('bill.reverse') && !b.reversed_by && !b.reverse_of && !m.archived"
              class="row gap-8"
            >
              <input
                v-model="reason"
                class="input grow"
                placeholder="如需冲正，请写原因"
                :maxlength="400"
              />
              <button class="btn risk" :disabled="s.saving || !reason" @click="reverse(b)">冲正</button>
            </view>
          </view>
        </view>
        <Empty v-if="!d.bills.length" icon="receipt" title="暂无库存记录" />
        <text v-if="d.bills.length >= 100" class="mini">显示最近 100 条库存记录</text>
      </view>
    </view>
    <view v-if="tab === 'stock' && receipts?.length" class="panel pad stack gap-12">
      <view class="row between wrap gap-8">
        <view class="section-heading">
          <UiIcon name="truck" />
          最近配送
        </view>
        <button v-if="d.receipts.length > 1" class="link" @click="expandedReceipts = !expandedReceipts">
          {{ expandedReceipts ? '收起' : '展开 ' + d.receipts.length + ' 笔' }}
        </button>
      </view>
      <view v-for="receipt in receipts" :key="receipt.id" class="delivery-log stack gap-8">
        <view class="row between wrap gap-8">
          <text class="meta">{{ stamp(receipt.finished) }} · {{ receipt.operator }}</text>
          <text v-if="receipt.state === s.me.workflow.delivery.reversed.id" class="pill red">
            已冲正，待核查
          </text>
        </view>
        <view v-for="p in receipt.stock" :key="p.sku" class="row between wrap gap-8 sub">
          <text class="bold lines">{{ p.name }}</text>
          <text class="numeric">
            实送 {{ p.delivered }}{{ p.unit }}
            <text v-if="p.after != null && receipt.state === s.me.workflow.delivery.done.id" class="green">
              · 当时余 {{ p.after }}{{ p.unit }}
            </text>
          </text>
        </view>
        <view v-if="receipt.other.length" class="log-extras stack gap-6">
          <text class="mini">其他货物 · 未扣库存</text>
          <view v-for="p in receipt.other" :key="p.id" class="row between wrap gap-8 sub">
            <text class="lines">{{ p.name }} {{ p.spec }}</text>
            <text class="numeric bold lines">实送 {{ p.delivered }}{{ p.unit }}</text>
          </view>
        </view>
      </view>
      <text v-if="!s.me.owner" class="mini">只显示本人派出或送达的近期配送。</text>
    </view>
    <view v-if="tab === 'stock' && cfg.fields.length" class="panel pad">
      <view class="row between">
        <text class="section-heading">服务记录</text>
        <button class="link" @click="tab = 'info'">
          全部资料
          <UiIcon name="caret-right" :size="14" />
        </button>
      </view>
      <view v-for="f in brief" :key="f.id" class="mt-10 row start gap-10 sub">
        <text class="muted no-shrink">{{ f.name }}</text>
        <text class="lines grow">{{ m.profile[f.id] || '未填写' }}</text>
      </view>
    </view>
    <view v-if="!m.archived && !s.desktop && (can('member.write') || can('bill.post'))" class="bar-actions">
      <button v-if="can('member.write')" class="btn" @click="edit">
        <UiIcon name="note-pencil" :size="18" />
        编辑资料
      </button>
      <button v-if="can('bill.post')" class="btn primary" @click="book">
        <UiIcon name="truck" tone="w" :size="20" />
        登记业务
      </button>
    </view>
  </view>
</template>
<style>
.profile {
  max-width: 950px;
  margin: 0 auto;
}
.profile-intro {
  padding: 22px 23px 20px;
}
.identity {
  min-width: 181px;
}
.copy-phone {
  justify-content: flex-start;
  font-size: 15px;
  gap: 7px;
  color: #245e50;
  letter-spacing: 0.25px;
}
.person-line {
  margin-top: 17px;
  gap: 9px 26px;
  font-size: 13px;
  color: #69796f;
}
.person-line text {
  color: #284236;
  margin-left: 6px;
}
.profile-data {
  padding: 5px 22px 0;
}
.refresh {
  padding: 10px 0 10px 7px;
}
.goods-grid {
  display: grid;
  grid-template-columns: 1.4fr 0.88fr 0.86fr 0.94fr;
  gap: 10px;
  align-items: center;
  padding: 13px 0;
  border-bottom: 1px solid #edf2ee;
  min-height: 68px;
}
.goods-head {
  font-size: 12px;
  color: #6a7e72;
  font-weight: 500;
  min-height: 42px;
}
.sku-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 35px;
  height: 35px;
  background: #eff6f0;
  border-radius: 10px;
  flex-shrink: 0;
}
.stock-foot {
  padding: 15px 0 17px;
}
.field-label {
  width: 115px;
  color: #6b7c71;
  font-size: 14px;
}
.profile-fields {
  padding: 0 0 17px;
}
.bill {
  padding: 17px 0;
  border-bottom: 1px solid #ebefec;
}
.bill:last-child {
  border: 0;
}
@media (max-width: 1200px) {
  .goods-grid .sku-icon {
    display: none;
  }
  .profile-data {
    padding: 5px 17px 0;
  }
}
.compact .goods-grid {
  grid-template-columns: 1.22fr 0.93fr 0.88fr;
}
.compact .profile-intro {
  padding: 17px;
}
.compact .profile-data {
  padding: 4px 15px 0;
}
.compact .field-label {
  width: 88px;
}
@media (max-width: 365px) {
  .compact .profile-data {
    padding: 4px 11px 0;
  }
  .compact .goods-grid {
    font-size: 14px;
    gap: 5px;
  }
  .compact .goods-grid .strong {
    font-size: 15px;
  }
  .profile-data .tabs.line button {
    font-size: 13px;
  }
}
.log-extras {
  background: #fcf6e9;
  color: #624b29;
  padding: 12px;
  border-radius: 11px;
}
.log-extras .mini {
  color: #786440;
}
.delivery-log + .delivery-log {
  border-top: 1px solid #e3ede6;
  padding-top: 12px;
}
.profile-intro {
  background: linear-gradient(145deg, #f5fbf7, #fff 54%);
}
.profile .copy-phone {
  margin-top: 4px;
  font-size: 16px;
}
.profile .goods-grid:not(.goods-head) .strong {
  font-size: 18px;
  font-weight: 650;
}
.profile .goods-grid:not(.goods-head) .green {
  background: #e8f5ec;
  color: #095941;
  padding: 3px 6px;
  border-radius: 7px;
  display: inline-block;
  overflow-wrap: anywhere;
  max-width: 100%;
}
.profile .goods-head {
  color: #486358;
}
.profile .stock-foot {
  padding: 14px 0;
}
@media (max-width: 365px) {
  .profile .goods-grid:not(.goods-head) .strong {
    font-size: 16px;
  }
}
</style>
