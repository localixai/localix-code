/**
 * The one toast on the screen (`store.ts`): a quiet notice in the window's top corner, under the
 * bell whose list keeps what it says, and at the top centre on phones, in a polite live region,
 * over the page, taking the pointer only where it is drawn: clear of the lists, the message's
 * field and the chat's end. It stays a small card whatever it says (`ToastWords`). It arrives on
 * the settle spring, dropping gently from above, from 94%, and only fades under
 * reduced motion. Something done shows a check
 * and leaves after a glance; a calm failure an info glyph and leaves once read; a serious failure
 * the warning glyph in red, and stays until its close button. The time of a timed one pauses while
 * it is held. A finger throws it away (`swipe.ts`). Mounted once for every
 * host, whatever number of scopes a page draws (`Toasts`).
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { focusLeft } from '../lib/focus-left.ts'
import type { IconName } from '../lib/icon-names.ts'
import { useEdges } from '../lib/use-edges.ts'
import { MOTION } from '../motion/transitions.ts'
import { LEAVE_MS, useLeaveAfter } from './leave.ts'
import type { Toast, ToastLook } from './store.ts'
import { dismissToast, onToast, toastNow } from './store.ts'
import { useToastPlace, useToastSwipe } from './swipe.ts'

/** What each look draws: its glyph and colour, and how long it stays (none: until closed). */
const LOOKS: {
  readonly [L in ToastLook]: { readonly icon: IconName; readonly ms?: number }
} = {
  done: { icon: 'check', ms: LEAVE_MS.done },
  calm: { icon: 'info', ms: LEAVE_MS.read },
  waits: { icon: 'warn', ms: LEAVE_MS.read },
  error: { icon: 'warn' },
}

type Look = (typeof LOOKS)[ToastLook]

function CloseToast({ id }: { readonly id: number }) {
  return (
    <IconButton
      icon="cross"
      label="Close"
      className="lx-toast-close"
      onClick={() => dismissToast(id)}
    />
  )
}

function toastMs(toast: Toast | null, look: Look | undefined): number | undefined {
  if (look?.ms === undefined) return undefined
  return toast?.action || toast?.detail ? Math.max(look.ms, LEAVE_MS.read) : look.ms
}

/**
 * What the toast says. Of a chat that asks, a glance: its name on one line, the question on two and what it is about on one, each
 * cut at its end, for the whole is read where View leads; of something done, two lines and where it is. A failure is said here
 * alone and never cut: what is longer than the card is read by scrolling in it, the edge with more past it faded.
 */
function ToastWords({ toast, reads }: { readonly toast: Toast; readonly reads: () => void }) {
  const box = useRef<HTMLSpanElement>(null)
  const edges = useEdges(box, 'y')
  return (
    <span
      ref={box}
      className="lx-toast-body lx-scroll-down"
      data-has-detail={toast.detail ? '' : undefined}
      data-fade-start={edges.start ? '' : undefined}
      data-fade-end={edges.end ? '' : undefined}
      // Words longer than the card take the keyboard's arrows: they are focusable when they scroll.
      tabIndex={edges.start || edges.end ? 0 : undefined}
      // A finger is taken from the page as it scrolls: they read on, though it has left.
      onScroll={reads}
    >
      <span className="lx-toast-text">{toast.text}</span>
      {toast.detail ? <span className="lx-toast-detail">{toast.detail}</span> : null}
      {toast.glance ? <code className="lx-toast-glance">{toast.glance}</code> : null}
    </span>
  )
}

/** One toast: held while it is pointed at or focused, so it does not leave under the reader. */
function ToastCard(props: {
  readonly toast: Toast
  readonly look: Look
  readonly hold: (on: boolean) => void
  readonly reads: () => void
}) {
  const { toast, look, hold, reads } = props
  const still = useReducedMotion() ?? false
  const swipe = useToastSwipe(() => dismissToast(toast.id), still)
  return (
    <div data-slot="toast-swipe" className="lx-toast-swipe" {...swipe}>
      <motion.div
        data-slot="toast"
        data-look={toast.look}
        initial={still ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        // It leaves quicker than it came, fade-only so dismissal feels crisp.
        exit={
          still ? { opacity: 0, transition: MOTION.fade } : { opacity: 0, transition: MOTION.out }
        }
        transition={still ? MOTION.fade : MOTION.settle}
        onPointerEnter={() => hold(true)}
        onPointerLeave={() => hold(false)}
        onFocus={(event) => {
          if (event.target.matches(':focus-visible')) hold(true)
        }}
        onBlur={focusLeft(() => hold(false))}
        className="lx-toast"
      >
        <span className="lx-toast-glyph" aria-hidden="true">
          <Icon name={look.icon} size={15} />
        </span>
        <ToastWords toast={toast} reads={reads} />
        {toast.action ? (
          <button
            type="button"
            className="lx-toast-action"
            onClick={() => {
              const run = toast.action?.run
              dismissToast(toast.id)
              run?.()
            }}
          >
            {toast.action.label}
          </button>
        ) : null}
        <CloseToast id={toast.id} />
      </motion.div>
    </div>
  )
}

/** The toast as the store has it now. */
const useToast = (): Toast | null => useSyncExternalStore(onToast, toastNow, toastNow)

function Toaster() {
  const toast = useToast()
  const look = toast ? LOOKS[toast.look] : undefined
  // The toast held, by id: a new toast is never held by the old one's pointer.
  const [heldId, setHeldId] = useState<number>()
  const held = toast !== null && heldId === toast.id
  const leave = () => toast && dismissToast(toast.id)
  const reads = useLeaveAfter(toast?.id, toastMs(toast, look), leave, held)
  const place = useToastPlace()
  return createPortal(
    <div
      role={toast?.look === 'error' ? 'alert' : 'status'}
      aria-live={toast?.look === 'error' ? 'assertive' : 'polite'}
      data-toaster=""
      data-place={place}
      className="lx-toaster"
    >
      <AnimatePresence initial={false}>
        {toast && look ? (
          <ToastCard
            key={toast.id}
            toast={toast}
            look={look}
            hold={(on) => setHeldId(on ? toast.id : undefined)}
            reads={reads}
          />
        ) : null}
      </AnimatePresence>
    </div>,
    document.body,
  )
}

/** The scopes that would draw the toaster, in the order they came: the first draws it. */
const owners: string[] = []
const ownersHeard = new Set<() => void>()
const ownersNow = () => owners[0] ?? null

/** The toaster, drawn by the first of the page's scopes alone, so a page has one. */
export function Toasts() {
  const id = useId()
  useEffect(() => {
    owners.push(id)
    for (const heard of ownersHeard) heard()
    return () => {
      owners.splice(owners.indexOf(id), 1)
      for (const heard of ownersHeard) heard()
    }
  }, [id])
  const first = useSyncExternalStore(
    (heard) => {
      ownersHeard.add(heard)
      return () => ownersHeard.delete(heard)
    },
    ownersNow,
    () => null,
  )
  return first === id ? <Toaster /> : null
}
