(() => {
  'use strict'
  const { round, steps, kinds, units } = window.StockRelay
  const strings = {
    en: {
      lab:'Dispatch demo', reset:'Reset', cancel:'Cancel', resetTitle:'Clear this session?', resetHint:'Your current draft and receipt will be lost.',
      item:'Item name', itemHint:'Enter a name', unit:'Unit', unitHint:'Enter unit', stock:'Available stock', stockHint:'On hand',
      planned:'Planned quantity', plannedHint:'To deliver', add:'Add item', catalog:'Stock item', extra:'Extra goods',
      plan:'Plan', receive:'Receive', inventory:'Inventory', role:['Dispatcher','Recipient','Team view'],
      headline:['Plan a delivery','Confirm delivery','Review inventory'],
      intro:['Add stock items or extras, then hand off the list.','Enter what arrived for each item. Enter zero for anything left behind.','Only delivered stock items change the balance.'],
      editor:['Delivery items','Items received','Inventory changes'], tray:['Dispatch list','Assigned items','Delivery receipt'],
      badge:['Draft','Assigned','Complete'], next:['Assign delivery','Confirm receipt','New delivery'], resume:'Plan remaining items',
      advice:'Stock changes only after receipt.', adviceExtra:'Extras are recorded without changing stock.',
      empty:'No items yet',emptyHint:'Your delivery list will appear here.', privacy:'Local session only. Reload to clear your entries.',
      remove:'Remove', actual:'Received', fill:'Use planned quantities', left:'Remaining', unchanged:'No stock change',
      fields:'Enter an item name and unit.', duplicate:'Remove the existing item first to change its quantity.',
      quantity:'Use positive whole units for stock items. Extras allow up to three decimals. Limit per line is 1,000,000.',
      over:'Planned quantity exceeds the available stock.', receipt:'Check each quantity. It must be between zero and the planned amount.',
      none:'At least one item needs a received quantity.', state:'The step has changed. Check the latest list.',
      unadded:'Add the unfinished item or clear its fields first.', emptyList:'Add an item before assigning.',
      alert:'Check the highlighted values.', fresh:'Only the remaining quantities will carry over.'
    },
    zh: {
      lab:'配送演示',reset:'重置',cancel:'取消',resetTitle:'清空本次操作？',resetHint:'当前草稿和签收结果将被清空。',
      item:'货物名称',itemHint:'填写货物名称',unit:'单位',unitHint:'填写单位',stock:'可提库存',stockHint:'当前数量',planned:'计划数量',plannedHint:'配送数量',add:'添加货物',
      catalog:'库存产品',extra:'其他货物',plan:'派单',receive:'签收',inventory:'库存',
      role:['派单人','接单人','团队视图'],headline:['安排配送','确认送达','查看库存'],
      intro:['添加货物，再分派给接单人。','逐项填写实送数量，未送的填零。','只按实送数量扣库存，临时货物单独记录。'],
      editor:['配送明细','逐项签收','库存变化'],tray:['派送清单','已派货物','签收记录'],badge:['草稿','待签收','已完成'],
      next:['确认派单','已配送完成','重新派单'],resume:'安排剩余货物',advice:'派单不扣库存，签收后按实送数量扣减。',adviceExtra:'其他货物只记录实送，不扣库存。',
      empty:'暂未添加货物',emptyHint:'添加后，派送清单会显示在这里。',privacy:'仅在本页内存中演示，刷新即清空。',remove:'移除',actual:'实送数量',
      fill:'按计划填入',left:'待续送',unchanged:'不扣库存',fields:'请填写货名和单位。',duplicate:'已添加同名货物。如需修改，请先移除原条目。',
      quantity:'库存产品请填写整数，其他货物最多三位小数。计划数量应大于零，单项上限为一百万。',
      over:'计划数量超过可提库存。',receipt:'请逐项填写实送数量，不能为负数或超过计划。',none:'至少送达一项货物后才能确认。',
      state:'当前步骤已变更，请核对清单。',unadded:'请将未完成的货物添加到清单或清空输入。',emptyList:'请先添加货物。',alert:'请核对输入内容。',fresh:'仅剩余数量会转入下一张派单。'
    }
  }
  let flow = round()
  let language = location.hash === '#zh' ? 'zh' : 'en'
  let kind = Object.keys(kinds)[0]
  const $ = id => document.getElementById(id)
  const text = key => strings[language][key]
  const words = (node, value) => { node.textContent = value }
  const block = (tag, value, className) => {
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
  function action(name, callback, symbol) {
    const button = block('button')
    button.type = 'button'
    if (symbol) button.append(icon(symbol))
    button.append(block('span', name))
    button.addEventListener('click', callback)
    return button
  }
  function message(code) {
    $('error').hidden = !code
    words($('error'), code ? (text(code === 'empty' ? 'emptyList' : code) || text('alert')) : '')
    if (code) $('error').scrollIntoView({block:'nearest'})
  }
  function safely(work) {
    message()
    try { work() } catch (error) { message(error.message) }
  }
  function showKind() {
    const rule = kinds[kind]
    $('stockField').hidden = !rule.tracksStock
    $('available').required = rule.tracksStock
    $('available').disabled = !rule.tracksStock
    $('planned').inputMode = rule.decimals ? 'decimal' : 'numeric'
    words($('advice'), text(rule.tracksStock ? 'advice' : 'adviceExtra'))
    for (const el of $('kinds').children) el.setAttribute('aria-pressed', String(el.dataset.kind === kind))
  }
  function render() {
    const { step, lines } = flow.snapshot()
    const stage = steps.indexOf(step)
    const entered = [...document.querySelectorAll('#details input')].map(el => el.value)
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
    document.title = 'StockRelay · ' + text('lab')
    words($('lang'), language === 'en' ? '中文' : 'EN')
    $('lang').lang = language === 'en' ? 'zh-CN' : 'en'
    $('reset').setAttribute('aria-label', text('reset'))
    document.querySelectorAll('[data-i]').forEach(el => words(el, text(el.dataset.i)))
    document.querySelectorAll('[data-placeholder]').forEach(el => { el.placeholder = text(el.dataset.placeholder) })
    for (const key of ['role','headline','intro','badge','next']) words($(key), text(key)[stage])
    words($('editorTitle'), text('editor')[stage])
    words($('trayTitle'), text('tray')[stage])
    $('steps').replaceChildren(...steps.map((name, i) => {
      const li = block('li')
      const number = block('b')
      number.append(i < stage ? icon('check') : String(i+1))
      li.append(number, text(name))
      if (stage === i) li.setAttribute('aria-current', 'step')
      if (i < stage) li.className = 'past'
      return li
    }))
    $('kinds').replaceChildren(...Object.entries(kinds).map(([name, data]) => {
      const el = action(text(name), () => { kind = name; message(); showKind() }, data.tracksStock ? 'box' : 'tag')
      el.dataset.kind = name
      return el
    }))
    showKind()
    $('add').hidden = stage !== 0
    $('details').hidden = stage === 0
    $('details').replaceChildren()
    $('empty').hidden = !!lines.length
    $('advance').disabled = !lines.length
    $('lines').replaceChildren()
    for (const [i, line] of lines.entries()) {
      const li = block('li')
      const info = block('div', undefined, 'lineInfo')
      const quantity = amount => units(amount) + ' ' + line.unit
      info.append(block('strong', line.name), block('small', text(line.kind)))
      li.append(info, block('span', quantity(stage === 2 ? line.sent : line.count), 'change'))
      if (stage === 0) {
        const remove = action('', () => safely(() => { flow.remove(i); render(); $('item').focus() }), 'remove')
        remove.className = 'delete'
        remove.setAttribute('aria-label', text('remove') + ' ' + line.name)
        li.append(remove)
      }
      $('lines').append(li)
      if (stage === 1) {
        const row = block('div', undefined, 'deliveryRow')
        const field = block('label', text('actual'))
        const input = block('input')
        input.autocomplete = 'off'
        input.inputMode = kinds[line.kind].decimals ? 'decimal' : 'numeric'
        input.value = entered[i] ?? ''
        input.setAttribute('aria-label', line.name + ' ' + text('actual'))
        field.append(input)
        const caption = block('div', undefined, 'lineInfo')
        caption.append(block('strong', line.name), block('small', text('planned') + ' · ' + quantity(line.count)))
        row.append(caption, field)
        $('details').append(row)
      } else if (stage === 2) {
        const row = block('div', undefined, 'resultRow')
        const caption = block('div', undefined, 'lineInfo')
        caption.append(block('strong', line.name), block('small', text('left') + ' · ' + quantity(line.left)))
        row.append(caption, block('span', line.stock === null ? text('unchanged') : units(line.stock) + ' → ' + quantity(line.after), 'change'))
        $('details').append(row)
      }
    }
    if (stage === 1) $('details').append(action(text('fill'), () => {
      document.querySelectorAll('#details input').forEach((el,i) => { el.value = units(lines[i].count) })
      message()
    }, 'check'))
    if (stage === 2 && lines.some(line => line.left)) {
      $('details').append(block('p', text('fresh')), action(text('resume'), () => safely(() => { flow.resume(); transition() }), 'arrow'))
    }
  }
  function transition() {
    render()
    $('headline').focus()
    window.scrollTo(0,0)
  }
  $('add').addEventListener('submit', event => {
    event.preventDefault()
    safely(() => {
      flow.add({kind, name:$('item').value,unit:$('unit').value,available:$('available').value,planned:$('planned').value})
      $('add').reset()
      render()
      $('item').focus()
    })
  })
  $('advance').onclick = () => safely(() => {
    const current = flow.snapshot()
    if (current.step === steps[0]) {
      if ([...$('add').querySelectorAll('input:not(:disabled)')].some(el => el.value.trim())) throw Error('unadded')
      flow.assign()
    } else if (current.step === steps[1]) {
      flow.complete([...document.querySelectorAll('#details input')].map(el => el.value))
    } else {
      $('confirmReset').showModal()
      return
    }
    transition()
  })
  $('reset').onclick = () => $('confirmReset').showModal()
  $('confirmReset').onclose = () => {
    if ($('confirmReset').returnValue !== 'reset') return
    $('confirmReset').returnValue = ''
    flow = round()
    kind = Object.keys(kinds)[0]
    $('add').reset()
    message()
    transition()
  }
  $('lang').onclick = () => { language = language === 'en' ? 'zh' : 'en'; message(); render() }
  $('add').reset()
  render()
})()
