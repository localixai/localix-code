/**
 * The drawer's two pages, Chats and Files, side by side in one row the browser scrolls and snaps:
 * a swipe moves between them with the finger, a tap on a tab slides there. The line under the
 * tabs follows the row as it scrolls, between the two words' widths, and the word of the page
 * shown takes the text's colour. Past the last page a swipe is the drawer's own: it follows the
 * finger and closes (`drawer-gesture.ts`, a list keeps a swipe only while it can scroll on).
 */
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { feel } from './haptics.ts'

export interface Page {
  readonly id: string
  readonly label: string
  readonly body: ReactNode
}

/** Where the line under the tabs stands for a scroll of `at` pages: between two tabs' boxes. */
export function lineAt(
  boxes: readonly { readonly left: number; readonly width: number }[],
  at: number,
): { readonly left: number; readonly width: number } {
  const last = boxes.length - 1
  const clamped = Math.min(Math.max(at, 0), Math.max(last, 0))
  const from = boxes[Math.floor(clamped)]
  const to = boxes[Math.min(Math.ceil(clamped), last)]
  if (from === undefined || to === undefined) return { left: 0, width: 0 }
  const part = clamped - Math.floor(clamped)
  return {
    left: from.left + (to.left - from.left) * part,
    width: from.width + (to.width - from.width) * part,
  }
}

function useLine(
  row: React.RefObject<HTMLDivElement | null>,
  tabs: React.RefObject<HTMLDivElement | null>,
) {
  const line = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState(0)
  const place = useCallback(() => {
    const scroller = row.current
    const bar = tabs.current
    if (!scroller || !bar || !line.current) return
    const at = scroller.scrollLeft / Math.max(scroller.clientWidth, 1)
    const boxes = [...bar.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => ({
      left: tab.offsetLeft,
      width: tab.offsetWidth,
    }))
    const { left, width } = lineAt(boxes, at)
    line.current.style.transform = `translateX(${left}px)`
    line.current.style.width = `${width}px`
    setShown(Math.round(at))
  }, [row, tabs])
  useEffect(place, [place])
  return { line, shown, place }
}

export function DrawerPages({ pages }: { readonly pages: readonly Page[] }) {
  const row = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const { line, shown, place } = useLine(row, tabs)
  // A page turned to, by a tab or a swipe, is a choice the hand feels; the first is none.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else feel('choice')
  }, [shown])
  const go = (index: number): void => {
    const scroller = row.current
    if (scroller) scroller.scrollTo({ left: index * scroller.clientWidth, behavior: 'smooth' })
  }
  return (
    <>
      <div ref={tabs} role="tablist" aria-label="Drawer" className="phone-tabs">
        {pages.map((page, index) => (
          <button
            key={page.id}
            type="button"
            role="tab"
            id={`phone-tab-${page.id}`}
            aria-controls={`phone-page-${page.id}`}
            aria-selected={shown === index}
            className="phone-tab"
            onClick={() => go(index)}
          >
            {page.label}
          </button>
        ))}
        <span ref={line} aria-hidden="true" className="phone-tab-line" />
      </div>
      <div ref={row} className="phone-pages" onScroll={place}>
        {pages.map((page, index) => (
          <section
            key={page.id}
            id={`phone-page-${page.id}`}
            role="tabpanel"
            aria-labelledby={`phone-tab-${page.id}`}
            inert={shown !== index}
            className="phone-page"
          >
            {page.body}
          </section>
        ))}
      </div>
    </>
  )
}
