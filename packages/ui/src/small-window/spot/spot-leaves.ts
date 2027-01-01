/**
 * What the window showed goes away with it. As it folds, its page has nothing of the chat any more, while the shell still fades the window
 * it was in: the last picture of the chat stays in its place for that long, and the shelf is drawn only then. Where no shell fades anything the shelf is
 * there at once. It is a copy of the drawn page and no part of the window: what was open is over by then, with its keys and its
 * microphone.
 */
import type { RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** As long as the shell fades the window (`plugins/macos/src/card/glides.rs`, `Way::Fold`). */
const GOES_MS = 130
/** What scrolls in the window: a copy begins at its top. */
const SCROLLS = '.lx-scroller'
const ROOM = '.lx-spot-room'

const isFaded = (): boolean => 'card' in document.documentElement.dataset

interface Picture {
  readonly node: HTMLElement
  readonly scrolled: readonly number[]
}

/** The last picture taken in each room, from when its part is taken out of the page until the rest is drawn. */
const taken = new WeakMap<Element, Picture>()

/** A copy of `shown` on its own ground, which has a say in how it looks. */
function pictureOf(shown: HTMLElement, ground: HTMLElement): Picture {
  const node = ground.cloneNode(false) as HTMLElement
  node.append(shown.cloneNode(true))
  node.classList.add('lx-spot-leaves')
  const { width, height } = shown.getBoundingClientRect()
  Object.assign(node.style, { width: `${width}px`, height: `${height}px` })
  node.inert = true
  node.setAttribute('aria-hidden', 'true')
  return { node, scrolled: Array.from(shown.querySelectorAll(SCROLLS), (part) => part.scrollTop) }
}

function stands(room: Element, { node, scrolled }: Picture): void {
  room.append(node)
  node.querySelectorAll(SCROLLS).forEach((part, at) => {
    part.scrollTop = scrolled[at] ?? 0
  })
  // What came into the page moving, comes so again with a copy of it.
  for (const moves of node.getAnimations({ subtree: true })) moves.cancel()
}

/** The box of the chat in the window: its picture is taken as that is taken out of the page. */
export function usePictured<T extends HTMLElement>(): RefObject<T | null> {
  const box = useRef<T>(null)
  useLayoutEffect(() => {
    const shown = box.current
    return () => {
      const [room, ground] = [shown?.closest(ROOM), shown?.parentElement]
      if (shown && room && ground && isFaded()) taken.set(room, pictureOf(shown, ground))
    }
  }, [])
  return box
}

/** A chat is not waited for longer: the window says for itself that one is on its way. */
const COMES_MS = 400

/** Whether the window is drawn folded: as what it showed has gone, which until then stands in the room it returns the box of, and, as it opens, until
 *  its chat has come (`isComing`): what was pressed stays as it is for that moment, and no other chat is seen first. */
export function useFolded(
  isGone: boolean,
  isComing: boolean,
): {
  readonly room: RefObject<HTMLDivElement | null>
  readonly isFolded: boolean
} {
  const room = useRef<HTMLDivElement>(null)
  const [isFolded, setFolded] = useState(isGone)
  const leaves = isGone && !isFolded
  const stays = isFolded && isComing && !isGone
  if (isFolded && !isGone && !stays) setFolded(false)
  if (leaves && !isFaded()) setFolded(true)
  useLayoutEffect(() => {
    const at = room.current
    const picture = at === null ? undefined : taken.get(at)
    if (at === null) return undefined
    taken.delete(at)
    if (!leaves || picture === undefined) return undefined
    stands(at, picture)
    return () => picture.node.remove()
  }, [leaves])
  useEffect(() => {
    if (!leaves) return undefined
    const timer = setTimeout(() => setFolded(true), GOES_MS)
    return () => clearTimeout(timer)
  }, [leaves])
  useEffect(() => {
    if (!stays) return undefined
    const timer = setTimeout(() => setFolded(false), COMES_MS)
    return () => clearTimeout(timer)
  }, [stays])
  return { room, isFolded: isFolded && (isGone || stays) }
}
