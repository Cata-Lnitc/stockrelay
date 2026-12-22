<script setup lang="ts">
import UiIcon from './Icon.vue'
defineProps<{ page: number; size: number; total: number }>()
const emit = defineEmits(['go'])
</script>
<template>
  <view v-if="total > size" class="row between pager">
    <button class="btn small" :disabled="page <= 1" @click="emit('go', page - 1)">
      <UiIcon name="caret-left" :size="16" />
      上一页
    </button>
    <text class="meta numeric">{{ page }} / {{ Math.ceil(total / size) }}</text>
    <button class="btn small" :disabled="page * size >= total" @click="emit('go', page + 1)">
      下一页
      <UiIcon name="caret-right" :size="16" />
    </button>
  </view>
</template>
