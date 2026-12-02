//! The chat's side of the window's one find row (page/find.js, above the chat): what showing it,
//! a step and closing it do here. What is found is the conversation's words (`#log`); the count
//! follows it as an answer streams in; closing gives the keys back to where they were.
import { ChatFind, type Found, pageLights } from './find'

/** Joins the chat in `document` to the find row, where the page has one. */
export function joinFindRow(document: Document): void {
  // A page served without the row (none of the app's) finds nothing.
  if (typeof findRow !== 'function') return
  const view = document.defaultView
  const scroller = () => document.getElementById('scroll')
  const find = new ChatFind(() => document.getElementById('log'), view ? pageLights(view) : null, (range) => {
    const box = scroller()?.getBoundingClientRect()
    const rect = range.getBoundingClientRect()
    if (box && rect.top >= box.top && rect.bottom <= box.bottom) return
    range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
  })
  const say = (found: Found) => {
    findCount.textContent = findField.value ? counted(found.at, found.of) : ''
  }
  // The chat grows while the row is open: its matches again once a frame at most.
  let pending = false
  const watch = new MutationObserver(() => {
    if (pending) return
    pending = true
    requestAnimationFrame(() => {
      pending = false
      if (finding()) say(find.again())
    })
  })
  let before: Element | null = null
  findRow({
    show(on) {
      findBar.hidden = !on
      if (!on) return
      before = document.activeElement
      const chat = document.getElementById('chat')
      if (chat) watch.observe(chat, { subtree: true, childList: true, characterData: true })
    },
    step(back, typing) {
      say(find.step(findField.value, back, typing))
    },
    close() {
      findBar.hidden = true
      watch.disconnect()
      find.clear()
      findCount.textContent = ''
      if (before instanceof HTMLElement && before.isConnected) before.focus()
      before = null
    },
  })
}
