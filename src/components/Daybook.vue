<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { state as s, api, today, plus, can, stamp, execute, error, openMember, download } from '../work'
import UiIcon from './Icon.vue'
import Day from './Day.vue'
import Empty from './Empty.vue'
const r = ref<any>()
const metrics = computed(() =>
  r.value
    ? [
        { name: '涉及会员', value: r.value.totals.customers, unit: '人' },
        { name: '库存记录', value: r.value.totals.count, unit: '条' },
        { name: '交付品种', value: r.value.goods.filter((g: any) => g.quantity > 0).length, unit: '种' }
      ]
    : []
)
let seq = 0
async function load() {
  const n = ++seq
  try {
    const v = await api('/report?day=' + s.reportDay)
    if (n === seq && s.page === 'report') r.value = v
  } catch (e) {
    if (n === seq) {
      r.value = null
      error(e)
    }
  }
}
watch(() => [s.reportDay, s.refresh], load, { immediate: true })
function inventoryFile() {
  execute(() => download('/inventory/export', '本组存货-' + today()))
}
function file() {
  execute(() => download('/report/export?day=' + s.reportDay, '配送日报-' + s.reportDay))
}
</script>
<template>
  <view class="stack gap-16">
    <view class="row gap-10 between wrap">
      <view class="row gap-8">
        <button class="chip" :class="{ active: s.reportDay === today() }" @click="s.reportDay = today()">
          今天
        </button>
        <button
          class="chip"
          :class="{ active: s.reportDay === plus(today(), -1) }"
          @click="s.reportDay = plus(today(), -1)"
        >
          昨天
        </button>
        <view class="date-small"><Day v-model="s.reportDay" :end="today()" /></view>
      </view>
      <view class="row gap-8 wrap report-actions">
        <button
          v-if="can('inventory.export')"
          class="btn small"
          :disabled="s.saving"
          @click="inventoryFile"
        >
          <UiIcon name="file-xls" :size="17" />
          导出全组存货
        </button>
        <button class="btn small" @click="load">
          <UiIcon name="arrows-clockwise" :size="16" />
          刷新
        </button>
        <button v-if="can('report.export')" class="btn primary small" :disabled="s.saving" @click="file">
          <UiIcon name="file-xls" tone="w" :size="17" />
          导出日报
        </button>
      </view>
    </view>
    <template v-if="r && r.date === s.reportDay">
      <view class="panel summary-pane">
        <view class="stock-day">
          <view class="row gap-8">
            <UiIcon name="truck" tone="w" :size="20" />
            已完成配送任务
          </view>
          <view class="task-n">
            {{ r.deliveredTasks }}
            <text>单</text>
          </view>
          <view class="sub">{{ r.date }} · 按送达日统计</view>
        </view>
        <view class="mini-stats grow">
          <view v-for="item in metrics" :key="item.name">
            <view class="meta">{{ item.name }}</view>
            <view class="strong mt-6">{{ item.value }} {{ item.unit }}</view>
          </view>
        </view>
      </view>
      <view class="panel pad">
        <view class="section-heading">
          <UiIcon name="truck" />
          库存产品交付汇总
        </view>
        <view v-for="v in r.goods" :key="v.name" class="data-line">
          <text class="sub">{{ v.name }}</text>
          <text class="bold">{{ v.quantity }}</text>
        </view>
        <view v-if="!r.goods.length" class="meta space">当天还没有库存产品交付</view>
        <view v-else class="mini mt-10">包含任务配送和直接登记的实交数量，已扣除实物退回和冲正。</view>
      </view>
      <view v-if="r.otherDeliveries?.length" class="panel pad daily-other">
        <view class="section-heading">
          <UiIcon name="package" />
          其他货物实送
          <text class="pill">{{ r.otherDeliveries.length }} 单</text>
        </view>
        <view class="mini mt-6">按送达日记录实送情况，其他货物不扣会员库存。</view>
        <view v-for="d in r.otherDeliveries" :key="d.id" class="report-item stack gap-8">
          <view class="row between gap-8 wrap">
            <button class="row left gap-6" @click="openMember(d.member)">
              <text class="bold">{{ d.name }}</text>
              <UiIcon name="caret-right" :size="14" />
            </button>
            <text class="meta">{{ d.operator }} · {{ stamp(d.finished).slice(11) }}</text>
          </view>
          <view v-for="l in d.items" :key="l.id" class="row between wrap gap-8 sub">
            <text class="lines">{{ l.name }} {{ l.spec }}</text>
            <text class="bold">
              实送 {{ l.delivered }}{{ l.unit }}{{ l.remaining ? ' · 未送 ' + l.remaining + l.unit : '' }}
            </text>
          </view>
          <view v-if="d.outcome" class="meta lines">{{ d.outcome }}</view>
          <view v-if="d.reversed" class="alert">关联提取已冲正，其他货物请单独核实。</view>
        </view>
      </view>
      <view class="panel pad">
        <view class="section-heading">
          <UiIcon name="receipt" />
          库存变动明细
          <text class="mini">{{ r.date }}</text>
        </view>
        <view v-for="b in r.bills" :key="b.id" class="report-item">
          <view class="row gap-10 between start">
            <button class="row gap-6 left" @click="openMember(b.member)">
              <text class="bold">{{ b.name }}</text>
              <UiIcon name="caret-right" :size="14" />
            </button>
            <text class="pill gray">{{ b.label }}</text>
          </view>
          <view class="mini mt-6">
            {{ b.number }}{{ b.ticket ? ' · 纸单 ' + b.ticket : '' }} · {{ b.operator }}
            {{ stamp(b.created).slice(11) }}
          </view>
          <view v-for="(l, i) in b.lines" :key="i" class="sub mt-6">
            {{ l.product }} 可提 {{ l.delta > 0 ? '+' : '' }}{{ l.delta }}
            <text v-if="l.qty">　实交 {{ l.actual }} {{ l.qty }}{{ l.unit }}</text>
          </view>
        </view>
        <Empty
          v-if="!r.bills.length"
          :title="r.otherDeliveries?.length ? '当天没有库存变动' : '当天还没有库存变动'"
          icon="receipt"
        />
      </view>
    </template>
  </view>
</template>
<style>
.summary-pane {
  display: flex;
  gap: 24px;
  padding: 18px;
  align-items: stretch;
}
.stock-day {
  background: linear-gradient(128deg, #103f38, #18664e);
  border-radius: 12px;
  padding: 22px 25px;
  min-width: 250px;
  width: 32%;
  color: #dceee4;
  font-size: 14px;
}
.stock-day .task-n {
  font-size: 31px;
  font-weight: 650;
  color: white;
  margin: 10px 0;
  letter-spacing: 0.2px;
  overflow-wrap: anywhere;
}
.mini-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
  align-content: center;
  align-items: center;
}
.mini-stats .strong {
  font-size: 18px;
}
.report-item {
  padding: 18px 0;
  border-bottom: 1px solid #e4ece6;
}
.report-item:last-child {
  padding-bottom: 2px;
  border-bottom: 0;
}
@media (max-width: 790px) {
  .summary-pane {
    display: block;
    padding: 13px;
  }
  .stock-day {
    width: 100%;
    min-width: 0;
  }
  .mini-stats {
    margin: 19px 6px 8px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  .mini-stats .strong {
    font-size: 16px;
  }
}
.mini-stats > view {
  min-width: 0;
  overflow-wrap: anywhere;
  border-left: 2px solid #dceae1;
  padding-left: 11px;
}
.mini-stats > view:last-child {
  border-color: #dab775;
}
.daily-other .report-item .bold {
  color: #145c48;
}
.daily-other .report-item .sub {
  background: #faf7ee;
  padding: 8px 11px;
  border-radius: 9px;
}
.stock-day .task-n text {
  font-size: 16px;
  font-weight: 500;
}
.report-actions {
  margin-left: auto;
}
@media (max-width: 520px) {
  .report-actions {
    width: 100%;
    justify-content: flex-end;
    gap: 6px;
  }
  .report-actions .btn.small {
    padding: 0 9px;
    min-height: 38px;
    font-size: 13px;
  }
}
@media (max-width: 365px) {
  .mini-stats {
    gap: 13px 7px;
  }
  .mini-stats > view {
    padding-left: 8px;
  }
  .mini-stats .strong {
    font-size: 15px;
  }
}
</style>
