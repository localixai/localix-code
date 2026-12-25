/**
 * The live frame's own script, put into its page as it stands (`site-frames.ts`): a press turns to
 * the moment it leads to; `MOMENTS` is the story (`site-moments.ts`), in the order it is drawn.
 */
const PRESSED = 'button,a,[role=tab],[role=button],[role=option],[role^=menuitem],[role=treeitem]'
const drawn = [...document.querySelectorAll('.moment')]
const at = (name) => MOMENTS.findIndex((one) => one.name === name)
/** The moment of the task's own chat the person last saw, and the chat they last saw. */
let story = MOMENTS[0].name
/** The task's own moments: the ones another device on the same chat sees too. */
const TASK = ['work', 'ask', 'run', 'done', 'refused']
let chat = story
let now = -1
let timer = 0

const nameOf = (node) => (node.getAttribute('aria-label') ?? node.textContent).trim()
const tell = (what) => parent.postMessage({ live: document.title, ...what }, '*')
const controls = () => [...drawn[now].querySelectorAll(PRESSED)]
const nextOne = () => {
  const { next } = MOMENTS[now]
  return next && controls().find((node) => new RegExp(next).test(nameOf(node)))
}

/** Turns to a moment; false where it is the one shown. */
function show(name) {
  const to = at({ back: chat, story }[name] ?? name)
  if (to < 0 || to === now) return false
  clearTimeout(timer)
  now = to
  drawn.forEach((one, index) => {
    one.toggleAttribute('data-on', index === to)
    one.inert = index !== to
  })
  for (const one of drawn[to].querySelectorAll('[data-rest]')) one.scrollTop = one.scrollHeight
  const { name: shown, follows, ways = [] } = MOMENTS[to]
  if (TASK.includes(shown)) story = shown
  if (/^(work|ask|run|done|refused|new|other)/.test(shown)) chat = shown
  if (follows) timer = setTimeout(show, 2200, follows)
  tell({ shown })
  return true
}

/** Lets the control that goes on with the story be seen. */
function hint() {
  const node = nextOne()
  if (!node) return
  node.classList.remove('hint')
  void node.offsetWidth
  node.classList.add('hint')
}

for (const one of drawn)
  for (const node of one.querySelectorAll('[contenteditable]'))
    node.removeAttribute('contenteditable')
addEventListener('click', (event) => {
  event.preventDefault()
  const node = event.target.closest(PRESSED)
  const name = node ? nameOf(node) : ''
  const way = node && (MOMENTS[now].ways ?? []).find(([pattern]) => new RegExp(pattern).test(name))
  if (way && show(way[1])) return
  hint()
  tell({ stray: true })
})
addEventListener('message', (event) => {
  if (event.source !== parent) return
  const { show: asked, follow, where } = event.data ?? {}
  // The page around came to life after this one had said where it stands.
  if (where === true && now >= 0) tell({ shown: MOMENTS[now].name })
  if (typeof asked === 'string') show(asked)
  // The other device's word: seen here at once, or once the person is back in that chat.
  if (typeof follow !== 'string') return
  if (now < 0 || TASK.includes(MOMENTS[now].name)) show(follow)
  else {
    if (chat === story) chat = follow
    story = follow
  }
})
show(location.hash.slice(1) || MOMENTS[0].name)
