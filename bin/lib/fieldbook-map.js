'use strict'

// Embedded verbatim in the offline fieldbook. Draws the links of each
// engagement map and handles focus, filter and search. No imports, no network,
// no record writes. Record text only ever reaches the page as textContent.
module.exports = function fieldbookMap() {
  const SVG = 'http://www.w3.org/2000/svg'
  // Each link reads from the selected item: a decision is "approved by" a
  // person, and that person "approved" the decision.
  const REVERSE = {
    'about': 'discussed in', 'accepted by': 'accepted', 'approved by': 'approved', 'changed by': 'can change',
    'decided by': 'decides', 'evidence': 'evidence for', 'means': 'uses the term', 'noticed by': 'notices first',
    'owned by': 'owns', 'related to': 'related to', 'serves': 'served by', 'signed off by': 'signs off',
    'source': 'source for', 'system of record': 'system of record for',
  }
  // Outgoing wording where the plain relation reads wrong from the item.
  const FORWARD = { 'means': 'meaning for' }
  const maps = Array.from(document.querySelectorAll('[data-map]'))
  maps.forEach(map => {
    const source = map.querySelector('.fb-map-data')
    if (!source) return
    let data
    try { data = JSON.parse(source.textContent) } catch (_) { return }
    const canvas = map.querySelector('.fb-map-canvas')
    const svg = map.querySelector('.fb-map-lines:not(.fb-map-lines-top)')
    // Highlighted links draw above the items; the rest stay behind them.
    const upper = map.querySelector('.fb-map-lines-top') || svg
    const detail = map.querySelector('.fb-map-detail')
    const hint = Array.from(detail.childNodes).map(n => n.cloneNode(true))
    const resetDetail = () => detail.replaceChildren(...hint.map(n => n.cloneNode(true)))
    const find = map.querySelector('.fb-map-find')
    const chips = Array.from(map.querySelectorAll('.fb-map-chip'))
    const nodes = new Map(Array.from(map.querySelectorAll('.fb-map-node')).map(el => [el.dataset.id, el]))
    const edges = data.edges.map(([from, rel, to, recorded, note, file]) => ({ from, rel, to, recorded: !!recorded, note, file }))
    let selected = null
    let also = []
    let paths = []

    const visible = el => el && el.offsetParent !== null
    function draw() {
      const box = canvas.getBoundingClientRect()
      if (!box.width) return
      for (const layer of [svg, upper]) { layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`); layer.replaceChildren() }
      paths = []
      for (const edge of edges) {
        const a = nodes.get(edge.from), b = nodes.get(edge.to)
        if (!visible(a) || !visible(b)) continue
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
        const ya = ra.top + ra.height / 2 - box.top, yb = rb.top + rb.height / 2 - box.top
        let d
        if (Math.abs(ra.left - rb.left) < 4) {
          // Same column: a loop on the right side.
          const x = ra.right - box.left, bend = 26 + Math.min(40, Math.abs(yb - ya) / 6)
          d = `M${x},${ya} C${x + bend},${ya} ${x + bend},${yb} ${x},${yb}`
        } else {
          const ltr = ra.left < rb.left
          const x1 = (ltr ? ra.right : ra.left) - box.left, x2 = (ltr ? rb.left : rb.right) - box.left
          const bend = Math.max(24, Math.abs(x2 - x1) * 0.45) * (ltr ? 1 : -1)
          d = `M${x1},${ya} C${x1 + bend},${ya} ${x2 - bend},${yb} ${x2},${yb}`
        }
        const path = document.createElementNS(SVG, 'path')
        path.setAttribute('d', d)
        path.setAttribute('class', 'fb-map-edge' + (edge.recorded ? '' : ' is-unconfirmed'))
        svg.appendChild(path)
        paths.push({ edge, path })
      }
      mark()
    }

    function mark() {
      const on = new Set(), near = new Set()
      const focusIds = selected ? [selected, ...also] : []
      const pressed = chips.find(c => c.getAttribute('aria-pressed') === 'true')
      const group = pressed ? pressed.dataset.filter : 'all'
      const term = find.value.trim().toLowerCase()
      if (!selected && term) {
        for (const id of nodes.keys()) if (data.nodes[id] && data.nodes[id].label.toLowerCase().includes(term)) focusIds.push(id)
      }
      if (!selected && !term && group !== 'all') {
        map.querySelectorAll('.fb-map-col').forEach(col => {
          if (col.dataset.group === group) col.querySelectorAll('.fb-map-node').forEach(el => focusIds.push(el.dataset.id))
        })
      }
      const focus = new Set(focusIds)
      const active = focus.size > 0 || !!term
      for (const { edge, path } of paths) {
        const hit = focus.has(edge.from) || focus.has(edge.to)
        path.classList.toggle('is-on', hit)
        const layer = hit ? upper : svg
        if (path.parentNode !== layer) layer.appendChild(path)
        if (hit) { near.add(edge.from); near.add(edge.to) }
      }
      if (selected) [selected, ...also].forEach(id => on.add(id))
      else focus.forEach(id => on.add(id))
      map.classList.toggle('is-focus', active)
      for (const [id, el] of nodes) {
        el.classList.toggle('is-on', on.has(id))
        el.classList.toggle('is-near', near.has(id) || focus.has(id))
        el.setAttribute('aria-pressed', String(id === selected))
      }
    }

    function el(tag, cls, text) {
      const node = document.createElement(tag)
      if (cls) node.className = cls
      if (text != null) node.textContent = text
      return node
    }
    function row(label, value) {
      const line = el('div', 'fb-map-d-row')
      line.appendChild(el('b', '', label))
      line.appendChild(document.createTextNode(value))
      return line
    }
    function show(id) {
      const info = data.nodes[id]
      if (!info) return
      selected = id
      also = []
      map.classList.toggle('has-detail', inView || expanded())
      place()
      const target = nodes.get(id)
      const col = target && target.closest('.fb-map-col')
      if (col && !visible(target)) { col.classList.add('is-open'); label(col) }
      detail.replaceChildren()
      detail.appendChild(el('div', 'fb-map-d-kind', info.type))
      detail.appendChild(el('div', 'fb-map-d-title', info.label))
      if (info.status) detail.appendChild(row('status', info.status))
      if (info.files.length) detail.appendChild(row('source', info.files.join(', ')))
      if (info.outsider) detail.appendChild(el('p', 'fb-map-d-warn', 'Named in the record but not in stakeholders.md.'))
      const list = el('ul', 'fb-map-d-links')
      const mine = edges.filter(e => e.from === id || e.to === id).sort((a, b) => (a.from === id ? 0 : 1) - (b.from === id ? 0 : 1) || Number(b.recorded) - Number(a.recorded))
      if (!mine.length) list.appendChild(el('li', 'fb-map-d-row', 'No links in the record yet.'))
      const seen = new Set()
      for (const e of mine) {
        const other = e.from === id ? e.to : e.from
        // Two rows can record the same link, or a symmetric link both ways; show it once.
        const key = [other, e.from === id ? e.rel : (REVERSE[e.rel] || e.rel), e.recorded, e.file].join('\u0000')
        if (seen.has(key)) continue
        seen.add(key)
        const li = el('li'), button = el('button')
        button.type = 'button'
        button.appendChild(el('span', 'fb-map-d-rel' + (e.recorded ? '' : ' is-unconfirmed'), (e.from === id ? (FORWARD[e.rel] || e.rel) : (REVERSE[e.rel] || e.rel)) + (e.recorded ? '' : ' · unconfirmed')))
        button.appendChild(document.createTextNode((data.nodes[other] || {}).label || other))
        if (e.note) button.appendChild(el('span', 'fb-map-d-note', e.note))
        if (e.file) button.appendChild(el('span', 'fb-map-d-src', 'from ' + e.file))
        button.addEventListener('click', () => { show(other); reveal(nodes.get(other), 'nearest') })
        li.appendChild(button)
        list.appendChild(li)
      }
      detail.appendChild(list)
      draw()
    }
    const smooth = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
    function reveal(target, block) {
      if (!target) return
      target.scrollIntoView({ behavior: smooth(), block })
      target.focus({ preventScroll: true })
    }
    function clear() {
      // Keep keyboard focus when the drawer buttons go away.
      if (selected && detail.contains(document.activeElement) && nodes.get(selected)) nodes.get(selected).focus({ preventScroll: true })
      selected = null
      also = []
      map.classList.remove('has-detail')
      detail.style.top = ''
      detail.style.maxHeight = ''
      resetDetail()
      mark()
    }

    nodes.forEach((node, id) => node.addEventListener('click', () => (selected === id ? clear() : show(id))))
    // Listen on window in the capture phase: a mouse click does not focus a
    // button in every browser, and Esc inside the map must not reach the
    // fieldbook's own search handler.
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !visible(canvas) || document.querySelector('dialog[open]')) return
      const inside = event.target instanceof Node && map.contains(event.target)
      // Esc in another field (the client search) belongs to that field.
      if (!inside && event.target instanceof Element && event.target.closest('input, textarea, select')) return
      if (inside) event.stopPropagation()
      // Esc first clears the selection or search, then leaves the expanded view.
      if (selected || find.value) { find.value = ''; clear() } else if (expanded()) setExpanded(false)
      else if (inside) clear()
    }, true)
    chips.forEach(chip => chip.addEventListener('click', () => {
      chips.forEach(c => c.setAttribute('aria-pressed', String(c === chip)))
      clear()
    }))
    find.addEventListener('input', clear)
    find.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return
      const term = find.value.trim().toLowerCase()
      const hit = Object.keys(data.nodes).find(id => data.nodes[id].label.toLowerCase().includes(term))
      if (term && hit && nodes.has(hit)) { event.preventDefault(); show(hit); nodes.get(hit).focus() }
    })
    function label(col) {
      const button = col.querySelector('.fb-map-more')
      if (!button) return
      if (!button.dataset.more) button.dataset.more = button.textContent
      button.textContent = col.classList.contains('is-open') ? 'Show fewer' : button.dataset.more
    }
    map.querySelectorAll('.fb-map-more').forEach(button => {
      button.addEventListener('click', () => {
        const col = button.closest('.fb-map-col')
        col.classList.toggle('is-open')
        label(col)
        if (selected && !visible(nodes.get(selected))) clear()
        draw()
      })
    })
    map.querySelectorAll('[data-map-show]').forEach(button => button.addEventListener('click', () => {
      const ids = button.dataset.mapShow.split(' ').filter(id => nodes.has(id))
      if (!ids.length) return
      show(ids[0])
      also = ids.slice(1)
      also.forEach(id => { const col = nodes.get(id).closest('.fb-map-col'); if (col && !visible(nodes.get(id))) { col.classList.add('is-open'); label(col) } })
      draw()
      reveal(nodes.get(ids[0]), 'center')
    }))
    // Expand: the whole map in the window, every item shown.
    const expand = map.querySelector('.fb-map-expand')
    const expanded = () => map.classList.contains('is-expanded')
    const inerted = []
    function setExpanded(on) {
      if (!expand || on === expanded()) return
      map.classList.toggle('is-expanded', on)
      document.documentElement.classList.toggle('fb-map-open', on)
      // Keep keyboard focus inside the full-window map: everything else on
      // the page is inert until it closes.
      if (on) {
        for (let node = map; node && node !== document.body; node = node.parentElement) {
          for (const sibling of node.parentElement ? node.parentElement.children : []) {
            if (sibling !== node && !sibling.inert && sibling.tagName !== 'SCRIPT' && sibling.tagName !== 'DIALOG') { sibling.inert = true; inerted.push(sibling) }
          }
        }
      } else {
        inerted.splice(0).forEach(el => { el.inert = false })
      }
      expand.setAttribute('aria-pressed', String(on))
      expand.textContent = on ? 'Close' : 'Expand'
      expand.title = on ? 'Back to the client view' : 'Show the whole map in the window'
      map.classList.toggle('has-detail', !!selected && (on || inView))
      place()
      draw()
      if (on) map.scrollTop = 0
      else map.scrollIntoView({ block: 'start' })
      expand.focus({ preventScroll: true })
    }
    if (expand) expand.addEventListener('click', () => setExpanded(!expanded()))
    window.addEventListener('hashchange', () => setExpanded(false))
    window.addEventListener('beforeprint', () => setExpanded(false))
    // Arrow keys move between items: up and down in a column, left and right
    // to the nearest item in the next column that has items.
    const cols = Array.from(map.querySelectorAll('.fb-map-col'))
    const shown = col => Array.from(col.querySelectorAll('.fb-map-node')).filter(visible)
    map.addEventListener('keydown', event => {
      const node = event.target.closest && event.target.closest('.fb-map-node')
      if (!node || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
      const col = node.closest('.fb-map-col')
      let next = null
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const list = shown(col), i = list.indexOf(node)
        next = list[i + (event.key === 'ArrowDown' ? 1 : -1)]
      } else {
        const step = event.key === 'ArrowRight' ? 1 : -1
        const y = node.getBoundingClientRect().top
        for (let c = cols.indexOf(col) + step; c >= 0 && c < cols.length && !next; c += step) {
          const list = shown(cols[c])
          if (list.length) next = list.reduce((best, n) => Math.abs(n.getBoundingClientRect().top - y) < Math.abs(best.getBoundingClientRect().top - y) ? n : best)
        }
      }
      event.preventDefault()
      if (!next) return
      next.focus()
      next.scrollIntoView({ block: 'nearest' })
    })
    // The pinned drawer only shows while the map is on screen.
    let inView = true
    if (window.IntersectionObserver) {
      new IntersectionObserver(entries => {
        inView = entries[entries.length - 1].isIntersecting
        map.classList.toggle('has-detail', (inView || expanded()) && !!selected)
        place()
      }).observe(canvas)
    }
    // Keep the pinned drawer beside the canvas: never above its top edge.
    let ticking = false
    const place = () => {
      ticking = false
      if (!map.classList.contains('has-detail') || expanded()) { detail.style.top = ''; detail.style.maxHeight = ''; return }
      const top = Math.max(84, Math.round(canvas.getBoundingClientRect().top))
      detail.style.top = top + 'px'
      detail.style.maxHeight = Math.max(160, window.innerHeight - top - 16) + 'px'
    }
    const scroller = document.querySelector('.fb-main') || window
    scroller.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(place) } }, { passive: true })
    window.addEventListener('resize', place)
    if (window.ResizeObserver) new ResizeObserver(() => draw()).observe(canvas)
    window.addEventListener('hashchange', () => setTimeout(draw, 0))
    draw()
  })
}
