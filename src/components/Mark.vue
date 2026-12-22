<script setup lang="ts">
import UiIcon from './Icon.vue'
defineProps<{ modelValue: boolean; label?: string; disabled?: boolean }>()
const emit = defineEmits(['update:modelValue', 'change'])
function toggle(on: boolean) {
  emit('update:modelValue', on)
  emit('change', on)
}
</script>
<template>
  <button class="mark" :disabled="disabled" :class="{ checked: modelValue }" @click="toggle(!modelValue)">
    <view class="box"><UiIcon v-if="modelValue" name="check" tone="w" :size="15" /></view>
    <text>{{ label }}</text>
  </button>
</template>
