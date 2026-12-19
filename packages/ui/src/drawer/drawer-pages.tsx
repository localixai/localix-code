/**
 * The phone drawer's pages (the chats, the files, Git, the terminals: what its host has) side by
 * side in one row the browser scrolls and snaps: a swipe moves between them with the finger, a tap
 * on a tab slides there. The line under the tabs follows the row as it scrolls, between the
 * words' widths, and the word of the page shown takes the text's colour. Past the last page a
 * swipe is the drawer's own: it follows the finger and closes (`lib/drawer-pull.ts`, the phone
 * app's sheet drag; a row keeps a swipe only while it can scroll on).
 */
import type { ReactNode, RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { feelTouch } from '../lib/feel.ts'

export interface DrawerPage {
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
  row: RefObject<HTMLDivElement | null>,
  tabs: RefObject<HTMLDivElement | null>,
  count: number,
) {
  const line = useRef<HTMLSpanElement>(null)
  const boxes = useRef<{ readonly left: number; readonly width: number }[]>([])
  const raf = useRef<number | null>(null)
  const [shown, setShown] = useState(0)
  // Paint the indicator with a compositor-only transform so scrolling never forces layout or
  // width repaints; tab offsets are cached and refreshed only on mount, tab change or resize.
  const draw = useCallback(() => {
    const scroller = row.current
    const indicator = line.current
    if (!scroller || !indicator) return
    const at = scroller.scrollLeft / Math.max(scroller.clientWidth, 1)
    const { left, width } = lineAt(boxes.current, at)
    indicator.style.transform = `translate3d(${left}px, 0, 0) scaleX(${width})`
    const next = Math.round(at)
    setShown((prev) => (prev === next ? prev : next))
  }, [row])
  const measure = useCallback(() => {
    const bar = tabs.current
    if (!bar) return
    boxes.current = [...bar.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => ({
      left: tab.offsetLeft,
      width: tab.offsetWidth,
    }))
    draw()
  }, [tabs, draw])
  const place = useCallback(() => {
    if (raf.current !== null) return
    raf.current = requestAnimationFrame(() => {
      raf.current = null
      draw()
    })
  }, [draw])
  useEffect(() => {
    measure()
    const bar = tabs.current
    const scroller = row.current
    if (!bar || !scroller || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    observer.observe(scroller)
    return () => {
      observer.disconnect()
      if (raf.current !== null) {
        cancelAnimationFrame(raf.current)
        raf.current = null
      }
    }
  }, [measure, row, tabs, count])
  return { line, shown, place }
}

/**
 * Keeps the row on the page its host chose (`chosen`, a page asked for from elsewhere) and tells
 * the host each page turned to (`choose`); with neither, the row keeps its own page. While a tab's
 * slide is on its way (`heading`), the pages it passes are not told: a host told one would draw
 * again under the slide, and the row would snap back to that page and stop there.
 */
function useChosen(
  row: RefObject<HTMLDivElement | null>,
  shown: number,
  slide: { readonly heading: number | null; readonly stop: () => void },
  at: { readonly chosen?: number; readonly choose?: (index: number) => void },
) {
  const { chosen, choose } = at
  const { heading, stop } = slide
  // The page the row last told the host: the host's choice coming back is no ask to move.
  const told = useRef(chosen)
  useEffect(() => {
    const scroller = row.current
    if (chosen === undefined || !scroller || chosen === told.current) return
    told.current = chosen
    // The host's own choice ends a tab's slide: the row goes there at once.
    stop()
    scroller.scrollTo({ left: chosen * scroller.clientWidth, behavior: 'instant' })
  }, [chosen, row])
  useEffect(() => {
    if (!choose || shown === told.current || (heading !== null && shown !== heading)) return
    told.current = shown
    choose(shown)
    // The host hears the page the row came to rest on, not its own choice back.
  }, [shown, heading])
}

/** A tab's slide: the page it goes to, until the row comes to it, a finger takes the row, or the
 *  page is gone from the row. */
function useHeading(shown: number, count: number) {
  const [heading, setHeading] = useState<number | null>(null)
  useEffect(() => {
    if (heading !== null && (shown === heading || heading >= count)) setHeading(null)
  }, [shown, heading, count])
  return { heading, setHeading, stop: () => setHeading(null) }
}

export function DrawerPages(props: {
  readonly pages: readonly DrawerPage[]
  /** The page shown, by its place, when the host keeps it. */
  readonly chosen?: number
  readonly choose?: (index: number) => void
}) {
  const { pages } = props
  const row = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const { line, shown, place } = useLine(row, tabs, pages.length)
  const { heading, setHeading, stop } = useHeading(shown, pages.length)
  useChosen(row, shown, { heading, stop }, props)
  // The tab pressed is the one chosen at once, as a phone's own tabs are, while the row slides.
  const selected = heading ?? shown
  // A page turned to, by a tab or a swipe, is a choice the hand feels; the first is none.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else feelTouch('choice')
  }, [selected])
  const go = (index: number): void => {
    const scroller = row.current
    if (!scroller) return
    setHeading(index)
    scroller.scrollTo({ left: index * scroller.clientWidth, behavior: 'smooth' })
  }
  return (
    <>
      <div ref={tabs} role="tablist" aria-label="Drawer" className="lx-nav-tabs">
        {pages.map((page, index) => (
          <button
            key={page.id}
            type="button"
            role="tab"
            id={`lx-nav-tab-${page.id}`}
            aria-controls={`lx-nav-page-${page.id}`}
            aria-selected={selected === index}
            className="lx-nav-tab"
            onClick={() => go(index)}
          >
            {page.label}
          </button>
        ))}
        <span ref={line} aria-hidden="true" className="lx-nav-tab-line" />
      </div>
      <div
        ref={row}
        className="lx-nav-pages"
        onScroll={place}
        // A finger on the row, or a slide that came to rest short of its page, ends the tab's way.
        onPointerDown={stop}
        onScrollEnd={stop}
      >
        {pages.map((page, index) => (
          <section
            key={page.id}
            id={`lx-nav-page-${page.id}`}
            role="tabpanel"
            aria-labelledby={`lx-nav-tab-${page.id}`}
            inert={selected !== index}
            className="lx-nav-page"
          >
            {page.body}
          </section>
        ))}
      </div>
    </>
  )
}
