<script>
  import { onMount } from 'svelte'
  export let client
  export let onOpen
  let host
  let inbox
  $: if (inbox) inbox.client = client
  onMount(() => {
    let active = true
    const open = event => onOpen?.(event.detail.id)
    import('../web/stockrelay-inbox.mjs').then(() => {
      if (!active) return
      inbox = document.createElement('stockrelay-inbox')
      inbox.addEventListener('delivery-open', open)
      host.append(inbox)
    })
    return () => {
      active = false
      inbox?.removeEventListener('delivery-open', open)
      inbox?.remove()
    }
  })
</script>
<div bind:this={host}></div>
