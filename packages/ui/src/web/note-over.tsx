/**
 * The note on an element, written at the element itself, over the page (TERM-173), where the
 * platform cuts the page for it (`page-layers.ts`): it follows its element as the page scrolls.
 * Nothing of the ui is seen outside the opening, so the note is one plain rounded shape with no
 * shadow of its own.
 */
import type { ReactNode, RefObject } from 'react'
import { useLayoutEffect, useRef } from 'react'

import { onLayout } from '../motion/glide.ts'
import type { Box } from './note-place.ts'
import { notePlace } from './note-place.ts'
import { placeAgain } from './page-place.ts'
import type { Writing } from './use-comments.ts'
import type { PageOver, PageStands } from './web-pages.ts'

/** The space round the note, as the styles say it (`--lx-space-2`). */
const gapOf = (note: Element): number => Number.parseFloat(getComputedStyle(note).marginTop) || 0

/** Where the picked element stood as it was picked. */
const picked = ({ picked: { element } }: Writing): PageStands => ({
  on: element.selector ?? '',
  box: element.box,
  width: element.viewport.width,
})

export function NoteOver(props: {
  readonly over: PageOver
  readonly page: string
  readonly writing: Writing
  /** The page's own rectangle in the slot, which holds both. */
  readonly frame: RefObject<HTMLElement | null>
  readonly children: ReactNode
}) {
  const { over, page, writing, frame } = props
  const note = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const own = note.current
    const at = frame.current
    const slot = at?.parentElement
    if (own === null || at === null || slot === null || slot === undefined) return undefined
    let stands = picked(writing)
    const lay = () => {
      if (stands.box === null || stands.width <= 0) return
      const room = slot.getBoundingClientRect()
      const drawn = at.getBoundingClientRect()
      const scale = drawn.width / stands.width
      const { x, y, width, height } = stands.box
      const element: Box = {
        x: drawn.left - room.left + x * scale,
        y: drawn.top - room.top + y * scale,
        width: width * scale,
        height: height * scale,
      }
      const to = notePlace(element, own.getBoundingClientRect(), room, gapOf(own))
      own.style.translate = `${to.x}px ${to.y}px`
      placeAgain()
    }
    lay()
    const sized = new ResizeObserver(lay)
    for (const each of [own, at, slot]) sized.observe(each)
    const stop = onLayout(lay)
    const deaf = over.stands(page, (now) => {
      // Told late of the element before this one, or gone from the page: the note stays.
      if (now.on !== stands.on || now.box === null) return
      stands = now
      lay()
    })
    return () => {
      sized.disconnect()
      stop()
      deaf()
    }
  }, [over, page, frame, writing.picked])
  return (
    <div ref={note} className="lx-web-over" data-lx-over="">
      {props.children}
    </div>
  )
}
