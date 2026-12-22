<script setup lang="ts">
import { ref } from 'vue'
import { api, execute, state as s, ok, uid, confirm } from '../work'
import type { Row } from '../work'
import Mark from './Mark.vue'
const props = defineProps<{ entry: Row }>()
const emit = defineEmits(['saved'])
const note = ref(''),
  contacted = ref(false),
  expanded = ref(false)
function finish() {
  execute(async () => {
    const t = props.entry
    if (!note.value.trim()) throw Error('请简要记录核实结果或后续安排')
    if (
      !(await confirm(
        '结束跟进？',
        t.name +
          ' · ' +
          (contacted.value && !t.block
            ? '会同步更新最近联系日。'
            : '仅登记结果，不自动发消息或再次安排邀约。'),
        '已处理'
      ))
    )
      return
    await api('/visits/' + t.id + '/close', {
      rev: t.rev,
      note: note.value,
      contacted: !t.block && contacted.value,
      requestId: uid()
    })
    emit('saved')
    ok('跟进已记录')
  })
}
</script>
<template>
  <view class="stack gap-10">
    <view v-if="entry.block" class="alert">{{ entry.block }}。可仅记录核实结果。</view>
    <view v-else class="sub" user-select>{{ entry.channelName }} · {{ entry.phone }}</view>
    <view v-if="expanded" class="stack gap-10">
      <textarea
        v-model="note"
        :maxlength="300"
        placeholder="核实结果或后续安排"
      />
      <Mark v-if="!entry.block" v-model="contacted" label="已按许可渠道联系，同步最近联系日" />
      <view class="row gap-8 end">
        <button class="btn small" @click="expanded = false">收起</button>
        <button class="btn primary small" :disabled="s.saving || !note.trim()" @click="finish">
          已处理
        </button>
      </view>
    </view>
    <button v-else class="btn tint" @click="expanded = true">记录跟进</button>
  </view>
</template>
