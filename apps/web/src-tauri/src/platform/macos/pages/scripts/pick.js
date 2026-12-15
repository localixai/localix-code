/**
 * Pick an element of a page to comment on (TERM-136), run in Localix's own content world: the
 * element under the pointer outlined (a frame in a closed shadow root of its own, gone when the
 * pick ends), a click picks it and the page does not get that click, Escape gives up. What was
 * picked is posted to Localix's own message handler, which only this world can reach, as
 * `{"kind":"picked","ask","picked":{"element","url"}|null}`; the element named as the hands'
 * outline names a control: its role, then its name in quotes.
 */
;(function (ask) {
  const post = (picked) =>
    globalThis.webkit.messageHandlers.localixPages.postMessage(
      JSON.stringify({ kind: 'picked', ask, picked }),
    )
  globalThis.__localixPick?.(null)
  const ROLES = {
    A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', IMG: 'img',
    H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading',
    NAV: 'navigation', MAIN: 'main', FORM: 'form', TABLE: 'table', LI: 'listitem',
    UL: 'list', OL: 'list', P: 'paragraph', DIALOG: 'dialog', LABEL: 'label',
  }
  const INPUTS = {
    checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button', reset: 'button',
    range: 'slider', search: 'searchbox', number: 'spinbutton',
  }
  const roleOf = (el) => {
    const said = el.getAttribute('role')?.trim().split(/\s+/)[0]
    if (said) return said
    if (el.tagName === 'INPUT') return INPUTS[el.type] ?? 'textbox'
    if (el.tagName === 'A' && !el.hasAttribute('href')) return 'generic'
    return ROLES[el.tagName] ?? 'generic'
  }
  const clipped = (text) => {
    const one = text.replace(/\s+/g, ' ').trim()
    return one.length > 80 ? `${one.slice(0, 79)}…` : one
  }
  const nameOf = (el) => {
    const label = el.getAttribute('aria-label')
    if (label?.trim()) return clipped(label)
    const by = el.getAttribute('aria-labelledby')
    if (by) {
      const text = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
      if (text.trim()) return clipped(text)
    }
    if (el.labels?.length) return clipped([...el.labels].map((one) => one.textContent ?? '').join(' '))
    for (const attribute of ['alt', 'title', 'placeholder']) {
      const value = el.getAttribute(attribute)
      if (value?.trim()) return clipped(value)
    }
    return clipped(el.innerText ?? el.textContent ?? '')
  }
  const host = document.createElement('localix-pick')
  const root = host.attachShadow({ mode: 'closed' })
  const frame = document.createElement('div')
  frame.style.cssText =
    'position:fixed;pointer-events:none;z-index:2147483647;display:none;box-sizing:border-box;' +
    'border:2px solid rgb(10 132 255);border-radius:3px;background:rgb(10 132 255 / 10%)'
  root.append(frame)
  host.style.cssText = 'all:initial'
  document.documentElement.append(host)
  let over = null
  const mark = (event) => {
    const target = event.target
    if (!(target instanceof Element) || target === host) return
    over = target
    const box = target.getBoundingClientRect()
    Object.assign(frame.style, {
      display: 'block', left: `${box.left}px`, top: `${box.top}px`,
      width: `${box.width}px`, height: `${box.height}px`,
    })
  }
  const swallow = (event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const SWALLOWED = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick', 'dblclick', 'contextmenu']
  const end = (picked) => {
    removeEventListener('mousemove', mark, true)
    removeEventListener('click', picking, true)
    removeEventListener('keydown', key, true)
    for (const type of SWALLOWED) removeEventListener(type, swallow, true)
    host.remove()
    globalThis.__localixPick = null
    post(picked)
  }
  const picking = (event) => {
    swallow(event)
    const target = over ?? event.target
    if (!(target instanceof Element)) return end(null)
    const name = nameOf(target)
    end({ element: `${roleOf(target)} "${name}"`, url: location.href })
  }
  const key = (event) => {
    if (event.key !== 'Escape') return
    swallow(event)
    end(null)
  }
  addEventListener('mousemove', mark, true)
  addEventListener('click', picking, true)
  addEventListener('keydown', key, true)
  for (const type of SWALLOWED) addEventListener(type, swallow, true)
  globalThis.__localixPick = end
  return 'picking'
})
