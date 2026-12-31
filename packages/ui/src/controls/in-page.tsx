/**
 * A panel as a page of its window: in a window no larger than what it holds nothing has room to
 * float over the rest, so where a window gives a place for it (`PanelPage`) each panel takes that
 * window whole, one at a time, under a line that names it and goes back.
 */
import type { PointerEvent, ReactNode, Ref } from 'react'
import { createContext, use, useCallback, useRef } from 'react'

import { Codicon } from '../icons/icon.tsx'

/** Where the window's panels are drawn; null, they float. */
export const PanelPage = createContext<HTMLElement | null>(null)

/** Whether a panel may open by pointing alone. Not where panels are pages: one stands in place of what is pointed at, which
 *  shuts it, brings that back under the pointer and opens it again, over and over. There a press opens it. */
export const usePointing = (): boolean => use(PanelPage) === null

/** Calls `enter` once as a mouse comes to a thing, and `leave` as it goes. A thing that came under a mouse at rest, because
 *  something on the page went or moved, is not pointed at: the browser says then that the mouse is over it, and never that it
 *  moved. Nor is one under a finger, which leaves it before each press: that would shut what the press is to shut. */
export function usePointerAt(enter: () => void, leave: () => void) {
  const isAt = useRef(false)
  return {
    onPointerMove: ({ pointerType }: PointerEvent): void => {
      if (isAt.current || pointerType !== 'mouse') return
      isAt.current = true
      enter()
    },
    onPointerLeave: (): void => {
      if (!isAt.current) return
      isAt.current = false
      leave()
    },
  }
}

/**
 * `run`, which gives the focus to something behind the panels: at once where they float, and where
 * they are pages in the next frame, since what they stand in place of takes no focus before.
 */
export function useOncePanelGone(run: () => void): () => void {
  const pages = use(PanelPage) !== null
  return useCallback(() => {
    if (pages) requestAnimationFrame(run)
    else run()
  }, [pages, run])
}

export function InPage(props: {
  readonly ref?: Ref<HTMLDivElement>
  readonly title: string
  readonly className: string
  readonly back: () => void
  readonly children: ReactNode
}) {
  const { ref, title, className, back, children } = props
  return (
    <div ref={ref} className={`lx-in-page ${className}`} role="group" aria-label={title}>
      <button
        type="button"
        tabIndex={-1}
        className="lx-option-back"
        aria-label={`Back from ${title}`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={back}
      >
        <Codicon name="arrow-left" size={14} />
        <span>{title}</span>
      </button>
      {children}
    </div>
  )
}
