<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { api, ok, error, execute, state as s, qs, uid, today, confirm, scrollTop } from '../work'
import type { Row } from '../work'
import Choice from './Choice.vue'
import Empty from './Empty.vue'
import FollowForm from './FollowForm.vue'
import Pager from './Pager.vue'
const props = defineProps<{ day: string }>()
const visit = s.me.workflow.visit
const items = ref<Row[]>([]),
  loading = ref(false),
  all = ref(true),
  page = ref(1),
  state = ref(''),
  filter = ref('')
const crew = computed(() => s.me.staff.filter((p) => p.canReceive))
const byStatus = computed(() =>
  Object.values(visit).map((v: any) => ({
    ...v,
    count: items.value.filter((t) => t.state === v.id).length
  }))
)
const filtered = computed(() =>
  items.value.filter(
    (r) =>
      (!state.value || r.state === state.value) &&
      (!filter.value.trim() || [r.code, r.name, r.event].some((v) => v.includes(filter.value.trim())))
  )
)
const per = 16
const visible = computed(() => filtered.value.slice((page.value - 1) * per, page.value * per))
let seq = 0
async function load() {
  const id = ++seq
  loading.value = true
  try {
    const r = await api('/visits?' + qs({ day: all.value ? '' : props.day }))
    if (id !== seq) return
    items.value = r.rows.map((t: Row) => ({
      ...t,
      stateName: byStatus.value.find((v) => v.id === t.state)?.name,
      choose: crew.value.find((p) => p.id === (t.owner || t.original))?.id || ''
    }))
    if ((page.value - 1) * per >= filtered.value.length) page.value = 1
  } catch (e) {
    if (id === seq) error(e)
  } finally {
    if (id === seq) loading.value = false
  }
}
function changePage(n: number) {
  page.value = n
  scrollTop()
}
watch([state, filter], () => (page.value = 1))
watch(
  () => props.day,
  () => {
    if (all.value) all.value = false
    else load()
  }
)
watch(
  all,
  () => {
    page.value = 1
    load()
  },
  { immediate: true }
)
function set(t: Row, target: string) {
  execute(async () => {
    const missed = target === visit.missed.id
    const current = t.state === visit.missed.id
    if (missed && !t.choose) throw Error('请指定跟进业务员')
    const title = missed
      ? current
        ? '更换跟进人？'
        : '场次已结束并核实未到？'
      : t.state === visit.pending.id
        ? '确认已到场？'
        : '更正为已到场？'
    const sub = missed
      ? '将交给 ' + crew.value.find((p) => p.id === t.choose)?.name + ' 跟进，不会自动联系会员。'
      : '如有未到跟进，将同步移出未到名单。'
    if (
      !(await confirm(
        title,
        t.name + ' · ' + t.day + ' ' + t.event + '\n' + sub,
        missed ? (current ? '重新分派' : '确认未到') : '已到场'
      ))
    )
      return
    await api('/visits/' + t.id, {
      state: target,
      rev: t.rev,
      requestId: uid(),
      ...(missed ? { owner: t.choose, ended: true } : {})
    })
    await load()
    ok(missed ? '已分派跟进' : '已登记到场')
  })
}
</script>
<template>
  <view class="stack gap-16">
    <view class="panel pad stack gap-12">
      <view class="row between wrap gap-8">
        <view class="row gap-8 wrap">
          <button class="chip" :class="{ active: all }" @click="all = true">跨场次</button>
          <button class="chip" :class="{ active: !all }" @click="all = false">{{ day }}</button>
        </view>
        <button class="link" @click="load">刷新到场</button>
      </view>
      <view class="meta">
        已约后等待核实。场次结束并核对签到后，才能标记未到。{{
          all ? '显示全部待办与近 30 天已处理记录。' : ''
        }}
      </view>
      <view class="row gap-8 wrap">
        <button class="chip" :class="{ active: !state }" @click="state = ''">
          全部 {{ items.length }}
        </button>
        <button
          v-for="v in byStatus"
          :key="v.id"
          class="chip"
          :class="{ active: state === v.id }"
          @click="state = v.id"
        >
          {{ v.name }} {{ v.count }}
        </button>
      </view>
      <input v-model="filter" class="input" placeholder="按姓名、编号或场次查找" :maxlength="60" />
    </view>
    <view v-if="loading" class="panel pad meta">核对到场名单…</view>
    <view v-else-if="visible.length" class="roster-grid">
      <view v-for="t in visible" :key="t.id" class="panel pad stack gap-12">
        <view class="row between gap-8 wrap">
          <text class="strong">{{ t.name }}</text>
          <text class="pill" :class="{ gold: t.state === visit.missed.id }">{{ t.stateName }}</text>
        </view>
        <view class="sub bold lines">{{ t.day }} · {{ t.event }}</view>
        <view class="meta">原邀约人 {{ t.assigned }}　{{ t.code }}</view>
        <view v-if="t.checkedBy" class="mini">
          {{ t.checkedBy }} 核实{{ t.responsible ? ' · ' + t.responsible + ' 跟进' : '' }}
        </view>
        <view v-if="t.note" class="light sub lines">{{ t.note }}</view>
        <view v-if="t.day > today()" class="hint">场次日期未到，暂不登记。</view>
        <template v-else>
          <view v-if="t.state !== visit.closed.id" class="row gap-8">
            <text class="sub">未到跟进人</text>
            <view class="grow">
              <Choice v-model="t.choose" :items="crew" label="未到跟进人" empty="请选择" />
            </view>
          </view>
          <view class="row gap-8 wrap">
            <button
              v-if="t.state !== visit.arrived.id"
              class="btn tint grow"
              :disabled="s.saving"
              @click="set(t, visit.arrived.id)"
            >
              {{ t.state === visit.pending.id ? '已到场' : '更正为已到' }}
            </button>
            <button
              v-if="t.state !== visit.closed.id"
              class="btn grow"
              :disabled="s.saving || !t.choose || (t.state === visit.missed.id && t.owner === t.choose)"
              @click="set(t, visit.missed.id)"
            >
              {{
                t.state === visit.missed.id
                  ? '更换跟进人'
                  : t.state === visit.arrived.id
                    ? '更正为未到'
                    : '确认未到'
              }}
            </button>
          </view>
          <FollowForm v-if="t.state === visit.missed.id" :key="t.rev" :entry="t" @saved="load" />
        </template>
      </view>
    </view>
    <Empty
      v-else
      class="panel"
      icon="calendar-check"
      title="暂无匹配的到场记录"
      desc="在场次分派中将邀约结果登记为已约，会员会进入待核到场。"
    />
    <Pager :page="page" :size="per" :total="filtered.length" @go="changePage" />
  </view>
</template>
