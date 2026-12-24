/**
 * The person's comments shown where they are (TERM-173): a number at the corner of each element
 * commented on, and an outline round the one being written about (`on`), which is brought into
 * sight as the keyboard takes its room. They lie in a closed shadow root of their own over the
 * page, take no press, and follow the page as it scrolls, resizes and changes: an element is found
 * by its selector, again when the page drew it anew, and one that is gone shows nothing. Called
 * again, the marks before go; with none and no `on`, nothing is left in the page. The pick
 * (`pick.js`) asks `at` whose number stands at a point: a number of a small element hangs out of it.
 * Where the element written about stands is told through `post` each time it changes, so the note is
 * drawn at it: `{"kind":"stands","on","box"|null,"width"}`, the page's own viewport's width.
 */
;(function ({ marks, on }, post) {
  for (const earlier of document.querySelectorAll('localix-marks')) earlier.remove()
  if (marks.length === 0 && on === null) return 'none'
  const SIZE = 22
  const EDGE = 2
  const host = document.createElement('localix-marks')
  host.style.cssText = 'all:initial'
  const root = host.attachShadow({ mode: 'closed' })
  const add = (css) => {
    const one = document.createElement('div')
    one.style.cssText = `position:fixed;pointer-events:none;box-sizing:border-box;display:none;${css}`
    root.append(one)
    return one
  }
  const outline = add(
    'z-index:2147483646;border:2px solid rgb(10 132 255);border-radius:4px;' +
      'background:rgb(10 132 255 / 10%)',
  )
  const find = (selector) => {
    try {
      return document.querySelector(selector)
    } catch {
      return null
    }
  }
  const pins = marks.map(({ n, selector }) => {
    const pin = add(
      `z-index:2147483647;width:${SIZE}px;height:${SIZE}px;border:2px solid #fff;border-radius:50%;` +
        'background:rgb(10 132 255);color:#fff;font:600 12px/18px system-ui,sans-serif;' +
        'text-align:center;box-shadow:0 1px 4px rgb(0 0 0 / 40%)',
    )
    pin.textContent = String(n)
    return { pin, selector, element: null, left: 0, top: 0, shown: false }
  })
  let written = null
  let stood = ''
  const tell = (box) => {
    const at = box && { x: box.left, y: box.top, width: box.width, height: box.height }
    const said = JSON.stringify({ kind: 'stands', on, box: at, width: innerWidth })
    if (said === stood) return
    stood = said
    post?.(said)
  }
  const boxOf = (element) => {
    const box = element?.getBoundingClientRect()
    return box && box.width > 0 && box.height > 0 ? box : null
  }
  const draw = () => {
    for (const one of pins) {
      if (!one.element?.isConnected) one.element = find(one.selector)
      const box = boxOf(one.element)
      one.shown = box !== null
      one.pin.style.display = one.shown ? 'block' : 'none'
      if (box === null) continue
      one.left = Math.min(Math.max(box.right - SIZE / 2, EDGE), innerWidth - SIZE - EDGE)
      one.top = box.top < SIZE / 2 && box.bottom > 0 ? EDGE : box.top - SIZE / 2
      one.pin.style.left = `${one.left}px`
      one.pin.style.top = `${one.top}px`
    }
    if (on !== null && !written?.isConnected) written = find(on)
    const box = boxOf(written)
    outline.style.display = box === null ? 'none' : 'block'
    if (on !== null) tell(box)
    if (box === null) return
    outline.style.left = `${box.left}px`
    outline.style.top = `${box.top}px`
    outline.style.width = `${box.width}px`
    outline.style.height = `${box.height}px`
  }
  let frame = 0
  const soon = () => {
    if (frame !== 0) return
    frame = requestAnimationFrame(() => {
      frame = 0
      draw()
    })
  }
  const sized = () => {
    written?.scrollIntoView({ block: 'nearest' })
    draw()
  }
  host.at = (x, y) =>
    pins.find(
      (one) => one.shown && Math.hypot(x - one.left - SIZE / 2, y - one.top - SIZE / 2) <= SIZE,
    )?.element ?? null
  addEventListener('scroll', soon, true)
  addEventListener('resize', sized)
  const changes = new MutationObserver(() => {
    if (host.isConnected) return soon()
    changes.disconnect()
    cancelAnimationFrame(frame)
    removeEventListener('scroll', soon, true)
    removeEventListener('resize', sized)
  })
  document.documentElement.append(host)
  changes.observe(document.documentElement, { childList: true, subtree: true, attributes: true })
  draw()
  return 'marked'
})
