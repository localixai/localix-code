/**
 * Plays the film in its own page (`site-film.ts` puts this and `FILM` there): the page as it began, and each change at its time
 * (`film-record.js`). The page around it says `play` and `seek` to a time, and is told the story's words with their times, and the time as it
 * goes. At its end it begins again.
 */
const SVG = 'http://www.w3.org/2000/svg'
const { first, out, long } = FILM
const stage = document.getElementById('stage')
const hand = document.getElementById('hand')
let nodes = new Map()
let at = 0
let next = 0
let before = null
let over = []

const tell = (what) => parent.postMessage({ film: true, ...what }, '*')
const put = (node, name, value) =>
  value === null ? node.removeAttribute(name) : node.setAttribute(name, value)

function made(what, space) {
  const [id, tag, attributes, children] = what
  if (attributes === undefined) {
    const text = document.createTextNode(tag)
    nodes.set(id, text)
    return text
  }
  const own = tag === 'svg' ? SVG : space
  const node = own ? document.createElementNS(own, tag) : document.createElement(tag)
  nodes.set(id, node)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  for (const child of children) node.append(made(child, tag === 'foreignObject' ? null : own))
  return node
}

/** What stands in a node now: what was there stays, what left goes. */
function stand(node, children) {
  const space = node.namespaceURI === SVG ? SVG : null
  const wanted = children.map((child) =>
    typeof child === 'number' ? nodes.get(child) : made(child, space),
  )
  for (const child of [...node.childNodes]) if (!wanted.includes(child)) child.remove()
  wanted.forEach(
    (child, index) =>
      child &&
      node.childNodes[index] !== child &&
      node.insertBefore(child, node.childNodes[index] ?? null),
  )
}

const DO = {
  a: (id, name, value) => put(nodes.get(id), name, value),
  t: (id, text) => void (nodes.get(id).data = text),
  c: (id, children) => stand(nodes.get(id), children),
  s: (id, top) => void (nodes.get(id).scrollTop = top),
  h: (ids) => {
    for (const node of over) node.classList?.remove('is-over')
    over = ids.map((id) => nodes.get(id)).filter(Boolean)
    for (const node of over) node.classList.add('is-over')
  },
  p: (x, y) => void (hand.style.transform = `translate(${x}px,${y}px)`),
  d: () =>
    hand.firstElementChild?.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(.82)' }, { transform: 'scale(1)' }],
      240,
    ),
  // The story's words are told all at once, with their times.
  q: () => undefined,
}

function start() {
  nodes = new Map()
  over = []
  at = 0
  next = 0
  stage.replaceChildren(made(first, null))
}

/** Everything that has changed by this time. */
function go(to) {
  for (; next < out.length && out[next][0] <= to; next += 1) {
    const [, kind, ...what] = out[next]
    DO[kind](...what)
    // A class the page itself changed has lost ours.
    if (kind === 'a' && what[1] === 'class') for (const node of over) node.classList.add('is-over')
  }
  at = to
}

function seek(to) {
  if (to < at) start()
  go(Math.min(to, long))
  tell({ at, long })
}

let told = 0
function frame(time) {
  if (before === null) return
  const passed = Math.min(time - before, 100)
  before = time
  if (at + passed >= long) {
    start()
    go(0)
  } else go(at + passed)
  if (Math.abs(at - told) > 60) tell({ at: (told = at), long })
  requestAnimationFrame(frame)
}

addEventListener('message', ({ source, data }) => {
  if (source !== parent) return
  // The page around came to life after this one had spoken.
  if (data?.where === true) tell({ words, at, long })
  if (typeof data?.seek === 'number') seek(data.seek)
  if (data?.play === true && before === null) {
    before = performance.now()
    requestAnimationFrame(frame)
  }
  if (data?.play === false) before = null
})
start()
// A picture of it names the time it is of: `film.html#at=2400`, and `&bare` has no pointer on it.
const asked = new URLSearchParams(location.hash.slice(1))
if (asked.has('bare')) hand.remove()
go(Number(asked.get('at') ?? 0))
const words = out.filter(([, kind]) => kind === 'q').map(([time, , word]) => [time, word])
tell({ words, at, long })
