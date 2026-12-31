/**
 * What the window showed goes away with it. As it folds, or a question in it is answered, the page draws the button alone at once,
 * and the shell cuts the window down to that in a fifth of a second: the words were gone before the window had moved, and an
 * empty one shrank. So the last picture of them stays where they were, under the button and out of reach, and fades while the
 * window's edge comes over it. Where less motion is asked for the shell cuts at once, and nothing stays. It is a copy of the
 * drawn page and no part of the window: what was open is over by then, with its keys and its microphone.
 */
import type { RefObject } from 'react'
import { useLayoutEffect, useRef } from 'react'

import { matches } from '../lib/screen.ts'

/** As long as the shell takes to cut the window down (`plugins/macos/src/card/moves.rs`). */
const GOES_MS = 200
const CALM_QUERY = '(prefers-reduced-motion: reduce)'
/** What scrolls in the window: a copy begins at its top. */
const SCROLLS = '.lx-scroller'
const ROOM = '.lx-spot-room'

/** Whether a shell cuts the window: elsewhere it is as large as what is drawn in it. */
const isCut = (): boolean => 'card' in document.documentElement.dataset && !matches(CALM_QUERY)

interface Picture {
  readonly node: HTMLElement
  readonly scrolled: readonly number[]
}

/** The last picture taken in each room, from when its part is taken out of the page until the rest is drawn. */
const taken = new WeakMap<Element, Picture>()

/** A copy of `shown` on its own ground, which has a say in how it looks. */
function pictureOf(shown: HTMLElement, ground: HTMLElement, room: Element): Picture {
  const node = ground.cloneNode(false) as HTMLElement
  node.append(shown.cloneNode(true))
  const [at, all] = [shown.getBoundingClientRect(), room.getBoundingClientRect()]
  node.classList.add('lx-spot-leaves')
  Object.assign(node.style, {
    width: `${at.width}px`,
    height: `${at.height}px`,
    // It stays by the corner that the window keeps.
    insetInlineEnd: `${all.right - at.right}px`,
    insetBlockEnd: `${all.bottom - at.bottom}px`,
  })
  node.inert = true
  node.setAttribute('aria-hidden', 'true')
  return { node, scrolled: Array.from(shown.querySelectorAll(SCROLLS), (part) => part.scrollTop) }
}

function fades(room: Element, { node, scrolled }: Picture): HTMLElement {
  // Before the button, which so lies over it.
  room.prepend(node)
  node.querySelectorAll(SCROLLS).forEach((part, at) => {
    part.scrollTop = scrolled[at] ?? 0
  })
  // What came into the page moving, comes so again with a copy of it.
  for (const moves of node.getAnimations({ subtree: true })) moves.cancel()
  node.animate({ opacity: [1, 0] }, { duration: GOES_MS, easing: 'ease-in' }).onfinish = () =>
    node.remove()
  return node
}

/** The box of a part of the window: its picture is taken as that is taken out of the page. */
export function usePictured<T extends HTMLElement>(): RefObject<T | null> {
  const box = useRef<T>(null)
  useLayoutEffect(() => {
    const shown = box.current
    return () => {
      const [room, ground] = [shown?.closest(ROOM), shown?.parentElement]
      if (shown && room && ground && isCut()) taken.set(room, pictureOf(shown, ground, room))
    }
  }, [])
  return box
}

/** Shows what went out of that room just now, where the button alone is left (`rests`), until it has faded or something is
 *  open there again. */
export function useLeaves(box: RefObject<HTMLElement | null>, rests: boolean): void {
  const goes = useRef<HTMLElement | null>(null)
  // After each drawing: what goes out for something else to take its place leaves nothing.
  useLayoutEffect(() => {
    const room = box.current
    const picture = room === null ? undefined : taken.get(room)
    if (room !== null) taken.delete(room)
    if (rests && picture === undefined) return
    goes.current?.remove()
    goes.current = rests && room !== null && picture ? fades(room, picture) : null
  })
}
