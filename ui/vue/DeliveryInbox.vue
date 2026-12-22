<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
const props = defineProps({ client: Object })
const emit = defineEmits(['open'])
const host = ref(null)
let inbox
const open = event => emit('open', event.detail.id)
onMounted(async () => {
  await import('../web/stockrelay-inbox.mjs')
  if (!host.value) return
  inbox = document.createElement('stockrelay-inbox')
  inbox.addEventListener('delivery-open', open)
  inbox.client = props.client
  host.value.append(inbox)
})
watch(() => props.client, value => { if (inbox) inbox.client = value })
onBeforeUnmount(() => {
  inbox?.removeEventListener('delivery-open', open)
  inbox?.remove()
})
</script>
<template><div ref="host"></div></template>
