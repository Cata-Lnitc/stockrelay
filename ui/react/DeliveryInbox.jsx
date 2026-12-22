import { useEffect, useRef } from 'react'

export function DeliveryInbox({ client, onOpen }) {
  const ref = useRef(null)
  useEffect(() => {
    const node = ref.current
    const open = event => onOpen?.(event.detail.id)
    node.addEventListener('delivery-open', open)
    return () => node.removeEventListener('delivery-open', open)
  }, [onOpen])
  useEffect(() => {
    const node = ref.current
    let active = true
    import('../web/stockrelay-inbox.mjs').then(() => { if (active) node.client = client })
    return () => {
      active = false
      if (customElements.get('stockrelay-inbox')) node.client = null
    }
  }, [client])
  return <stockrelay-inbox ref={ref} />
}
