/**
 * Runs in the film's stage (`site-film.ts`): writes down everything that changes on the page, by the time it changed, so that the same page
 * can be played without its scripts (`film-play.js`). A node is written once as `[number, tag, attributes, children]`, or `[number, text]`, and by
 * its number after that. What changes: `a` an attribute, `t` a text, `c` what stands in a node now, `s` how far it is scrolled, `h` what the
 * pointer is over, `p` where the pointer is, `d` it is pressed, `q` the story's own word.
 */
window.startFilm = () => {
  const ids = new WeakMap()
  let last = 0
  const began = performance.now()
  const out = []
  const now = () => Math.round(performance.now() - began)
  const write = (kind, ...what) => out.push([now(), kind, ...what])

  const whole = (node) => {
    ids.set(node, (last += 1))
    const id = last
    if (node.nodeType === Node.TEXT_NODE) return [id, node.data]
    const attributes = Object.fromEntries(
      [...node.attributes].map(({ name, value }) => [name, value]),
    )
    const children = [...node.childNodes].filter(isKept).map(whole)
    return [id, node.localName, attributes, children]
  }
  const isKept = (node) => node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE
  const named = (node) => ids.get(node) ?? whole(node)

  const root = document.getElementById('root')
  const first = whole(root)
  new MutationObserver((records) => {
    const stands = new Set()
    for (const { type, target, attributeName } of records) {
      // What came and went at once, or came just now and is written whole with its parent.
      if (!target.isConnected || !ids.has(target)) continue
      if (type === 'attributes')
        write('a', ids.get(target), attributeName, target.getAttribute(attributeName))
      else if (type === 'characterData') write('t', ids.get(target), target.data)
      else stands.add(target)
    }
    for (const node of stands)
      write('c', ids.get(node), [...node.childNodes].filter(isKept).map(named))
  }).observe(root, { attributes: true, childList: true, characterData: true, subtree: true })

  addEventListener(
    'scroll',
    ({ target }) => ids.has(target) && write('s', ids.get(target), Math.round(target.scrollTop)),
    true,
  )
  let over = ''
  addEventListener('mousemove', ({ clientX, clientY }) => {
    write('p', clientX, clientY)
    const under = []
    for (
      let node = document.elementFromPoint(clientX, clientY);
      node && node !== root;
      node = node.parentElement
    )
      if (ids.has(node)) under.push(ids.get(node))
    if (`${under}` === over) return
    over = `${under}`
    write('h', under)
  })
  addEventListener('mousedown', () => write('d'))
  window.says = (word) => write('q', word)
  window.endFilm = () => ({ first, out, long: now() })
}
