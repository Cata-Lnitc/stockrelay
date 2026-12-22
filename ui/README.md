# Embed the delivery inbox

The [browser component](web/stockrelay-inbox.mjs) shows only pending deliveries the current user can complete. It clears the view on session changes, aborts superseded reads and emits `delivery-open` with a delivery ID. The host opens a fresh detail view for review.

| Host | Adapter | Inputs and events |
| --- | --- | --- |
| Native browser | [Web Component](web/stockrelay-inbox.mjs) | Set the `client` property and listen for `delivery-open` |
| React | [DeliveryInbox.jsx](react/DeliveryInbox.jsx) | `client` and `onOpen` props |
| Vue 3 | [DeliveryInbox.vue](vue/DeliveryInbox.vue) | `:client` binding and `@open` event |
| Svelte | [DeliveryInbox.svelte](svelte/DeliveryInbox.svelte) | `client` and `onOpen` in legacy component syntax |

The wrappers import the same browser element after mount. Keep the sibling `web` folder when copying an adapter. Your host supplies its own framework dependencies. For the complete multi-page experience use the [uni-app workspace](../src/pages/home/index.vue).

```js
import './web/stockrelay-inbox.mjs'
import { stockRelay } from '../clients/javascript/stockrelay.mjs'

export function mountInbox(container, base, token, openDelivery) {
  const inbox = document.createElement('stockrelay-inbox')
  inbox.client = stockRelay({ base, token })
  inbox.addEventListener('delivery-open', event => openDelivery(event.detail.id))
  container.replaceChildren(inbox)
  return () => {
    inbox.client = null
    inbox.remove()
  }
}
```

Serve the host and API under the same origin, or use an authenticated same-origin backend adapter. Pass the session in memory. Avoid embedding access tokens in HTML, query strings or screenshots. Customize the component with CSS variables `--sr-accent`, `--sr-ink`, `--sr-line`, `--sr-surface`, and `--sr-radius`.
