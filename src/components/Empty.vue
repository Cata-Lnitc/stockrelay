<script setup lang="ts">
import UiIcon from './Icon.vue'
defineProps<{ icon?: string; title: string; desc?: string }>()
</script>
<template>
  <view class="empty">
    <view class="empty-icon"><UiIcon :name="icon || 'package'" :size="30" /></view>
    <text class="bold">{{ title }}</text>
    <text v-if="desc" class="meta">{{ desc }}</text>
    <slot />
  </view>
</template>
