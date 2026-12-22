/**
 * Pages one under another in the ui's sheet (`drawer.tsx`): a row pressed on the page shown (a
 * computer's Open Folder, a server's Keys, a way to add a computer) opens the next page over it,
 * coming in from the trailing side under a head that names it with Back; Back takes it away the
 * same way and the page under it is as it was left (its scroll, its field, its chosen tab). The
 * system's Back (`Slots.useLayer`), Escape and, under a finger, a swipe to the right across the page
 * (`stack-swipe.ts`) take one step up too, before they shut the sheet;
 * a swipe down shuts the sheet from any page. The pages under the top stay drawn and out of reach
 * (`inert`). A sheet with stops keeps its height across pages; one that fits what it holds takes
 * the tallest page's, so a page coming back never makes it jump. Under Reduce Motion a page fades.
 * A page that holds pages of its own (a computer's page and its Log) claims the head as a panel's
 * pages do (`home/panel-head.tsx`): the head names the deepest one and its Back, the system's Back
 * and Escape take that step first.
 */
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react'
import type { ReactNode, RefObject } from 'react'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import type { PanelHead } from '../home/panel-head.tsx'
import { PanelHeadContext } from '../home/panel-head.tsx'
import { MOTION } from '../motion/transitions.ts'
import { useSlots } from '../slots.tsx'
import { noLayer, useEscape } from './dialog-hooks.ts'
import { SheetHeadRow } from './sheet-head.tsx'
import type { StackPlace } from './stack-swipe.ts'
import { useStackPlace, useStackSwipe } from './stack-swipe.ts'

/** A page opened over the one shown: its name in its head, what goes beside it, what it holds. */
interface StackPage {
  readonly title: string
  readonly tools?: ReactNode
  readonly body: ReactNode
}

/** How a page inside a sheet opens the next one, and how one goes back up. */
export interface SheetStackWay {
  readonly push: (page: StackPage) => void
  readonly back: () => void
}

const StackContext = createContext<SheetStackWay | null>(null)

/** The way to open a page over this one; null outside a sheet's stack. */
export function useSheetStack(): SheetStackWay | null {
  return useContext(StackContext)
}

/** How many pages stand over the first, and the way back up one: what the sheet holding the stack
 *  reads where its own Escape comes first (the touch sheet), to take a page away rather than shut. */
export interface StackTop {
  readonly depth: number
  readonly back: () => void
}

export const StackDepth = createContext<RefObject<StackTop | null> | null>(null)

/** How far a page travels as it comes and goes: a short way, as a system's own pages do. */
const SHIFT = 32

/** Where a page stands: shown, under the one over it, or away past the trailing side. Each slides
 *  the whole way, while the one leaving the eye fades at once and the one coming fades in only
 *  as it has gone, so two pages' words never show over each other. Under Reduce Motion they
 *  only fade. */
function places(still: boolean) {
  const slide = still ? { duration: 0 } : MOTION.section
  const hide = { x: slide, opacity: MOTION.out }
  const show = { x: slide, opacity: { ...MOTION.item, delay: MOTION.out.duration } }
  return {
    shown: { opacity: 1, x: 0, transition: show },
    under: { opacity: 0, x: still ? 0 : -SHIFT, transition: hide },
    away: { opacity: 0, x: still ? 0 : SHIFT, transition: hide },
  }
}

interface Opened extends StackPage {
  readonly id: number
  /** What had the focus as it opened, given it back when it goes. */
  readonly from: HTMLElement | null
}

/** Back and Escape for the page on top while it stands; a page going takes neither. */
function BackKeys(props: { readonly back: () => void }) {
  const useLayer = useSlots().useLayer ?? noLayer
  useLayer(true, props.back)
  useEscape(props.back)
  return null
}

function Opened(props: {
  readonly page: Opened
  readonly covered: boolean
  readonly back: () => void
  /** Where the top page's Back goes now, for the sheet's own Escape (`StackTop`). */
  readonly top: RefObject<(() => void) | null>
  /** Where every page stands, by its depth: a swipe moves the one under it too. */
  readonly stand: RefObject<StackPlace[]>
  readonly depth: number
}) {
  const { page, covered, back, top, stand, depth } = props
  const still = useReducedMotion() === true
  const present = useIsPresent()
  const node = useRef<HTMLDivElement>(null)
  useEffect(() => node.current?.focus({ preventScroll: true }), [])
  // The steps a page inside claims under this one; the last is the one the head names.
  const [path, setPath] = useState<readonly PanelHead[]>([])
  const step = path.at(-1) ?? { title: page.title, back }
  useEffect(() => {
    if (!covered && present) top.current = step.back
  })
  const at = places(still)
  const place = useStackPlace(at.away.x, 0)
  useLayoutEffect(() => {
    stand.current[depth] = place
  })
  useStackSwipe(!covered && present, {
    node,
    place,
    under: stand.current[depth - 1] ?? null,
    shift: SHIFT,
    inner: path.length > 0,
    back: step.back,
  })
  return (
    <motion.div
      ref={node}
      style={place}
      className="lx-sheet-stack-page"
      role="group"
      aria-label={page.title}
      tabIndex={-1}
      inert={covered || !present}
      initial={at.away}
      animate={covered ? at.under : at.shown}
      exit={at.away}
    >
      {present ? <BackKeys back={step.back} /> : null}
      <SheetHeadRow
        title={step.title}
        head={page.tools ? { tools: page.tools } : {}}
        back={step.back}
      />
      <PanelHeadContext.Provider value={setPath}>
        <div className="lx-sheet-stack-body">{page.body}</div>
      </PanelHeadContext.Provider>
    </motion.div>
  )
}

/** The stack: `children` is the first page, the pages opened over it come from inside. */
export function SheetStack(props: { readonly children: ReactNode }) {
  const [pages, setPages] = useState<readonly Opened[]>([])
  const next = useRef(0)
  const back = useRef<HTMLElement | null>(null)
  const depth = useContext(StackDepth)
  // The top page's Back as it stands (one of its own steps first), told by the page itself.
  const top = useRef<(() => void) | null>(null)
  const at = places(useReducedMotion() === true)
  const first = useStackPlace(0, 1)
  const stand = useRef<StackPlace[]>([first])
  const { way, pop } = useMemo(() => {
    const take = (id?: number): void =>
      setPages((now) => {
        const from = id === undefined ? now.length - 1 : now.findIndex((page) => page.id === id)
        if (from < 0) return now
        back.current = now[from]?.from ?? null
        return now.slice(0, from)
      })
    const open: SheetStackWay = {
      push: (page) => {
        const from = document.activeElement instanceof HTMLElement ? document.activeElement : null
        next.current += 1
        const id = next.current
        setPages((now) => [...now, { ...page, id, from }])
      },
      back: () => take(),
    }
    return { way: open, pop: take }
  }, [])
  useEffect(() => {
    if (depth !== null)
      depth.current = { depth: pages.length, back: () => (top.current ?? way.back)() }
  }, [depth, pages.length, way])
  // The focus goes back to the row that opened the page, once the page under is in reach again.
  useEffect(() => {
    back.current?.focus({ preventScroll: true })
    back.current = null
  }, [pages.length])
  const covered = pages.length > 0
  return (
    <StackContext.Provider value={way}>
      <div className="lx-sheet-stack" data-depth={pages.length}>
        <motion.div
          className="lx-sheet-stack-page"
          style={first}
          inert={covered}
          initial={false}
          animate={covered ? at.under : at.shown}
        >
          {props.children}
        </motion.div>
        <AnimatePresence initial={false}>
          {pages.map((page, index) => (
            <Opened
              key={page.id}
              page={page}
              covered={index < pages.length - 1}
              back={() => pop(page.id)}
              top={top}
              stand={stand}
              depth={index + 1}
            />
          ))}
        </AnimatePresence>
      </div>
    </StackContext.Provider>
  )
}
