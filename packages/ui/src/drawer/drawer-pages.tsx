/**
 * The phone drawer's pages (the chats, the files, Git, the terminals: what its host has) side by
 * side on one track a finger turns (`use-pager.ts`, `lib/pager.ts`): a swipe moves between them
 * with the finger, a tap on a tab glides there, and a page asked for from elsewhere (the drawer
 * opened on the page it was left on) is there at once. The sheet of where the person works pages
 * its computers the same way (`where-sheet.tsx`): its own name and ids (`label`, `name`), a tab
 * faint for a computer out of reach, and its own controls after the tabs (`aside`), the tabs
 * scrolling sideways when more than fit. The line under the tabs moves with the track, between the
 * words' widths, and the word of the page shown takes the text's colour. Past the last page a
 * swipe is the drawer's own: it follows the finger and closes (`lib/drawer-pull.ts`; the row says
 * it has more to its right, `data-more-right`, until then).
 */
import type { ReactNode, RefObject } from 'react'
import { useCallback, useEffect, useRef } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { SETTLE_EASE } from '../lib/fling.ts'
import { useEdges } from '../lib/use-edges.ts'
import { usePager } from './use-pager.ts'

export interface DrawerPage {
  readonly id: string
  readonly label: string
  readonly body: ReactNode
  /** Its tab in the faint ink: a computer out of reach. */
  readonly faint?: boolean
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

/** The line under the tabs: drawn where the track stands, in pages, gliding as long as it does. */
function useLine(tabs: RefObject<HTMLDivElement | null>, count: number, first: number) {
  const line = useRef<HTMLSpanElement>(null)
  const boxes = useRef<{ readonly left: number; readonly width: number }[]>([])
  const at = useRef(first)
  // A compositor-only transform: the tabs' places are measured on mount and on a resize alone.
  const draw = useCallback((pages: number, ms: number) => {
    at.current = pages
    const indicator = line.current
    if (!indicator) return
    const { left, width } = lineAt(boxes.current, pages)
    indicator.style.transition = ms > 0 ? `transform ${ms}ms ${SETTLE_EASE}` : 'none'
    indicator.style.transform = `translate3d(${left}px, 0, 0) scaleX(${width})`
  }, [])
  const measure = useCallback(() => {
    const bar = tabs.current
    if (!bar) return
    boxes.current = [...bar.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => ({
      left: tab.offsetLeft,
      width: tab.offsetWidth,
    }))
    draw(at.current, 0)
  }, [tabs, draw])
  useEffect(() => {
    measure()
    const bar = tabs.current
    if (!bar || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [measure, tabs, count])
  return { line, draw }
}

/**
 * Keeps the row on the page its host chose (`chosen`, a page asked for from elsewhere: there at
 * once) and tells the host each page the row comes to by a finger or a tab (`choose`); the host's
 * choice coming back is no ask to move.
 */
function useChosen(
  index: number,
  go: (index: number, now?: boolean) => void,
  at: { readonly chosen?: number; readonly choose?: (index: number) => void },
) {
  const { chosen, choose } = at
  const told = useRef<number | undefined>(chosen)
  useEffect(() => {
    if (chosen === undefined || chosen === told.current) return
    told.current = chosen
    go(chosen, true)
  }, [chosen])
  useEffect(() => {
    if (!choose || index === told.current) return
    told.current = index
    choose(index)
  }, [index])
}

/** The pages' tabs, the line under the one shown, and what the host sets after them. */
function Tabs(props: {
  readonly pages: readonly DrawerPage[]
  readonly name: string
  readonly label: string
  readonly aside: ReactNode | undefined
  readonly selected: number
  readonly go: (index: number) => void
  readonly refs: {
    readonly tabs: RefObject<HTMLDivElement | null>
    readonly line: RefObject<HTMLSpanElement | null>
  }
}) {
  const { pages, name, aside } = props
  const edges = useEdges(props.refs.tabs)
  const list = (
    <div
      ref={props.refs.tabs}
      role="tablist"
      aria-label={props.label}
      // Beside controls of their own the tabs scroll sideways when more than fit, edges faded.
      className={aside === undefined ? 'lx-nav-tabs' : 'lx-nav-tabs lx-across'}
      data-fade-start={edges.start ? '' : undefined}
      data-fade-end={edges.end ? '' : undefined}
    >
      {pages.map((page, index) => (
        <button
          key={page.id}
          type="button"
          role="tab"
          id={`${name}-tab-${page.id}`}
          aria-controls={`${name}-page-${page.id}`}
          aria-selected={props.selected === index}
          className="lx-nav-tab"
          data-faint={page.faint ? '' : undefined}
          onClick={() => props.go(index)}
        >
          {page.label}
        </button>
      ))}
      <span ref={props.refs.line} aria-hidden="true" className="lx-nav-tab-line" />
    </div>
  )
  if (aside === undefined) return list
  return (
    <div className="lx-nav-tabs-row">
      {list}
      <div className="lx-nav-tabs-aside">{aside}</div>
    </div>
  )
}

export function DrawerPages(props: {
  readonly pages: readonly DrawerPage[]
  /** The page shown, by its place, when the host keeps it. */
  readonly chosen?: number
  readonly choose?: (index: number) => void
  /** The tabs' name for assistive tools; Drawer by default. */
  readonly label?: string
  /** What the tabs' and pages' ids start with, apart for each row on the page; `lx-nav` by
   *  default. */
  readonly name?: string
  /** Controls after the tabs, which stay put while the tabs scroll. */
  readonly aside?: ReactNode
}) {
  const { pages, name = 'lx-nav' } = props
  const tabs = useRef<HTMLDivElement>(null)
  const first = props.chosen ?? 0
  const { line, draw } = useLine(tabs, pages.length, first)
  const pager = usePager(pages.length, first, draw)
  const selected = pager.index
  useChosen(selected, pager.go, props)
  // A page turned to, by a tab or a swipe, is a choice the hand feels; the first is none.
  const shown = useRef(selected)
  useEffect(() => {
    if (shown.current !== selected) feelTouch('choice')
    shown.current = selected
  }, [selected])
  return (
    <>
      <Tabs
        pages={pages}
        name={name}
        label={props.label ?? 'Drawer'}
        aside={props.aside}
        selected={selected}
        go={(index) => pager.go(index)}
        refs={{ tabs, line }}
      />
      <div
        ref={pager.row}
        className="lx-nav-pages"
        data-more-right={selected < pages.length - 1 ? '' : undefined}
      >
        <div ref={pager.track} className="lx-nav-track">
          {pages.map((page, index) => (
            <section
              key={page.id}
              id={`${name}-page-${page.id}`}
              role="tabpanel"
              aria-labelledby={`${name}-tab-${page.id}`}
              inert={selected !== index}
              className="lx-nav-page"
            >
              {page.body}
            </section>
          ))}
        </div>
      </div>
    </>
  )
}
