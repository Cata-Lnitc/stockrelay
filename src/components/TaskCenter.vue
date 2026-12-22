<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue'
import {
  state as s,
  api,
  can,
  areaName,
  cfg,
  confirm,
  copyText,
  error,
  execute,
  label,
  ok,
  openMember,
  plus,
  qs,
  scrollTop,
  showDelivery,
  stamp,
  today
} from '../work'
import type { Row } from '../work'
import UiIcon from './Icon.vue'
import Empty from './Empty.vue'
import FollowForm from './FollowForm.vue'
import Day from './Day.vue'
import Pager from './Pager.vue'
const data = ref<Row>({ invitations: [], deliveries: [], follow: [], rows: [], subscription: null })
const busy = ref(false),
  loaded = ref(false),
  page = ref(1),
  search = ref(''),
  status = ref(''),
  focusId = ref('')
const rules = s.me.workflow
const topics = rules.channels
const delivery = rules.delivery
const visit = rules.visit
const statusLabels = Object.fromEntries((Object.values(delivery) as Row[]).map((t) => [t.id, t.name]))
const typeLabels = Object.fromEntries((Object.values(topics) as Row[]).map((t) => [t.id, t.name]))
const noticeStatus: Record<string, string> = {
  local: '仅站内',
  queued: '微信待提交',
  claimed: '微信提交中',
  accepted: '微信已受理',
  unconfirmed: '微信未确认'
}
const pending = computed(() => s.taskMode === 'pending')
const inBox = computed(() => s.taskMode === 'notices')
const history = computed(() => s.taskMode === 'done')
const outgoing = computed(() => s.taskMode === 'issued')
const types = computed(() => [
  { id: 'pending', name: '未处理' },
  ...(can('delivery.assign') ? [{ id: 'issued', name: s.me.owner ? '团队派单' : '我派出的' }] : []),
  { id: 'done', name: '已处理' },
  { id: 'notices', name: '提醒' }
])
function deliveryCard(t: Row) {
  const report = !!(t.actual?.length || t.actual_extras?.length) && t.state !== delivery.cancel.id
  const other = (report ? t.actual_extras : t.extras) || []
  return {
    ...t,
    topic: topics.delivery.id,
    status: statusLabels[t.state],
    overdue: t.day < today() && t.pending,
    dateNote:
      t.day < today() && t.pending
        ? '逾期'
        : t.day === today()
          ? '今天'
          : t.day === plus(today())
            ? '明天'
            : '',
    place: [areaName(t.area_id), t.address].filter(Boolean).join(' · '),
    goods: report
      ? t.actual.map((p: Row) => ({
          ...p,
          text:
            '实送 ' +
            p.delivered +
            p.unit +
            (p.remaining ? ' · 未送 ' + p.remaining + p.unit : '') +
            (t.state === delivery.reversed.id
              ? ' · 本单已冲正'
              : p.after == null
                ? ' · 库存未核'
                : ' · 送后余 ' + p.after + p.unit)
        }))
      : t.lines.map((p: Row) => ({ ...p, text: p.qty + p.unit })),
    other: other.map((p: Row) => ({
      ...p,
      text: report
        ? '实送 ' + p.delivered + p.unit + (p.remaining ? ' · 未送 ' + p.remaining + p.unit : '')
        : p.qty + p.unit
    })),
    continuation: t.remainder
      ? '续送 ' + t.remainder_day + ' · ' + (statusLabels[t.remainder_state] || '请查新单')
      : '',
    completed: report,
    stamp: stamp(t.updated)
  }
}
const lists = computed(() => {
  const invites = data.value.invitations
    .map((t: Row) => ({ ...t, topic: topics.invite.id }))
    .sort((a: Row, b: Row) => a.day.localeCompare(b.day))
  const dispatches = data.value.deliveries.map(deliveryCard) as Row[]
  const follows = data.value.follow.map((t: Row) => ({
    ...t,
    topic: topics.follow.id,
    stamp: stamp(t.finishedAt || t.verifiedAt)
  })) as Row[]
  return {
    invites,
    dispatches: dispatches.filter((r) => r.pending && r.mine),
    follows: follows.filter((r) => r.state === visit.missed.id),
    sent: dispatches
      .filter((r) => r.sent || s.me.owner)
      .sort((a, b) => String(b.updated).localeCompare(String(a.updated))),
    done: [
      ...dispatches.filter((r) => !r.pending && r.mine),
      ...follows.filter((t) => t.state === visit.closed.id)
    ].sort((a, b) => b.stamp.localeCompare(a.stamp))
  }
})
const groups = computed(() =>
  [
    {
      ...topics.invite,
      icon: 'phone',
      rows: lists.value.invites,
      empty: '当天没有待联系任务',
      description: '可切换日期查看其他任务。'
    },
    ...(can('delivery.assign')
      ? [
          {
            ...topics.delivery,
            icon: 'truck',
            rows: lists.value.dispatches,
            empty: '暂无待派送的客户',
            description: '收到配送任务后，可逐项确认实送数量。'
          }
        ]
      : []),
    {
      ...topics.follow,
      icon: 'users-three',
      rows: lists.value.follows,
      empty: '暂无已约未到的客户',
      description: '组长核实未到并分派后，跟进任务会在这里显示。'
    }
  ].map((g) => ({ ...g, count: g.rows.length }))
)
const group = computed(
  () =>
    groups.value.find((g) => g.id === s.taskGroup) || groups.value.find((g) => g.count) || groups.value[0]
)
const total = computed(() => groups.value.reduce((n, g) => n + g.count, 0))
function noticeSchedule(job: Row) {
  const goods =
    job.topic === topics.delivery.id
      ? [...job.lines, ...(job.extras || [])]
          .map((p: Row) => [p.name, p.spec, p.qty + p.unit].filter(Boolean).join(' '))
          .join('、')
      : ''
  return [job.day, job.event || job.slot, goods].filter(Boolean).join(' · ')
}
const notices = computed(() => {
  const jobs = new Map<string, Row>(
    groups.value.flatMap((g) => g.rows.map((t: Row) => [g.id + '/' + t.id, t] as [string, Row]))
  )
  return data.value.rows
    .filter((r: Row) => jobs.has(r.kind + '/' + r.target))
    .map((r: Row) => ({
      ...r,
      name: jobs.get(r.kind + '/' + r.target)?.name,
      schedule: noticeSchedule(jobs.get(r.kind + '/' + r.target)!),
      topicName: typeLabels[r.kind],
      deliveryStatus: noticeStatus[r.status] || '站内提醒',
      stamp: stamp(r.created)
    })) as Row[]
})
const unread = computed(() => notices.value.filter((r) => !r.seen))
const sentStates = computed(() =>
  (Object.values(delivery) as Row[])
    .map((item) => ({
      id: item.id,
      name: item.name,
      count: lists.value.sent.filter((r) => r.state === item.id).length
    }))
    .filter((item) => item.count || status.value === item.id)
)
const visible = computed(() => {
  const all: Row[] = inBox.value
    ? notices.value
    : outgoing.value
      ? lists.value.sent
      : history.value
        ? lists.value.done
        : group.value.rows
  const q = search.value.trim().toLowerCase()
  return all.filter(
    (r) =>
      (!pending.value || !focusId.value || r.id === focusId.value) &&
      (!outgoing.value || !status.value || r.state === status.value) &&
      (inBox.value || !s.taskDay || r.day === s.taskDay) &&
      (!q ||
        [
          r.name,
          r.code,
          r.event,
          r.place,
          r.assigned,
          r.issued,
          r.phone,
          r.slot,
          r.outcome,
          r.instructions,
          ...(r.goods || []).map((p: Row) => p.name),
          ...(r.other || []).flatMap((p: Row) => [p.name, p.spec])
        ].some((v) => v && v.toLowerCase().includes(q)))
  )
})
const per = 12
const cards = computed(() => visible.value.slice((page.value - 1) * per, page.value * per))
let serial = 0
async function load() {
  const n = ++serial
  busy.value = true
  try {
    const r = await api('/work')
    if (n !== serial || s.page !== 'tasks') return
    data.value = r
    if (focusId.value && !group.value.rows.some((t: Row) => t.id === focusId.value)) {
      focusId.value = ''
      ok('任务已更新，已返回待办列表')
    }
    loaded.value = true
    s.taskStamp = r.taskStamp
    s.taskUnread = unread.value.length
    if ((page.value - 1) * per >= visible.value.length) page.value = 1
  } catch (e) {
    if (n === serial) {
      loaded.value = false
      s.taskStamp = ''
      error(e)
    }
  } finally {
    if (n === serial) busy.value = false
  }
}
watch(
  () => s.refresh,
  () => {
    if (!busy.value) load()
  },
  { immediate: true }
)
watch(
  () => [s.taskGroup, s.taskMode, s.taskDay, search.value, status.value],
  () => {
    page.value = 1
  }
)
onUnmounted(() => serial++)
function changePage(n: number) {
  page.value = n
  scrollTop()
}
function mode(key: string) {
  focusId.value = ''
  status.value = ''
  s.taskMode = key
  search.value = ''
  s.taskDay = ''
  s.error = ''
  page.value = 1
}
function choose(id: string) {
  focusId.value = ''
  s.taskGroup = id
  search.value = ''
  s.taskDay = ''
  page.value = 1
}
function verify(t: Row) {
  execute(async () => {
    const r = await api('/tasks?' + qs({ day: t.day }))
    const current = r.tasks.find((j: Row) => j.id === t.id && j.updated === t.updated)
    if (!current) {
      await load()
      throw Error('任务已变更，请重新核实')
    }
    await copyText(current.phone)
  })
}
async function seen(list: Row[]) {
  if (!list.length) return
  await api('/work/seen', { ids: list.map((t) => t.id) })
  await load()
}
function readAll() {
  execute(() => seen(unread.value))
}
function openNotice(n: Row) {
  execute(async () => {
    await seen([n])
    const g = groups.value.find((g) => g.id === n.kind)
    const job = g?.rows.find((r: Row) => r.id === n.target)
    if (!job) throw Error('任务已处理或变更，请查看最新待办')
    mode('pending')
    choose(n.kind)
    focusId.value = job.id
    scrollTop()
  })
}
function subscribe() {
  // #ifdef MP-WEIXIN
  const info = data.value.subscription
  if (!info || s.me.demo || s.saving) return
  if (info.queued) {
    execute(async () => {
      if (!(await confirm('取消本次微信订阅？', '站内待办和提醒继续保留。', '确认取消'))) return
      await api('/work/unsubscribe', {})
      await load()
      ok('已取消订阅')
    })
    return
  }
  uni.requestSubscribeMessage({
    tmplIds: [info.template],
    success: (r: any) => {
      if (r[info.template] !== 'accept') {
        ok('未订阅，站内提醒仍可用')
        return
      }
      execute(async () => {
        const loginCode = await new Promise<string>((resolve, reject) =>
          uni.login({ provider: 'weixin', success: (r) => resolve(r.code), fail: reject })
        )
        await api('/work/subscribe', { template: info.template, loginCode })
        await load()
        ok('已订阅下一条任务通知')
      })
    },
    fail: () => ok('微信未授权，请查看站内提醒')
  })
  // #endif
}
</script>
<template>
  <view class="stack gap-16 work-center">
    <view class="panel pad stack gap-16 task-head">
      <view class="row between gap-10 wrap">
        <view class="row gap-8 grow">
          <text class="strong lines">{{ s.me.name }}的任务</text>
          <button class="round-btn task-refresh" aria-label="刷新任务" :disabled="busy" @click="load">
            <UiIcon name="arrows-clockwise" :size="17" />
          </button>
        </view>
        <button v-if="can('delivery.assign')" class="btn primary small" @click="showDelivery('new')">
          <UiIcon name="truck" tone="w" :size="18" />
          安排配送
        </button>
      </view>
      <view class="task-modes row">
        <button v-for="m in types" :key="m.id" :class="{ on: s.taskMode === m.id }" @click="mode(m.id)">
          {{ m.name }}
          <text v-if="m.id === 'notices' && unread.length" class="task-unread">{{ unread.length }}</text>
        </button>
      </view>
      <template v-if="pending">
        <view class="task-segments">
          <button
            v-for="g in groups"
            :key="g.id"
            class="segment"
            :class="{ chosen: g.id === group.id }"
            @click="choose(g.id)"
          >
            <view class="row between">
              <UiIcon :name="g.icon" :size="19" />
              <text class="segment-count numeric">{{ g.count }}</text>
            </view>
            <text>{{ g.name }}</text>
          </button>
        </view>
        <view class="mini">
          共 {{ total }} 项待办 ·
          {{
            group.id === topics.invite.id
              ? '仅显示分给你的有效任务，联系结果请反馈组长。'
              : group.id === topics.follow.id
                ? '仅列已核实未到且分给你的客户。'
                : '含逾期未送单，送达时请核对可提库存。'
          }}
        </view>
      </template>
      <view v-else-if="outgoing" class="stack gap-8">
        <view class="row gap-6 wrap" v-if="sentStates.length">
          <button class="chip state-filter" :class="{ active: !status }" @click="status = ''">
            全部状态 {{ lists.sent.length }}
          </button>
          <button
            v-for="item in sentStates"
            :key="item.id"
            class="chip state-filter"
            :class="{ active: status === item.id }"
            @click="status = status === item.id ? '' : item.id"
          >
            {{ item.name }} {{ item.count }}
          </button>
        </view>
        <view class="mini">{{ s.me.owner ? '本组' : '由我发起的' }}近期派单 · 按最后更新排序</view>
      </view>
      <view v-else-if="history" class="meta">
        我接收的近期配送记录和近 30 天的未到跟进结果。邀约结果由组长登记。
      </view>
      <view v-if="pending && focusId" class="hint row between gap-8">
        <text>正在查看这条提醒的任务</text>
        <button class="link" @click="choose(group.id)">查看全部</button>
      </view>
      <template v-else-if="!inBox">
        <view class="task-days row gap-8 wrap">
          <button class="chip" :class="{ active: !s.taskDay }" @click="s.taskDay = ''">全部</button>
          <button class="chip" :class="{ active: s.taskDay === today() }" @click="s.taskDay = today()">
            今天
          </button>
          <button
            class="chip"
            :class="{ active: s.taskDay === plus(today()) }"
            @click="s.taskDay = plus(today())"
          >
            明天
          </button>
          <view class="task-day grow"><Day v-model="s.taskDay" label="任务日期" /></view>
        </view>
        <view v-if="search || outgoing || history || visible.length > 3" class="search">
          <UiIcon name="magnifying-glass" tone="m" :size="17" />
          <input v-model="search" :maxlength="70" placeholder="会员、地址、货物或接单人" />
          <button v-if="search" aria-label="清空任务搜索" @click="search = ''">
            <UiIcon name="x" tone="m" :size="16" />
          </button>
        </view>
      </template>
      <template v-else>
        <view class="row gap-8 between">
          <text class="bold">未读 {{ unread.length }} 条</text>
          <button class="link" :disabled="!unread.length || s.saving" @click="readAll">全部已读</button>
        </view>
        <view class="hint stack gap-10">
          <view class="row gap-8">
            <UiIcon name="bell" :size="18" />
            任务提醒
          </view>
          <view>指派或调整后同步到这里，完成或转派后自动移除。</view>
          <!-- #ifdef H5 || APP-PLUS -->
          <view>
            {{
              s.me.demo ? '体验版仅在工作台内提醒，返回页面会自动同步。' : '微信订阅请在正式小程序内操作。'
            }}
          </view>
          <!-- #endif -->
          <!-- #ifdef MP-WEIXIN -->
          <template v-if="data.subscription">
            <view>订阅只对下一条新任务有效。微信仅提示有任务，不展示会员资料。</view>
            <button class="btn small" :disabled="s.saving" @click="subscribe">
              {{ data.subscription.queued ? '取消本次微信订阅' : '订阅下一条微信提醒' }}
            </button>
          </template>
          <view v-else>未接入微信订阅，站内提醒可用。</view>
          <!-- #endif -->
        </view>
      </template>
    </view>
    <view v-if="!loaded" class="panel pad meta">{{ busy ? '正在核对任务…' : '任务加载失败，请刷新' }}</view>
    <template v-else-if="inBox">
      <button
        v-for="r in cards"
        :key="r.id"
        class="panel pad notice-task row gap-12"
        @click="openNotice(r)"
      >
        <UiIcon :name="r.seen ? 'envelope-open' : 'bell'" :size="21" />
        <view class="grow">
          <view class="row wrap gap-8">
            <text class="bold">{{ r.topicName }} · {{ r.name }}</text>
            <text v-if="!r.seen" class="pill gold">未读</text>
          </view>
          <view class="sub mt-6 lines">{{ r.schedule }}</view>
          <view class="meta mt-6">{{ r.stamp }} · {{ r.deliveryStatus }}</view>
        </view>
        <UiIcon name="caret-right" tone="m" :size="17" />
      </button>
      <Empty v-if="!cards.length" class="panel" icon="bell" title="暂无任务提醒" />
    </template>
    <view v-else-if="cards.length" class="roster-grid task-list">
      <view v-for="t in cards" :key="t.id" class="panel pad stack gap-12">
        <view class="row between wrap gap-8">
          <view class="row gap-8 wrap">
            <text class="big lines">{{ t.name }}</text>
            <text class="mini">{{ t.code }}</text>
          </view>
          <text
            v-if="t.topic === topics.delivery.id"
            class="pill"
            :class="{ gold: t.pending, red: t.needsOwner || t.state === delivery.reversed.id }"
          >
            {{ t.needsOwner && t.pending ? '待转派' : t.status }}
          </text>
          <text v-else class="pill">
            {{ t.state === visit.closed.id ? visit.closed.name : typeLabels[t.topic] }}
          </text>
        </view>
        <template v-if="t.topic === topics.invite.id">
          <view class="bold sub lines">{{ t.day }} · {{ t.event }}</view>
          <view class="meta">{{ t.assignedBy }} 分派 · {{ label(cfg.channels, t.channel) }}</view>
          <view class="task-tel" user-select>{{ t.phone }}</view>
          <view class="task-goods">
            <view v-for="p in t.products" :key="p.sku" class="row between gap-8">
              <text class="bold lines grow">{{ p.name }}</text>
              <text>{{ p.quantity ? '可提 ' + p.quantity + p.unit : '已取完' }}</text>
            </view>
          </view>
          <view v-if="t.instructions" class="light sub lines">{{ t.instructions }}</view>
          <view class="row between gap-8 wrap">
            <button class="link" @click="openMember(t.member)">查看档案</button>
            <button class="btn small" @click="verify(t)">复核并复制电话</button>
          </view>
        </template>
        <template v-else-if="t.topic === topics.delivery.id">
          <view class="row gap-8 wrap dispatch-time">
            <text v-if="t.dateNote" class="pill" :class="{ red: t.overdue }">{{ t.dateNote }}</text>
            <text class="bold sub lines">{{ t.day }} {{ t.slot }}</text>
            <text class="meta lines">
              {{ t.issued }} 派给 {{ t.mine ? '我' : t.assigned }}{{ t.parent ? ' · 余量续送' : '' }}
            </text>
          </view>
          <text v-if="t.phone" class="task-tel" user-select>{{ t.phone }}</text>
          <view v-if="t.place" class="row gap-8">
            <UiIcon name="map-pin" :size="18" />
            <text class="sub lines grow" user-select>{{ t.place }}</text>
          </view>
          <view v-if="t.goods.length" class="task-goods">
            <view v-if="t.other.length" class="mini bold green">库存产品</view>
            <view v-for="p in t.goods" :key="p.sku" class="row between gap-8 wrap">
              <text class="bold lines">{{ p.name }}</text>
              <text>{{ p.text }}</text>
            </view>
          </view>
          <view v-if="t.other.length" class="task-goods other-list">
            <view class="row between wrap gap-6">
              <text class="sub bold">其他货物</text>
              <text class="mini">只记实送 · 不扣库存</text>
            </view>
            <view v-for="p in t.other" :key="p.id" class="row between gap-8 wrap">
              <view class="lines">
                <text class="bold">{{ p.name }}</text>
                <text v-if="p.spec" class="mini">　{{ p.spec }}</text>
              </view>
              <text class="numeric">{{ p.text }}</text>
            </view>
            <view v-if="t.state === delivery.reversed.id" class="mini">
              库存提取已冲正，其他货物请单独核实。
            </view>
          </view>
          <view v-if="t.instructions" class="sub lines">{{ t.instructions }}</view>
          <view v-if="t.outcome" class="meta lines">{{ t.outcome }}</view>
          <view v-if="!t.pending" class="mini">
            {{ t.stamp }} {{ t.number }}
            <view v-if="t.continuation" class="mt-6">{{ t.continuation }}</view>
          </view>
          <button
            v-if="t.completed && can('member.read')"
            class="btn tint full"
            @click="openMember(t.member, 'tasks')"
          >
            <UiIcon name="package" :size="18" />
            查看会员库存
          </button>
          <view v-if="t.pending" class="row gap-8 wrap">
            <button class="btn" @click="showDelivery('edit', t.id)">调整或转派</button>
            <button v-if="t.canComplete" class="btn primary grow" @click="showDelivery('receive', t.id)">
              核对送达
            </button>
          </view>
        </template>
        <template v-else-if="t.topic === topics.follow.id">
          <view class="bold sub lines">{{ t.day }} · {{ t.event }}</view>
          <view class="meta">{{ t.checkedBy }} 核实 · {{ t.responsible }} 跟进</view>
          <text v-if="t.products.length" class="sub lines">{{ t.products.join('、') }}</text>
          <FollowForm v-if="t.state === visit.missed.id" :key="t.rev" :entry="t" @saved="load" />
          <view v-else class="light sub lines">
            {{ t.note }}
            <view class="mini mt-6">{{ t.stamp }}</view>
          </view>
        </template>
      </view>
    </view>
    <Empty
      v-else
      class="panel"
      :icon="pending ? group.icon : 'calendar-check'"
      :title="
        search || status || (s.taskDay && !pending)
          ? '没有匹配的任务'
          : pending
            ? group.empty
            : outgoing
              ? '暂无派单记录'
              : '暂无已处理记录'
      "
      :desc="pending ? group.description : '可调整日期或清空检索条件。'"
    />
    <Pager :total="visible.length" :page="page" :size="per" @go="changePage" />
  </view>
</template>
<style>
.work-center {
  width: 100%;
  max-width: 980px;
  margin: 0 auto;
}
.task-refresh.round-btn {
  width: 32px;
  height: 32px;
}
.task-modes {
  border-bottom: 1px solid #e0e8e3;
  gap: 20px;
}
.task-modes button {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 14px;
  font-weight: 500;
  color: #647670;
  padding: 0 0 12px;
}
.task-modes button.on {
  color: #125b4c;
  font-weight: 700;
}
.task-modes .on:after {
  content: '';
  display: block;
  border: none;
  border-radius: 4px;
  position: absolute;
  height: 3px;
  bottom: -1px;
  left: 0;
  right: 0;
  top: auto;
  background: #19705b;
  transform: none;
  width: auto;
}
.task-unread {
  background: #b54430;
  color: white;
  font-size: 11px;
  min-width: 16px;
  line-height: 16px;
  padding: 0 4px;
  border-radius: 20px;
}
.work-center .other-list {
  background: #fcf6e9;
  color: #624b29;
  border: 1px solid #eee2cc;
}
.work-center .other-list .mini {
  color: #786440;
}
.task-list .task-goods {
  overflow-wrap: anywhere;
}
.task-segments {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.task-segments .segment {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: stretch;
  background: #f6f8f6;
  border: 1px solid #e1ebe5;
  border-radius: 12px;
  padding: 12px 14px;
  color: #4f685f;
  text-align: left;
  font-size: 14px;
  font-weight: 550;
}
.task-segments .chosen {
  border-color: #27806a;
  color: #125f4d;
  background: #e6f4ee;
}
.segment-count {
  font-size: 23px;
  font-weight: 700;
  line-height: 1.1;
}
.task-days .task-day {
  min-width: 140px;
  max-width: 172px;
}
.task-days .date-box {
  min-height: 34px;
}
.task-days .date-in,
.task-days .pick-text {
  height: 34px;
  font-size: 13px;
  line-height: 34px;
}
.work-center .notice-task {
  text-align: left;
  justify-content: flex-start;
}
@media (max-width: 600px) {
  .task-modes {
    gap: 0;
    justify-content: space-between;
  }
  .task-modes button {
    font-size: 13px;
  }
  .task-segments {
    gap: 7px;
  }
  .task-segments .segment {
    padding: 10px;
    font-size: 13px;
  }
  .task-days.row {
    gap: 5px;
  }
  .task-days .chip {
    padding: 6px 9px;
    font-size: 13px;
  }
  .task-days .task-day {
    min-width: 126px;
  }
  .task-days .date-box .date-in {
    padding: 0 4px;
  }
  .task-days .date-box > .ico {
    margin-left: 6px;
  }
}
.work-center .task-head {
  background: linear-gradient(160deg, #fff, #fbfdfb);
}
.work-center .task-head .strong {
  font-size: 18px;
}
.task-head .task-modes button {
  min-height: 38px;
  padding: 4px 0 10px;
}
.task-head .task-modes button.on {
  color: #115b49;
}
.work-center .state-filter {
  font-size: 13px;
  padding: 6px 10px;
  min-height: 35px;
}
.task-head .segment.chosen {
  box-shadow: inset 0 0 0 0.5px #27806a;
  background: #e7f5ec;
}
.task-head .task-refresh {
  min-height: 36px;
  height: 36px;
  width: 36px;
  border-radius: 10px;
}
.task-head .task-refresh[disabled] {
  opacity: 0.6;
}
.task-list .task-goods {
  font-size: 15px;
}
.task-list .task-goods .bold {
  font-weight: 600;
}
.task-list .other-list .sub {
  color: #7a5928;
}
.task-list .dispatch-time .meta {
  font-size: 13px;
}
.task-list .other-list .numeric {
  overflow-wrap: anywhere;
}
@media (max-width: 600px) {
  .work-center .task-head {
    gap: 11px;
    padding: 15px;
  }
  .work-center .task-list .panel {
    gap: 10px;
    padding: 16px;
  }
  .work-center .task-list .task-goods {
    padding: 10px 12px;
    gap: 6px;
  }
  .task-head .task-segments .segment {
    gap: 5px;
    padding: 10px;
  }
  .task-head .task-segments .segment-count {
    font-size: 21px;
  }
}
@media (max-width: 365px) {
  .work-center .task-head,
  .work-center .task-list .panel {
    padding: 13px;
  }
  .work-center .task-head .strong {
    font-size: 16px;
  }
  .task-head .task-segments .segment {
    padding: 9px 8px;
  }
  .work-center .state-filter {
    font-size: 12px;
    padding: 5px 8px;
  }
}
</style>
