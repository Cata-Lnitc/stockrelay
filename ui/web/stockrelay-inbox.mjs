// Import in a browser. Pass an authenticated client as a property, never an HTML attribute.
export class StockRelayInbox extends HTMLElement {
  #client
  #active
  #items
  #status
  #refresh

  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = [
      ':host{display:block;font:inherit;color:var(--sr-ink,#17372f)}',
      'section{padding:1rem;border:1px solid var(--sr-line,#dbe7de);background:var(--sr-surface,#fff);border-radius:var(--sr-radius,1rem)}',
      'header,button{display:flex;align-items:center;justify-content:space-between;gap:1rem}',
      'button{background:transparent;color:var(--sr-accent,#10664f);border:0;cursor:pointer;font:inherit;min-height:44px}',
      'button:focus-visible{outline:2px solid currentColor}button:disabled{opacity:.6;cursor:wait}',
      'ul{list-style:none;margin:0;padding:0}li{border-top:1px solid var(--sr-line,#dbe7de)}',
      'li button{width:100%;text-align:left;overflow-wrap:anywhere}p{margin:.5rem 0;font-size:.94em}'
    ].join('\n')
    const panel = document.createElement('section')
    const head = document.createElement('header')
    const title = document.createElement('strong')
    title.textContent = 'My deliveries'
    this.#refresh = document.createElement('button')
    this.#refresh.type = 'button'
    this.#refresh.textContent = 'Refresh'
    this.#refresh.addEventListener('click', () => this.refresh())
    this.#status = document.createElement('p')
    this.#status.role = 'status'
    this.#items = document.createElement('ul')
    head.append(title, this.#refresh)
    panel.append(head, this.#status, this.#items)
    root.append(style, panel)
  }

  set client(value) {
    this.#client = value
    if (this.isConnected) this.refresh()
  }
  get client() { return this.#client }
  connectedCallback() { this.refresh() }
  disconnectedCallback() {
    this.#active?.abort()
    this.#items.replaceChildren()
  }

  async refresh() {
    this.#active?.abort()
    this.#items.replaceChildren()
    this.#status.hidden = false
    this.#refresh.disabled = true
    if (!this.#client) {
      this.#status.textContent = 'Connect a session to load your deliveries.'
      return
    }
    const controller = new AbortController()
    this.#active = controller
    this.#status.textContent = 'Loading…'
    try {
      const { deliveries } = await this.#client.work(controller.signal)
      if (controller.signal.aborted) return
      const pending = deliveries.filter(item => item.mine && item.pending && item.canComplete)
      for (const item of pending) {
        const li = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        const label = document.createElement('span')
        label.textContent = item.name
        const day = document.createElement('time')
        day.textContent = day.dateTime = item.day
        button.append(label, day)
        button.addEventListener('click', () => this.dispatchEvent(
          new CustomEvent('delivery-open', { detail: { id: item.id }, bubbles: true, composed: true })
        ))
        li.append(button)
        this.#items.append(li)
      }
      this.#status.hidden = pending.length > 0
      this.#status.textContent = pending.length ? '' : 'No pending deliveries.'
    } catch (error) {
      if (controller.signal.aborted) return
      this.#status.textContent = error.status === 401 ? 'Sign in again.' : 'Could not load deliveries. Refresh to retry.'
    } finally {
      if (!controller.signal.aborted) this.#refresh.disabled = false
    }
  }
}
if (!customElements.get('stockrelay-inbox')) customElements.define('stockrelay-inbox', StockRelayInbox)
