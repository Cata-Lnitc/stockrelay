<script setup lang="ts">
import { computed } from 'vue'
import UiIcon from './Icon.vue'
const props = defineProps<{
  modelValue?: any
  items?: any[]
  empty?: string
  disabled?: boolean
  label?: string
}>()
const emit = defineEmits(['update:modelValue', 'change'])
const list = computed(() => [
  ...(props.empty ? [{ id: '', name: props.empty }] : []),
  ...(props.items || []).map((c: any) => (typeof c === 'string' ? { id: c, name: c } : c))
])
const index = computed(() =>
  Math.max(
    0,
    list.value.findIndex((p) => p.id === props.modelValue)
  )
)
function change(e: any) {
  const v = list.value[Number(e.detail?.value ?? e.target.value)]?.id
  if (v !== undefined) {
    emit('update:modelValue', v)
    emit('change', v)
  }
}
</script>
<template>
  <view class="select" :class="{ disabled: disabled }">
    <!-- #ifdef H5 -->
    <select
      class="native-choice"
      :value="index"
      :aria-label="label || empty || '选项'"
      :disabled="disabled"
      @change="change"
    >
      <option v-for="(o, i) in list" :key="o.id" :value="i">{{ o.name }}</option>
    </select>
    <!-- #endif -->
    <!-- #ifdef MP-WEIXIN || APP-PLUS -->
    <picker
      mode="selector"
      :range="list"
      range-key="name"
      :value="index"
      :disabled="disabled"
      @change="change"
    >
      <view class="pick-text">{{ list[index]?.name || '请选择' }}</view>
    </picker>
    <!-- #endif -->
    <UiIcon name="caret-down" tone="m" :size="15" />
  </view>
</template>
