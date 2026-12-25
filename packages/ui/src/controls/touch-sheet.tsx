/**
 * The ui's drawer under a finger (`drawer.tsx` picks it where the main pointer is a finger): the
 * same sheet from the bottom, moved by the hand. The whole sheet drags, not only its grip; a drag
 * down shuts it past a fifth of its height or on a flick, felt at the moment letting go would shut
 * it; it opens at its lowest stop or at what it holds, and a swipe up raises it to the whole screen
 * (one that shows all it holds stays), a swipe down lowers it, then shuts it; a list inside scrolls until its top, and only then does the drag move
 * the sheet. A tap on the veil, Escape and the system's Back (`Slots.useLayer`) shut it too. Only
 * transforms move; under Reduce Motion it comes and goes at once and the gestures still work.
 */
import type { ReactNode } from 'react'
import { useRef, useState } from 'react'
import { Root as Scope } from '@radix-ui/react-dialog'
import { Drawer as Sheet } from 'vaul'

import { focusLost, giveBack } from '../lib/caret.ts'
import { useBackLayer } from '../lib/back-steps.ts'
import { CLOSE_SHARE } from '../lib/sheet-moves.ts'
import type { StackTop } from './sheet-stack.tsx'
import { StackDepth } from './sheet-stack.tsx'
import {
  useDragOwner,
  useOneFinger,
  useEscapeOverDialog,
  useFeelOpening,
  useLetGoOfSelection,
  useRelease,
} from './sheet-hooks.ts'
import { useStops } from './sheet-stops.ts'
import { passUp, useOnTop } from './dialog-hooks.ts'

export interface TouchSheetProps {
  readonly open: boolean
  readonly close: () => void
  readonly title: string
  /** The sheet's class: `lx-drawer` and the caller's own. */
  readonly className: string
  /** Its heights, as shares of the screen (`[0.55, 1]`); none keeps its own. */
  readonly stops?: readonly number[]
  /** It takes the size of what it holds (`data-fit`). */
  readonly fit?: boolean
  readonly children: ReactNode
}

/** What had the focus as the sheet opened, read as it is drawn: by its effects what it holds may
 *  have taken it. */
function useBefore(open: boolean) {
  const at = useRef<{ open: boolean; node: Element | null }>({ open: false, node: null })
  if (open !== at.current.open) {
    at.current = { open, node: open ? document.activeElement : at.current.node }
  }
  return at
}

export function TouchSheet(props: TouchSheetProps) {
  const { open, close, title, className, stops, fit, children } = props
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const snaps = useStops(stops, open, node)
  const release = useRelease(close)
  useDragOwner(node)
  useOneFinger(node)
  useFeelOpening(open)
  useLetGoOfSelection(open, node)
  const overDialog = useEscapeOverDialog(open)
  // A long press's sheet gives way to the drag that follows it (`use-hold.ts`).
  useOnTop(open, close)
  useBackLayer(open)
  const depth = useRef<StackTop | null>(null)
  const before = useBefore(open)
  return (
    <Sheet.Root
      open={open}
      onOpenChange={(next) => (next ? undefined : close())}
      direction="bottom"
      closeThreshold={CLOSE_SHARE}
      // The window follows the keyboard itself (the phone's window is sized to what shows); vaul's
      // own pass would set the sheet's height for the keyboard and keep it after it went.
      repositionInputs={false}
      shouldScaleBackground={false}
      setBackgroundColorOnScale={false}
      noBodyStyles
      // Not the library's modal: its trap would keep the focus from the ui's one dialog, which
      // asks over a sheet from outside it (a server's Remove). The veil below keeps what is under
      // the sheet out of reach, as a modal's does. The drag's library does not hand `modal` on to
      // its dialog, so the sheet's own scope says it.
      modal={false}
      {...release}
    >
      <Scope modal={false} open={open} onOpenChange={(next) => (next ? undefined : close())}>
        {/* The veil and the sheet are the portal's own children, each kept while it leaves. */}
        <Sheet.Portal>
          {open ? (
            <div className="lx-drawer-veil" data-touch="" aria-hidden="true" onClick={close} />
          ) : null}
          <Sheet.Content
            ref={setNode}
            className={`lx-ground ${className}`}
            aria-describedby={undefined}
            // Modal, as the window's sheet is: the system's Back shuts the newest one open.
            aria-modal="true"
            data-fit={fit ? '' : undefined}
            style={snaps.height === undefined ? undefined : { height: snaps.height }}
            // A sheet shuts by a gesture, the veil, Escape or Back, never because focus or a touch
            // went elsewhere: back from the browser (a sign-in) focus lands on the page's body, and
            // a dialog over the sheet is outside it.
            onInteractOutside={(event) => event.preventDefault()}
            // Escape is a dialog's over the sheet when one is up: it shuts the dialog, not the sheet;
            // with a page opened inside the sheet it takes that page away (`sheet-stack.tsx`).
            onEscapeKeyDown={(event) => {
              const top = depth.current
              if (overDialog()) passUp(event)
              else if (top !== null && top.depth > 0) {
                event.preventDefault()
                top.back()
              }
            }}
            // Its content takes the focus it asks for itself; a field is not focused unasked, which
            // would raise the keyboard.
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              node?.focus({ preventScroll: true })
            }}
            // It has no trigger the library knows, so it gives the focus back itself, unless what
            // was picked in it has moved the focus already.
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (focusLost()) giveBack(before.current.node)
            }}
            {...snaps.content}
          >
            <Sheet.Title className="lx-sr">{title}</Sheet.Title>
            <div className="lx-drawer-grip" aria-hidden="true" />
            <StackDepth.Provider value={depth}>{children}</StackDepth.Provider>
          </Sheet.Content>
        </Sheet.Portal>
      </Scope>
    </Sheet.Root>
  )
}
