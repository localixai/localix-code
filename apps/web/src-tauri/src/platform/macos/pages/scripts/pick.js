/**
 * Pick an element of a page to comment on (TERM-136), run in Localix's own content world: the
 * element under the pointer outlined (a frame in a closed shadow root of its own, gone when the
 * pick ends), a click picks it and the page does not get that click, Escape gives up. What was
 * picked is posted to Localix's own message handler, which only this world can reach, as
 * `{"kind":"picked","ask","picked":{"element","url","title"}|null}`, the element its evidence as
 * `evidence`, the function the call hands in (`evidence.js`), takes it.
 */
;(function (ask, evidence) {
  const post = (picked) =>
    globalThis.webkit.messageHandlers.localixPages.postMessage(
      JSON.stringify({ kind: 'picked', ask, picked }),
    )
  globalThis.__localixPick?.(null)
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
    end({ element: evidence(target), url: location.href, title: document.title })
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
