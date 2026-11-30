//! Messages typed while the agent works: they wait in order and go out one per turn as each turn
//! ends. A turn that stops or fails pauses them, so nothing is sent into a conversation the person
//! has not looked at again; Send Now is the one stop that does not pause. A message is its words
//! and the refs attached to them. Merging, when the person asks, makes one message of them all.
import { uniqueRefs } from './prompt-blocks'

export function createQueue({ read, patch, ready, send }) {
  let nextId = 1
  let rushing = false
  const items = () => read().queue
  const keep = (queue) => patch({ queue, ...(queue.length ? {} : { paused: false }) })
  function take(id) {
    const item = items().find((each) => each.id === id)
    if (item) keep(items().filter((each) => each !== item))
    return item && { text: item.text, refs: item.refs || [] }
  }
  function next() {
    const [first, ...rest] = items()
    if (!first || read().paused || !ready()) return
    rushing = false
    keep(rest)
    send({ text: first.text, refs: first.refs || [] })
  }
  return {
    add({ text, refs = [] }) { patch({ queue: [...items(), { id: nextId++, text, refs }] }) },
    take,
    next,
    /** Puts `id` first and lets it go as soon as the turn ends, even an ended one. */
    rush(id) {
      const item = items().find((each) => each.id === id)
      if (!item) return
      rushing = true
      patch({ queue: [item, ...items().filter((each) => each !== item)], paused: false })
    },
    /** Every waiting message as one, in the first's place: the words in order, a blank line
     *  between them, and each ref once. One message or none stays as it is. */
    merge() {
      const all = items()
      if (all.length < 2) return
      const text = all.map((each) => each.text.trim()).filter(Boolean).join('\n\n')
      const refs = uniqueRefs(all.flatMap((each) => each.refs || []))
      patch({ queue: [{ id: all[0].id, text, refs }] })
    },
    pause() {
      if (rushing) rushing = false
      else if (items().length) patch({ paused: true })
    },
    resume() {
      patch({ paused: false })
      next()
    },
    clear() {
      rushing = false
      patch({ queue: [], paused: false })
    },
  }
}
