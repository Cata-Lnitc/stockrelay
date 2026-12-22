(() => {
  'use strict'
  const { round, steps, kinds, units, nudge, quantity, fillMissing, max } = window.StockRelay
  const [planning, receiving, reviewing] = steps
  const firstKind = Object.keys(kinds)[0]
  const strings = {
    en: {
      lab: 'Delivery demo', reset: 'Reset', cancel: 'Cancel', clear: 'Clear fields', close: 'Close',
      resetTitle: 'Clear this delivery?', resetHint: 'All entries and receipt details in this tab will be lost.',
      help: 'How it works', gotIt: 'Got it', notice: 'Use made-up labels only. Your entries stay in this tab and disappear on reload.',
      instructions: [
        'Give each item a name, unit and planned quantity. For stock items, enter the available quantity too. Add the items to your list.',
        'Assign the delivery to switch roles. Enter what arrived for each item, including zero for anything left behind.',
        'Review the changes. Only received stock items reduce the balance. You can carry the rest into the next delivery.'
      ],
      item: 'Item name', itemHint: 'Use a made-up name', unit: 'Unit',
      stock: 'Available stock', stockHint: 'On hand', planned: 'Planned quantity', plannedHint: 'To deliver',
      catalog: 'Stock item', extra: 'Extra goods', kind: 'Item type',
      add: 'Add to list', save: 'Save changes', editing: 'Edit item', edit: 'Edit', remove: 'Remove',
      added: 'Added to list', saved: 'Changes saved', removed: 'Item removed', list: 'List', lower: 'Decrease', raise: 'Increase',
      plan: 'Plan', receive: 'Receive', inventory: 'Inventory', progress: 'Delivery progress',
      role: ['Dispatcher', 'Recipient', 'Team view'],
      headline: ['Plan a delivery', 'Confirm delivery', 'Review inventory'],
      intro: ['Stock items and extras can go on the same delivery.', 'Enter what arrived. Use zero for undelivered items.', 'Check the balance after receipt.'],
      editor: ['Delivery items', 'Items received', 'Stock changes'],
      tray: ['Dispatch list', 'Assigned items', 'Delivery receipt'],
      badge: ['Draft', 'Assigned', 'Complete'],
      next: ['Assign delivery', 'Confirm receipt', 'New delivery'],
      resume: 'Plan remaining items', fresh: 'Only undelivered quantities will carry over.',
      advice: 'Stock is deducted on receipt.',
      adviceExtra: 'Extras never affect stock. Use up to three decimal places.',
      empty: 'No items added yet',
      privacy: 'Entries stay in this tab. Reload to clear.', offline: 'Save offline demo',
      actual: 'Received', fill: 'Fill blank quantities', left: 'Still to send', unchanged: 'No stock change',
      fields: 'Enter an item name and a unit.', duplicate: 'That item is already on the list. Edit its existing entry.',
      stockError: 'Enter available stock as a whole number from 0 to ' + max.toLocaleString('en') + '.',
      quantity: 'Enter a positive quantity up to ' + max.toLocaleString('en') + '. Stock uses whole units. Extras allow three decimal places.',
      over: 'Planned quantity exceeds available stock.', receipt: 'Enter a quantity from zero to the planned amount. Use whole units for stock items.',
      none: 'Enter a received quantity above zero for at least one item.',
      state: 'The step has changed. Review the current list.', unadded: 'Save or clear the item you are working on first.',
      emptyList: 'Add an item before assigning.', alert: 'Check the highlighted entry.'
    },
    zh: {
      lab: '配送演示', reset: '重置', cancel: '取消', clear: '清空输入', close: '关闭',
      resetTitle: '清空本次配送？', resetHint: '当前页面里的货物、派单和签收记录将一并清空。',
      help: '操作说明', gotIt: '知道了', notice: '请使用自拟货名，不要填写个人信息。内容只保留在当前页面，刷新即清空。',
      instructions: [
        '填写货名、单位和计划数量。库存产品还要填写可提库存。每填好一项，就把它加入清单。',
        '确认派单后，页面自动切换到接单人视角。逐项填写实送数量，未送到的填零。',
        '确认送达后，库存产品按实送量扣减，其他货物只记实送。未送完的部分可以继续派单。'
      ],
      item: '货物名称', itemHint: '请自拟货名', unit: '单位',
      stock: '可提库存', stockHint: '当前数量', planned: '计划数量', plannedHint: '配送数量',
      catalog: '库存产品', extra: '其他货物', kind: '货物类型',
      add: '加入清单', save: '保存修改', editing: '编辑货物', edit: '编辑', remove: '移除',
      added: '已加入清单', saved: '已保存修改', removed: '已移除货物', list: '查看清单', lower: '减少', raise: '增加',
      plan: '派单', receive: '签收', inventory: '核对库存', progress: '配送进度',
      role: ['派单人', '接单人', '团队视图'],
      headline: ['安排配送', '登记实送', '核对库存'],
      intro: ['库存产品和其他货物可以一起派送。', '逐项填写实送数量，未送到的填零。', '库存产品按实送扣减，其他货物只记实送。'],
      editor: ['配送明细', '逐项签收', '库存变化'], tray: ['派送清单', '已派货物', '签收记录'],
      badge: ['草稿', '待签收', '已完成'], next: ['确认派单', '确认送达', '重新派单'],
      resume: '继续派送剩余货物', fresh: '下一张派单只会带入待续送的货物和数量。',
      advice: '签收后按实送数量扣库存。', adviceExtra: '其他货物不扣库存，数量最多可填三位小数。',
      empty: '暂未添加货物',
      privacy: '内容仅保留在当前页面，刷新即清空。', offline: '保存离线版',
      actual: '实送数量', fill: '按计划补齐空白项', left: '待续送', unchanged: '不扣库存',
      fields: '请填写货物名称和单位。', duplicate: '清单中已有同名货物，请直接编辑该项。',
      stockError: '可提库存请填写 0 到 ' + max.toLocaleString('zh-CN') + ' 之间的整数。',
      quantity: '计划数量必须大于零且不超过 ' + max.toLocaleString('zh-CN') + '。库存产品按整数填写，其他货物最多三位小数。',
      over: '计划数量不能超过可提库存。', receipt: '实送数量应在零和计划数之间。库存产品请填整数，其他货物最多三位小数。',
      none: '至少有一项货物的实送数量要大于零。', state: '当前步骤已变化，请核对清单。',
      unadded: '请先保存正在编辑的货物，或清空输入。', emptyList: '请先添加货物。', alert: '请核对标记的输入项。'
    }
  }
  const $ = id => document.getElementById(id)
  const text = key => strings[language][key]
  const words = (el, value) => { el.textContent = value }
  const fields = ['item', 'unit', 'available', 'planned'].map($)
  const actuals = () => [...$('details').querySelectorAll('input')]
  const narrow = window.matchMedia('(max-width: 820px)')
  let language = location.hash === '#zh' ? 'zh' : 'en'
  let flow = round()
  let kind = firstKind
  let editing = null
  let issue = null

  function block(tag, value, className) {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (value !== undefined) words(el, value)
    return el
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    const use = document.createElementNS(ns, 'use')
    svg.setAttribute('aria-hidden', 'true')
    use.setAttribute('href', '#' + name)
    svg.append(use)
    return svg
  }
  function action(label, handler, symbol, compact = false) {
    const button = block('button')
    button.type = 'button'
    if (symbol) button.append(icon(symbol))
    if (compact) {
      button.setAttribute('aria-label', label)
      button.title = label
      button.className = 'icon'
    } else button.append(block('span', label))
    button.addEventListener('click', handler)
    return button
  }
  function message(error, focus = true) {
    issue = error
    document.querySelectorAll('[aria-invalid]').forEach(node => {
      node.removeAttribute('aria-invalid')
      node.removeAttribute('aria-describedby')
    })
    const box = $('error')
    box.hidden = !error
    if (!error) return
    const code = error.message === 'empty' ? 'emptyList' : error.message
    words(box, Object.hasOwn(strings[language], code) && typeof text(code) === 'string' ? text(code) : text('alert'))
    const input = error.field === 'actual' ? actuals()[error.position] : $(error.field)
    if (input) {
      input.setAttribute('aria-invalid', 'true')
      input.setAttribute('aria-describedby', 'error')
      const target = input.closest('.deliveryRow, .fields') || $('add')
      target.after(box)
      if (focus) input.focus({ preventScroll: true })
    }
    if (focus) box.scrollIntoView({ block: 'nearest' })
  }
  function safely(work) {
    message()
    try { work() } catch (error) { message(error) }
  }
  function dirty() {
    return editing !== null || fields.some(el => !el.disabled && el.value.trim())
  }
  function preventLostDraft() {
    if (dirty()) throw Object.assign(Error('unadded'), { field: 'item' })
  }
  function resetEditor() {
    $('add').reset()
    editing = null
    message()
  }
  function showType() {
    const rule = kinds[kind]
    $('stockField').hidden = !rule.tracksStock
    $('available').required = rule.tracksStock
    $('available').disabled = !rule.tracksStock
    $('planned').inputMode = rule.decimals ? 'decimal' : 'numeric'
    words($('advice'), text(rule.tracksStock ? 'advice' : 'adviceExtra'))
    for (const el of $('kinds').children) el.setAttribute('aria-pressed', String(el.dataset.kind === kind))
    updateDraftActions()
  }
  function updateDraftActions() {
    const pending = dirty()
    $('clear').hidden = !pending
    $('reset').disabled = !$('lines').childElementCount && !pending
  }
  function typeOption([key]) {
    const button = action(text(key), () => { kind = key; message(); showType() })
    button.dataset.kind = key
    return button
  }
  function stepper(input, label, getKind, ceiling) {
    const wrap = block('div', undefined, 'stepper')
    function control(direction, name, symbol) {
      const button = action(text(name) + ' · ' + label, () => {
        const value = nudge(input.value, getKind(), direction, ceiling?.())
        if (value === input.value) return
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }, symbol, true)
      button.setAttribute('aria-controls', input.id)
      return button
    }
    wrap.append(control(-1, 'lower', 'minus'), input, control(1, 'raise', 'plus'))
    return wrap
  }
  function mountNumber(el, label, limit) {
    const host = el.closest('.numeric')
    const existing = el.closest('.stepper')
    const wrap = stepper(el, text(label), () => kind, limit)
    if (existing) existing.replaceWith(wrap)
    else host.append(wrap)
  }
  function editLine(i, line) {
    safely(() => {
      if (editing !== i) preventLostDraft()
      else { resetEditor(); render(); return }
      editing = i
      kind = line.kind
      $('item').value = line.name
      $('unit').value = line.unit
      $('available').value = line.stock === null ? '' : units(line.stock)
      $('planned').value = units(line.count)
      render()
      $('item').focus({ preventScroll: true })
      $('editor').scrollIntoView({ block: 'nearest' })
    })
  }
  function removeLine(i) {
    safely(() => {
      flow.remove(i)
      if (editing === i) resetEditor()
      else if (editing !== null && editing > i) editing--
      render()
      words($('live'), text('removed'))
      const remaining = $('lines').children
      const target = remaining[Math.min(i, remaining.length - 1)]?.querySelector('.delete')
        || $('kinds').querySelector('[aria-pressed=true]')
      target.focus()
    })
  }
  const amount = (line, value) => units(value) + ' ' + line.unit
  function listRow(line, i, step) {
    const li = block('li')
    const name = block('div', undefined, 'lineInfo')
    name.append(block('strong', line.name), block('small', text(line.kind)))
    const value = step === reviewing ? line.sent : line.count
    li.append(name, block('span', amount(line, value), 'change'))
    if (step === planning) {
      const editingThis = editing === i
      if (editingThis) li.className = 'editing'
      const controls = block('div', undefined, 'controls')
      const edit = action(text(editingThis ? 'cancel' : 'edit') + ' ' + line.name, () => editLine(i, line), editingThis ? 'remove' : 'edit', true)
      const remove = action(text('remove') + ' ' + line.name, () => removeLine(i), 'trash', true)
      remove.classList.add('delete')
      controls.append(edit, remove)
      li.append(controls)
    }
    return li
  }
  function receiptField(line, i, value) {
    const row = block('div', undefined, 'deliveryRow')
    const caption = block('div', undefined, 'lineInfo')
    caption.append(block('strong', line.name), block('small', text('planned') + ' · ' + amount(line, line.count)))
    const field = block('div', undefined, 'numeric')
    const label = block('label', text('actual'))
    const input = block('input')
    input.id = 'actual-' + i
    input.spellcheck = false
    input.required = true
    input.autocomplete = 'off'
    input.inputMode = kinds[line.kind].decimals ? 'decimal' : 'numeric'
    input.value = value ?? ''
    input.placeholder = text('actual')
    label.htmlFor = input.id
    const description = line.name + ' · ' + text('actual')
    input.setAttribute('aria-label', description)
    field.append(label, stepper(input, description, () => line.kind, () => line.count))
    row.append(caption, field)
    return row
  }
  function balance(line) {
    const row = block('div', undefined, 'resultRow')
    const name = block('div', undefined, 'lineInfo')
    const change = block('div', undefined, 'balance')
    name.append(block('strong', line.name), block('small', text('left') + ' · ' + amount(line, line.left), line.left ? 'pending' : ''))
    if (line.stock === null) change.append(block('small', text('unchanged')))
    else change.append(block('span', units(line.stock)), icon('arrow'), block('strong', amount(line, line.after)))
    row.append(name, change)
    return row
  }
  function languageUI(stage) {
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
    document.title = 'StockRelay · ' + text('lab')
    $('langName').lang = language === 'en' ? 'zh-CN' : 'en'
    words($('langName'), language === 'en' ? '中文' : 'EN')
    for (const key of ['reset', 'help']) $(key).setAttribute('aria-label', text(key))
    $('steps').setAttribute('aria-label', text('progress'))
    $('kinds').setAttribute('aria-label', text('kind'))
    $('closeGuide').setAttribute('aria-label', text('close'))
    document.querySelectorAll('[data-i]').forEach(el => words(el, text(el.dataset.i)))
    document.querySelectorAll('[data-placeholder]').forEach(el => { el.placeholder = text(el.dataset.placeholder) })
    for (const key of ['role', 'headline', 'intro', 'next']) words($(key), text(key)[stage])
    const updating = editing !== null
    words($('editorTitle'), updating ? text('editing') : text('editor')[stage])
    words($('trayTitle'), text('tray')[stage])
    words($('addLabel'), text(updating ? 'save' : 'add'))
    words($('clear'), text(updating ? 'cancel' : 'clear'))
    $('submitIcon').setAttribute('href', updating ? '#check' : '#plus')
    $('instructions').replaceChildren(...steps.map((name, i) => {
      const li = block('li')
      li.append(block('strong', text(name)), block('p', text('instructions')[i]))
      return li
    }))
    $('steps').replaceChildren(...steps.map((name, i) => {
      const li = block('li')
      const number = block('b')
      number.append(i < stage ? icon('check') : String(i + 1))
      li.append(number, text(name))
      if (stage === i) li.setAttribute('aria-current', 'step')
      if (i < stage) li.className = 'past'
      return li
    }))
  }
  function render() {
    const { step, lines } = flow.snapshot()
    const entered = actuals().map(el => el.value)
    const plan = step === planning
    $('workspace').dataset.stage = step
    $('workspace').classList.toggle('filled', lines.length > 0)
    languageUI(steps.indexOf(step))
    $('editor').append($('error'))
    $('editorTitle').classList.toggle('sr', plan)
    $('kinds').hidden = !plan
    $('add').hidden = !plan
    $('details').hidden = plan
    $('fill').hidden = step !== receiving
    $('clear').hidden = !plan || !dirty()
    if (plan) {
      $('kinds').replaceChildren(...Object.entries(kinds).map(typeOption))
      mountNumber($('available'), 'stock')
      mountNumber($('planned'), 'planned', () =>
        kinds[kind].tracksStock ? quantity($('available').value, kind) : null)
      showType()
    }
    $('empty').hidden = !!lines.length
    $('advance').disabled = !lines.length
    $('reset').disabled = !lines.length && !dirty()
    $('badge').hidden = !lines.length
    if (lines.length) words($('badge'), text('badge')[steps.indexOf(step)] + ' · ' +
      (language === 'zh' ? lines.length + ' 项' : lines.length + (lines.length === 1 ? ' item' : ' items')))
    words($('jumpLabel'), text('list') + ' (' + lines.length + ')')
    $('lines').replaceChildren(...lines.map((line, i) => listRow(line, i, step)))
    $('details').replaceChildren()
    if (step === receiving) {
      $('details').append(...lines.map((line, i) => receiptField(line, i, entered[i])))
      updateFill()
    }
    if (step === reviewing) {
      $('details').append(...lines.map(balance))
      if (lines.some(line => line.left)) {
        $('details').append(block('p', text('fresh')), action(text('resume'), () => safely(() => {
          flow.resume()
          transition()
        }), 'arrow'))
      }
    }
    if (issue) message(issue, false)
  }
  function transition() {
    render()
    words($('live'), '')
    $('headline').focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }
  function updateFill() {
    $('fill').disabled = !actuals().some(el => !el.value.trim())
  }
  function emptySession() {
    flow = round()
    kind = firstKind
    resetEditor()
    // Remove receipt inputs before re-rendering, including on bfcache restores.
    $('editor').append($('error'))
    $('details').replaceChildren()
    for (const modal of document.querySelectorAll('dialog[open]')) modal.close()
    words($('live'), '')
    render()
  }
  $('clear').onclick = () => {
    resetEditor()
    render()
    $('item').focus()
  }
  $('add').oninput = () => {
    message()
    updateDraftActions()
  }
  $('details').oninput = () => {
    message()
    updateFill()
  }
  $('add').addEventListener('submit', event => {
    event.preventDefault()
    safely(() => {
      const entry = { kind, name: $('item').value, unit: $('unit').value, available: $('available').value, planned: $('planned').value }
      const updating = editing !== null
      if (updating) flow.update(editing, entry)
      else flow.add(entry)
      resetEditor()
      render()
      words($('live'), text(updating ? 'saved' : 'added') + ' · ' + $('jumpLabel').textContent)
      if (narrow.matches) {
        $('trayTitle').focus({ preventScroll: true })
        const first = $('trayTitle').getBoundingClientRect()
        if (first.top > window.innerHeight - 148) $('trayTitle').scrollIntoView({ block: 'nearest' })
      } else $('item').focus()
    })
  })
  $('fill').onclick = () => {
    const { lines } = flow.snapshot()
    const inputs = actuals()
    const values = fillMissing(lines, inputs.map(el => el.value))
    inputs.forEach((el, i) => { el.value = values[i] })
    message()
    updateFill()
    if (!narrow.matches) inputs[0]?.focus({ preventScroll: true })
  }
  $('advance').onclick = () => safely(() => {
    const { step } = flow.snapshot()
    if (step === planning) {
      preventLostDraft()
      flow.assign()
    } else if (step === receiving) {
      flow.complete(actuals().map(el => el.value))
    } else {
      $('confirmReset').showModal()
      return
    }
    transition()
  })
  $('jump').onclick = () => {
    $('trayTitle').focus({ preventScroll: true })
    $('tray').scrollIntoView({ block: 'start' })
  }
  $('reset').onclick = () => $('confirmReset').showModal()
  $('cancelReset').onclick = () => $('confirmReset').close()
  $('doReset').onclick = () => {
    emptySession()
    $('headline').focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }
  $('help').onclick = () => $('guide').showModal()
  $('gotIt').onclick = $('closeGuide').onclick = () => $('guide').close()
  $('lang').onclick = () => {
    language = language === 'en' ? 'zh' : 'en'
    render()
  }
  // Download the published resource, never a serialization of the current DOM.
  if (location.protocol === 'https:' && !document.querySelector('script[src]')) {
    $('offline').href = location.pathname
    $('offline').hidden = false
  }
  window.addEventListener('pagehide', emptySession)
  window.addEventListener('pageshow', event => { if (event.persisted) emptySession() })
  $('add').reset()
  render()
})()
