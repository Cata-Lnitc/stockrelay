<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue'
import {
  state as s,
  api,
  can,
  cfg,
  plus,
  today,
  qs,
  names,
  one,
  label,
  ok,
  error,
  execute,
  download,
  confirm,
  openMember,
  scrollTop,
  checkInbox
} from '../work'
import type { Row } from '../work'
import Day from './Day.vue'
import UiIcon from './Icon.vue'
import Empty from './Empty.vue'
import Choice from './Choice.vue'
import Visits from './Visits.vue'
import Pager from './Pager.vue'
const attendance = ref(false)
function showRoster(assigned: boolean) {
  attendance.value = false
  s.rosterTab = assigned
}
const date = computed({
  get: () => s.rosterDay,
  set: (v: string) => {
    s.rosterDay = v
  }
})
const data = ref<Row>({ items: [], counts: {}, tasks: [], total: 0, all: 0, page: 1, size: 40 })
const tabs = computed(() => [
  { id: '', name: '全部', count: data.value.all },
  ...(cfg.value.categories || []).map((cat: any) => ({ ...cat, count: data.value.counts[cat.id] || 0 }))
])
const tasks = computed(() => data.value.tasks as Row[])
const loaded = ref(false),
  busy = ref(false),
  selected = ref<Row | null>(null),
  result = ref<Row | null>(null),
  stateId = ref(''),
  draft = ref<Row>({})
const status = computed(() => (cfg.value.taskStates || []).filter((t: Row) => !t.open))
const channels = computed(() =>
  cfg.value.channels.filter((c: Row) => selected.value?.channels.includes(c.id))
)
const crew = computed(() =>
  s.me.staff
    .filter((p) => p.canReceive)
    .sort(
      (a, b) =>
        Number(selected.value?.owners.includes(b.id)) - Number(selected.value?.owners.includes(a.id))
    )
)
const taskMap = computed(() => Object.fromEntries(tasks.value.map((t) => [t.member, t])))
const count = computed(() => tasks.value.filter((r) => r.active).length)
let callId = 0
const nextNotice = ref<Row | null>(null)
async function checkSub() {
  // #ifdef MP-WEIXIN
  if (s.me.owner && !s.me.demo) nextNotice.value = (await api('/subscriptions')).next
  // #endif
}
onMounted(() => checkSub().catch(error))
function subscribe() {
  // #ifdef MP-WEIXIN
  const info = nextNotice.value
  if (!info || !s.me.owner || s.me.demo) return
  if (info.queued) {
    execute(async () => {
      if (!(await confirm('取消下次微信提醒？', '工作台内仍会保留每日提醒。', '确认取消'))) return
      await api('/subscriptions/cancel', { date: info.date })
      await checkSub()
      ok('已取消本次提醒')
    })
    return
  }
  // Call in the actual tap event, never from an idle timer.
  uni.requestSubscribeMessage({
    tmplIds: [info.template],
    success: (r: any) => {
      if (r[info.template] !== 'accept') {
        ok('未订阅，仍可查看站内提醒')
        return
      }
      execute(async () => {
        const code = await new Promise<string>((resolve, reject) =>
          uni.login({ provider: 'weixin', success: (r) => resolve(r.code), fail: reject })
        )
        await api('/subscriptions', { date: info.date, template: info.template, loginCode: code })
        await checkSub()
        ok('下次提醒已登记')
      })
    },
    fail: () => ok('微信未完成授权，站内提醒可用')
  })
  // #endif
}
async function load() {
  const seq = ++callId
  busy.value = true
  selected.value = null
  result.value = null
  try {
    const d = await api(
      '/roster?' +
        qs({
          day: date.value,
          filter: s.rosterFilter,
          sku: s.rosterSku,
          category: s.rosterCat,
          page: s.rosterPage
        })
    )
    if (seq === callId) {
      if (!d.items.length && s.rosterPage > 1) {
        s.rosterPage = 1
        return
      }
      data.value = d
      loaded.value = true
      if (s.me.owner) s.notice = !!d.notice && !d.notice.seen
    }
  } catch (e) {
    if (seq === callId) {
      error(e)
    }
  } finally {
    if (seq === callId) busy.value = false
  }
}
watch(() => [date.value, s.rosterPage, s.rosterCat, s.rosterFilter, s.rosterSku, s.refresh], load, {
  immediate: true
})
function page(n: number) {
  s.rosterPage = n
  scrollTop()
}
function filter(k: string) {
  s.rosterPage = 1
  s.rosterCat = k
}
function mark() {
  execute(async () => {
    await api('/roster/seen', {})
    await checkInbox()
    ok('提醒已阅')
  })
}
function start(row: Row) {
  const prev = taskMap.value[row.id]
  selected.value = row
  const active = crew.value.map((p) => p.id)
  const owner =
    prev && active.includes(prev.owner) ? prev.owner : row.owners.find((id: string) => active.includes(id))
  draft.value = {
    owner: owner || '',
    channel: row.channels.includes(prev?.channel) ? prev.channel : row.channels[0],
    event: prev?.event || '',
    instructions: prev?.instructions || ''
  }
}
function assign() {
  execute(async () => {
    const row = selected.value!,
      d = draft.value,
      prev = taskMap.value[row.id]
    if (busy.value) return
    if (!d.event.trim() || !d.channel || !d.owner) throw Error('请确认负责人、场次及联系渠道')
    if (
      !(await confirm(
        prev ? '更新已有分派？' : '确认分派？',
        date.value +
          ' · ' +
          d.event +
          '\n' +
          row.name +
          ' · ' +
          row.items
            .filter((line: Row) => line.focus)
            .map((line: Row) => line.productName)
            .join('、') +
          ' → ' +
          label(s.me.staff, d.owner) +
          '（' +
          label(cfg.value.channels, d.channel) +
          '）\n只会加入员工任务，不会直接联系会员。',
        '分派'
      ))
    )
      return
    await api('/roster/assign', {
      member: row.id,
      ...(s.rosterSku ? { sku: s.rosterSku } : {}),
      ...(s.rosterFilter ? { filter: s.rosterFilter } : {}),
      rev: row.rev,
      configRev: s.me.configRev,
      day: date.value,
      ...d,
      ...(prev ? { replace: prev.id, updated: prev.updated } : {})
    })
    await load()
    ok('已分派到本人任务')
  })
}
function beginResult(t: Row) {
  result.value = t
  stateId.value = ''
}
function finish() {
  execute(async () => {
    if (!stateId.value) throw Error('请选择处理结果')
    const st = one(status.value, stateId.value)
    if (
      !(await confirm(
        '记录处理结果',
        result.value!.name +
          ' · ' +
          st?.name +
          (st?.booksVisit ? '，将进入待核到场。' : '') +
          (st?.decline ? '，将撤回该渠道的联系许可。' : st?.contacted ? '，将更新最近联系日期。' : ''),
        '确认'
      ))
    )
      return
    await api('/roster/' + result.value!.id + '/finish', {
      state: stateId.value,
      updated: result.value!.updated
    })
    await load()
    ok(st?.booksVisit ? '已约，待核到场' : '结果已登记')
  })
}
function file(internal = false) {
  execute(async () => {
    const query = qs({
      day: date.value,
      category: s.rosterTab ? '' : s.rosterCat,
      filter: s.rosterTab ? '' : s.rosterFilter,
      sku: s.rosterTab ? '' : s.rosterSku,
      confirmed: s.rosterTab ? 1 : 0,
      review: internal ? 1 : 0
    })
    await download(
      '/roster/export?' + query,
      internal ? '内部核对-' + today() : s.rosterTab ? '有效分派-' + date.value : '可邀约名单-' + date.value
    )
  })
}
function filterFact(id: string) {
  s.rosterFilter = s.rosterFilter === id ? '' : id
  filter('')
}
</script>
<template>
  <view class="stack gap-16 roster-screen">
    <view class="panel pad stack gap-16">
      <view class="row between gap-12 wrap">
        <view class="row gap-8 wrap">
          <button class="chip" :class="{ active: date === today() }" @click="date = today()">今天</button>
          <button class="chip" :class="{ active: date === plus(today()) }" @click="date = plus(today())">
            明天
          </button>
          <view class="date-small"><Day v-model="date" label="场次日期" /></view>
        </view>
        <view class="row gap-8 wrap">
          <button v-if="!attendance" class="btn small" :disabled="busy" @click="load">
            <UiIcon name="arrows-clockwise" :size="16" />
            {{ busy ? '更新中' : '刷新' }}
          </button>
          <button
            v-if="!attendance && !s.rosterTab && can('roster.export')"
            class="btn small"
            :disabled="s.saving || busy"
            @click="file(true)"
          >
            导出核对表
          </button>
          <button
            v-if="!attendance && can('roster.export')"
            class="btn primary small"
            :disabled="s.saving || busy"
            @click="file()"
          >
            <UiIcon name="file-xls" tone="w" :size="16" />
            {{ s.rosterTab ? '导出有效分派' : '导出可邀约' }}
          </button>
        </view>
      </view>

      <view v-if="s.me.owner" class="row gap-8 between hint">
        <view class="row gap-8 grow">
          <UiIcon name="bell" :size="18" />
          <text>
            {{ s.notice ? '晚会名单待复核' : '每日 ' + cfg.at + ' 工作台内提醒' }} · 按当前资料生成
          </text>
        </view>
        <button v-if="s.notice" class="link" @click="mark">标为已阅</button>
      </view>
      <view v-if="nextNotice" class="row between gap-8 wrap">
        <text class="meta">下次提醒 {{ nextNotice.date }} {{ cfg.at }}</text>
        <button class="btn small" :disabled="s.saving" @click="subscribe">
          {{ nextNotice.queued ? '取消本次订阅' : '订阅一次微信提醒' }}
        </button>
      </view>
      <view class="tabs line">
        <button :class="{ active: !attendance && !s.rosterTab }" @click="showRoster(false)">
          候选复核 {{ data.all }}
        </button>
        <button :class="{ active: !attendance && s.rosterTab }" @click="showRoster(true)">
          场次分派 {{ count }}
        </button>
        <button v-if="can('roster.assign')" :class="{ active: attendance }" @click="attendance = true">
          到场核实
        </button>
      </view>
      <view v-if="!attendance && !s.rosterTab" class="row gap-10">
        <text class="sub">场次产品</text>
        <view class="grow">
          <Choice
            v-model="s.rosterSku"
            :items="cfg.watchedProducts"
            empty="全部产品"
            @change="filter('')"
          />
        </view>
      </view>
      <view v-if="!attendance && !s.rosterTab" class="row gap-8 wrap">
        <button
          v-for="f in cfg.reviewFilters"
          :key="f.id"
          class="filter-link"
          :class="{ on: s.rosterFilter === f.id }"
          @click="filterFact(f.id)"
        >
          {{ f.name }} {{ data.filters?.[f.id] || 0 }}
          <UiIcon v-if="s.rosterFilter === f.id" name="x" :size="14" />
        </button>
      </view>
      <view v-if="!attendance && !s.rosterTab" class="row gap-8 wrap">
        <button
          v-for="cat in tabs"
          :key="cat.id"
          class="chip"
          :class="{ active: s.rosterCat === cat.id }"
          @click="filter(cat.id)"
        >
          {{ cat.name }}
          <text class="count">{{ cat.count }}</text>
        </button>
      </view>
      <view v-if="!attendance && !s.rosterTab" class="mini">
        按当前产品和条件导出。核对表供内部查看，邀约表只含可联系会员，电话已脱敏。
      </view>
      <view v-else-if="!attendance" class="mini">
        分派按场次日期查看。资料、库存或许可发生变化后，需重新核对才能继续联系。
      </view>
    </view>
    <Visits v-if="attendance && can('roster.assign')" :day="date" />
    <view v-else-if="!loaded" class="panel pad meta">正在读取…</view>
    <template v-else-if="!attendance && !s.rosterTab">
      <view v-if="data.items.length" class="roster-grid">
        <view v-for="r in data.items" :key="r.id" class="panel pad roster-card">
          <view class="row between gap-10">
            <button class="grow row gap-10 start-name" @click="openMember(r.id)">
              <view class="avatar">{{ r.name.slice(0, 1) }}</view>
              <view class="grow">
                <text class="strong lines">{{ r.name }}</text>
                <view class="mini">{{ r.code }} · {{ names(r.owners) }}</view>
              </view>
            </button>
            <text class="pill" :class="{ gold: !r.assignable, gray: r.hold }">{{ r.categoryName }}</text>
          </view>
          <view class="stack gap-8 space grow">
            <view v-for="line in r.items" :key="line.sku" class="reason-line">{{ line.reason }}</view>
          </view>
          <view class="row gap-8 between space">
            <button class="link" @click="openMember(r.id)">
              查档案
              <UiIcon name="caret-right" :size="13" />
            </button>
            <button
              v-if="r.assignable && can('roster.assign') && date >= today()"
              class="btn small"
              :class="{ primary: !taskMap[r.id] }"
              :disabled="busy || s.saving"
              @click="start(r)"
            >
              {{ taskMap[r.id] ? (taskMap[r.id].active ? '调整分派' : '重新核验') : '安排邀约' }}
            </button>
            <text v-else class="mini">
              {{ r.hold || (!r.assignable ? '先核实，暂不分派' : today() > date ? '历史日期' : '待确认') }}
            </text>
          </view>
          <view v-if="selected?.id === r.id" class="light space stack gap-12">
            <view class="bold sub">{{ date }} · {{ r.name }}</view>
            <view v-if="taskMap[r.id]" class="hint">该会员当天已有分派。确认后将替换原任务。</view>
            <view class="field">
              <text>场次名称与时间</text>
              <input v-model="draft.event" class="input" :maxlength="60" placeholder="填写场次名称" />
            </view>
            <view class="field">
              <text>分派给</text>
              <Choice v-model="draft.owner" :items="crew" empty="选择员工" />
            </view>
            <view class="field">
              <text>许可渠道</text>
              <Choice v-model="draft.channel" :items="channels" />
            </view>
            <input
              v-model="draft.instructions"
              class="input"
              :maxlength="140"
              placeholder="给负责人的说明（选填）"
            />
            <view class="row gap-8">
              <button class="btn" @click="selected = null">取消</button>
              <button class="btn primary grow" :disabled="s.saving" @click="assign">确认分派</button>
            </view>
          </view>
        </view>
      </view>
      <Empty
        v-else
        class="panel"
        icon="users-three"
        title="该分类暂无会员"
        desc="核实存量或更新资料后，可以重新生成名单。"
      />
      <Pager :total="data.total" :page="data.page" :size="data.size" @go="page" />
    </template>
    <template v-else>
      <view v-if="tasks.length" class="roster-grid">
        <view v-for="t in tasks" :key="t.id" class="panel pad stack gap-12">
          <view class="row between gap-10">
            <text class="strong">{{ t.name }}</text>
            <text class="pill" :class="{ gold: !t.active }">{{ t.stateName }}</text>
          </view>
          <view class="bold sub">{{ t.day }} · {{ t.event }}</view>
          <view class="meta">
            {{ t.assignedBy + ' → ' + t.assigned }} ·
            {{ label(cfg.channels, t.channel) }}
          </view>
          <view v-if="t.phone" class="task-tel" user-select>{{ t.phone }}</view>
          <view v-if="t.products?.length" class="task-goods">
            <view v-for="p in t.products" :key="p.sku" class="row between gap-8">
              <text class="bold lines grow">{{ p.name }}</text>
              <text class="sub">{{ p.quantity ? '可提 ' + p.quantity + p.unit : '已取完' }}</text>
            </view>
          </view>
          <view v-if="t.instructions" class="light sub lines">{{ t.instructions }}</view>
          <view class="row between gap-8 wrap">
            <button class="link" @click="openMember(t.member)">
              查看档案
              <UiIcon name="caret-right" :size="14" />
            </button>
            <button v-if="t.canFinish && can('roster.assign')" class="btn small" @click="beginResult(t)">
              记录结果
            </button>
          </view>
          <view v-if="result?.id === t.id" class="stack gap-10">
            <Choice v-model="stateId" :items="status" empty="选择结果" />
            <view class="row end gap-8">
              <button class="btn small" @click="result = null">取消</button>
              <button class="btn primary small" :disabled="s.saving || !stateId" @click="finish">
                保存结果
              </button>
            </view>
          </view>
        </view>
      </view>
      <Empty
        v-else
        class="panel"
        icon="calendar-check"
        title="当天还未分派"
        desc="从候选复核里选择可邀约的会员。"
      />
    </template>
  </view>
</template>
<style>
.date-small {
  min-width: 152px;
  width: 168px;
}
.roster-card {
  display: flex;
  flex-direction: column;
}
.roster-card .start-name {
  min-width: 0;
  text-align: left;
  flex-shrink: 1;
}
.reason-line {
  font-size: 14px;
  color: #385849;
  border-left: 3px solid #b2cfbd;
  padding-left: 10px;
  line-height: 1.65;
}
.filter-link {
  font-size: 13px;
  min-height: 34px;
  display: flex;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 7px;
  background: #f1f5f1;
  color: #486359;
}
.filter-link.on {
  color: #10513f;
  background: #d8efdf;
  font-weight: 600;
}
.count {
  font-size: 12px;
  margin-left: 3px;
}
@media (max-width: 790px) {
  .date-small {
    width: 148px;
    min-width: 130px;
  }
  .roster-card .avatar {
    width: 39px;
    height: 39px;
  }
}
.roster-screen .reason-line {
  padding: 10px 12px;
  color: #315747;
  background: #f3f8f4;
  border-radius: 0 9px 9px 0;
  border-color: #88b9a3;
}
.roster-screen .filter-link {
  background: #eff5f0;
  padding: 7px 11px;
  border-radius: 9px;
}
.roster-screen .filter-link.on {
  color: #fff;
  background: #155b48;
}
.roster-screen .avatar {
  border-radius: 14px;
}
.roster-screen .count {
  font-weight: 650;
  font-size: 13px;
}
.roster-screen .tabs.line {
  gap: 16px;
}
@media (max-width: 365px) {
  .roster-screen .tabs.line {
    gap: 12px;
  }
  .roster-screen .tabs.line button {
    font-size: 13px;
  }
}
</style>
