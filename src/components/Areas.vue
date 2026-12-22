<script setup lang="ts">
import { ref, computed } from 'vue'
import { state as s, api, copy, execute, ok, confirm, uid, refreshUser } from '../work'
import type { Row } from '../work'
import UiIcon from './Icon.vue'
const rows = ref<Row[]>([]),
  rev = ref(0)
const changed = computed(
  () =>
    JSON.stringify(clean()) !==
    JSON.stringify(s.me.areas.map(({ id, name, active }) => ({ id, name, active })))
)
function reset() {
  rev.value = s.me.areaRev
  rows.value = copy(s.me.areas).map((a) => ({ ...a, key: a.id }))
}
function clean() {
  return rows.value.map((a) => ({ id: a.id || undefined, name: a.name.trim(), active: a.active }))
}
function add() {
  rows.value.push({ key: uid(), name: '', active: true })
}
async function remove(i: number) {
  const a = rows.value[i]
  if (
    !a.id ||
    (await confirm(
      '删除片区？',
      '已被使用的片区会改为停用，原有会员地址会保留。保存后生效。',
      '移除',
      true
    ))
  )
    rows.value.splice(i, 1)
}
function save() {
  execute(async () => {
    const areas = clean()
    if (areas.some((a) => !a.name)) throw Error('请输入片区名称')
    const r = await api('/areas', { rev: rev.value, areas })
    s.me.areas = r.areas
    s.me.areaRev = r.areaRev
    s.areaFilter = ''
    reset()
    ok(r.retired.length ? '已使用的片区改为停用' : '片区已保存')
  })
}
function refresh() {
  execute(async () => {
    if (changed.value && !(await confirm('重新加载？', '将放弃本页未保存的修改。', '重新加载'))) return
    await refreshUser()
    reset()
  })
}
reset()
</script>
<template>
  <view class="panel pad stack gap-16">
    <view class="row between">
      <view class="section-heading">
        <UiIcon name="map-pin" />
        配送片区
      </view>
      <button class="link" @click="refresh">重新加载</button>
    </view>
    <view class="hint">改名会同步到原会员。停用后不能再选，原地址仍可检索。删除只会移除未使用的片区。</view>
    <view v-for="(a, i) in rows" :key="a.key" class="area-edit">
      <input v-model="a.name" class="input grow" :maxlength="60" placeholder="输入片区名称" />
      <button class="btn small" :class="{ tint: !a.active }" @click="a.active = !a.active">
        {{ a.active ? '停用' : '恢复' }}
      </button>
      <button class="btn small risk" @click="remove(i)">删除</button>
      <text v-if="!a.active" class="area-inactive">已停用</text>
    </view>
    <view class="row between gap-8">
      <button class="btn" :disabled="rows.length >= s.me.workflow.maxAreas" @click="add">
        <UiIcon name="plus" :size="16" />
        新增片区
      </button>
      <button class="btn primary" :disabled="s.saving || !changed" @click="save">保存片区</button>
    </view>
  </view>
</template>
<style>
.area-edit {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}
.area-edit .input {
  min-width: 80px;
  flex: 1;
}
.area-inactive {
  width: 100%;
  font-size: 12px;
  color: #925416;
}
</style>
