<script setup lang="ts">
defineProps<{ name: string; tone?: string; size?: number }>()
</script>
<template>
  <image
    class="ico"
    mode="aspectFit"
    :style="{ width: (size || 20) + 'px', height: (size || 20) + 'px' }"
    :src="'/static/' + name + (tone ? '-' + tone : '') + '.png'"
  />
</template>
