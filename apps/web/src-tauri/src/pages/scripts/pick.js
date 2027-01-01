/**
 * Pick an element of a page to comment on (TERM-136): the element under the pointer outlined (a
 * frame in a closed shadow root of its own, gone when the pick ends, and unseen from a scroll or the
 * pointer's leaving until it moves over the page again,
 * nor under what the ui has over the page, `localixCovers`), a click or a tap picks it
 * and the page does not get it, Escape gives up, and so does a later pick, which takes this one's
 * outline away; the pick's end is named on no global. What was picked is posted as
 * `{"kind":"picked","ask","picked":{"element","url","title"}|null}` through `send`, the system's
 * own way back the call hands in, the element's evidence taken by `evidence`, the function the
 * call hands in too (`evidence.js`). On the Mac it runs in Localix's own content world, whose
 * message handler no script of the page can reach. Android has no such world: it runs in the
 * page's, whose own scripts share it and can send a pick of their own through the same listener;
 * the shell takes the chip's address from the page it shows, not from the post.
 */
;(function (ask, evidence, send) {
  const post = (picked) => send(JSON.stringify({ kind: 'picked', ask, picked }))
  // An earlier pick still under way is given up: its outline leaves the page, which it hears.
  for (const earlier of document.querySelectorAll('localix-pick')) earlier.remove()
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
  // The Mac's view hears the pointer where the ui stands over it too (`cover_call`).
  const covered = ({ clientX, clientY }) =>
    (globalThis.localixCovers ?? []).some(({ x, y, width, height }) => {
      const [left, top] = [clientX - x, clientY - y]
      return left >= 0 && top >= 0 && left < width && top < height
    })
  // What was under the pointer has moved, or the pointer went off the page.
  const unmark = () => {
    over = null
    frame.style.display = 'none'
  }
  const mark = (event) => {
    if (covered(event)) return unmark()
    const target = event.target
    if (!(target instanceof Element) || target === host) return
    over = target
    const box = target.getBoundingClientRect()
    Object.assign(frame.style, {
      display: 'block',
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    })
  }
  const left = (event) => {
    if (event.relatedTarget === null) unmark()
  }
  const swallow = (event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const SWALLOWED = [
    'pointerdown',
    'mousedown',
    'pointerup',
    'mouseup',
    'auxclick',
    'dblclick',
    'contextmenu',
  ]
  let gone = null
  let ended = false
  const end = (picked) => {
    if (ended) return
    ended = true
    gone?.disconnect()
    removeEventListener('mousemove', mark, true)
    removeEventListener('scroll', unmark, true)
    removeEventListener('mouseout', left, true)
    removeEventListener('click', picking, true)
    removeEventListener('keydown', key, true)
    for (const type of SWALLOWED) removeEventListener(type, swallow, true)
    host.remove()
    post(picked)
  }
  const picking = (event) => {
    // An outline taken away (a later pick) ends this pick before the click reaches the next.
    if (!host.isConnected) return end(null)
    swallow(event)
    // A comment's number pressed is the element it stands for (`marks.js`).
    const marked = document.querySelector('localix-marks')?.at?.(event.clientX, event.clientY)
    const target = marked ?? over ?? event.target
    if (!(target instanceof Element)) return end(null)
    end({ element: evidence(target), url: location.href, title: document.title })
  }
  const key = (event) => {
    if (!host.isConnected) return end(null)
    if (event.key !== 'Escape') return
    swallow(event)
    end(null)
  }
  addEventListener('mousemove', mark, true)
  addEventListener('scroll', unmark, true)
  addEventListener('mouseout', left, true)
  addEventListener('click', picking, true)
  addEventListener('keydown', key, true)
  for (const type of SWALLOWED) addEventListener(type, swallow, true)
  // The pick's end is named on no global: a later pick, or anything that takes the outline away,
  // gives it up, and only the person's click picks.
  gone = new MutationObserver(() => {
    if (!host.isConnected) end(null)
  })
  gone.observe(document.documentElement, { childList: true })
  return 'picking'
})
