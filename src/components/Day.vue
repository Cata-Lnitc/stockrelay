<script setup lang="ts">
import UiIcon from './Icon.vue'
defineProps<{ modelValue?: string | null; end?: string; start?: string; label?: string }>()
const emit = defineEmits(['update:modelValue', 'change'])
function change(e: any) {
  const v = e.detail?.value ?? e.target.value
  emit('update:modelValue', v)
  emit('change', v)
}
</script>
<template>
  <view class="date-box">
    <UiIcon name="calendar-blank" :size="18" />
    <!-- #ifdef H5 -->
    <component
      :is="'input'"
      type="date"
      class="date-in"
      :aria-label="label || '日期'"
      :value="modelValue || ''"
      :max="end"
      :min="start"
      @change="change"
    />
    <!-- #endif -->
    <!-- #ifdef MP-WEIXIN || APP-PLUS -->
    <picker mode="date" :end="end" :start="start" :value="modelValue || ''" @change="change">
      <view class="pick-text">{{ modelValue || '选择日期' }}</view>
    </picker>
    <!-- #endif -->
  </view>
</template>
