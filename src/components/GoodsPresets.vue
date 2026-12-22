<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { state as s, api, refreshUser, confirm, error, execute, ok, uid, scrollTop } from '../work'
import UiIcon from './Icon.vue'
type Preset = { key: string; name: string; unit: string }
const rows = ref<Preset[]>([]),
  rev = ref(0),
  loading = ref(true)
const rules = computed(() => s.me.workflow.otherGoods)
const limit = computed(() => rules.value.maxPresets)
function add(name = '', unit = '') {
  if (rows.value.length < limit.value) rows.value.push({ key: uid(), name, unit })
}
async function load() {
  try {
    loading.value = true
    s.error = ''
    await refreshUser()
    rev.value = rules.value.rev
    rows.value = []
    for (const item of rules.value.presets) add(item.name, item.unit)
  } catch (e) {
    error(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
function remove(index: number) {
  rows.value.splice(index, 1)
}
function save() {
  execute(async () => {
    const presets = rows.value.map(({ name, unit }) => ({ name: name.trim(), unit: unit.trim() }))
    if (presets.some((g) => !g.name || !g.unit)) throw Error('请完整填写货物名称和单位，或移除空行')
    if (new Set(presets.map((p) => p.name.replace(/\s+/g, '').toLowerCase())).size !== presets.length)
      throw Error('常用货物重名，请核对')
    if (
      !(await confirm(
        '保存常用货物？',
        presets.length
          ? '本组下次打开派单页会看到这 ' + presets.length + ' 个快捷项，已派出的任务不变。'
          : '将移除所有快捷项，派单时仍能手动添加其他货物。',
        '保存'
      ))
    )
      return
    await api('/goods-presets', { rev: rev.value, presets })
    await load()
    if (!s.error) {
      scrollTop()
      ok('常用货物已更新')
    }
  })
}
</script>
<template>
  <view class="stack gap-16">
    <view class="panel pad stack gap-14">
      <view class="row between wrap gap-8">
        <view class="section-heading">
          <UiIcon name="folders" />
          派单快捷项
        </view>
        <button class="link" :disabled="s.saving || loading" @click="load">重新加载</button>
      </view>
      <view class="hint">
        这里适合反复配送的临时货物。点一次加一份，只记实送。已建档产品仍从库存产品列表选择。
      </view>
      <view v-if="loading" class="meta">正在读取本组快捷项…</view>
      <template v-else-if="rev">
        <view v-for="(row, i) in rows" :key="row.key" class="fast-good">
          <view class="field">
            <text>货物名称</text>
            <input
              v-model="row.name"
              class="input"
              :maxlength="60"
              placeholder="如食用油"
              :aria-label="'货物名称 ' + (i + 1)"
            />
          </view>
          <view class="field">
            <text>单位</text>
            <input
              v-model="row.unit"
              class="input"
              :maxlength="rules.maxUnit"
              placeholder="如瓶"
              :aria-label="'货物单位 ' + (i + 1)"
            />
          </view>
          <button class="round-btn" :aria-label="'移除快捷项 ' + (i + 1)" @click="remove(i)">
            <UiIcon name="trash" tone="r" :size="18" />
          </button>
        </view>
        <view v-if="!rows.length" class="sub muted">未配置快捷项，派单时可以直接手动填写。</view>
        <button class="btn tint full" :disabled="rows.length >= limit || s.saving" @click="add()">
          <UiIcon name="plus" :size="17" />
          添加快捷项
        </button>
        <view class="mini">
          已设置 {{ rows.length }} / {{ limit }} 项。保存后供全组使用，历史单据不变。
        </view>
      </template>
    </view>
    <view v-if="s.error" class="alert bad">{{ s.error }}</view>
    <button v-if="rev && !loading" class="btn primary wide" :disabled="s.saving" @click="save">
      保存常用货物
    </button>
  </view>
</template>
<style>
.fast-good {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(78px, 0.9fr) 40px;
  align-items: end;
  gap: 10px;
}
.fast-good .round-btn {
  margin-bottom: 2px;
}
@media (max-width: 365px) {
  .fast-good {
    gap: 7px;
    grid-template-columns: minmax(0, 1fr) 76px 36px;
  }
  .fast-good .round-btn {
    width: 36px;
  }
}
</style>
