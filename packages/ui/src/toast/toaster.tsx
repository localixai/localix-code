/**
 * The one toast on the screen (`store.ts`): a quiet notice docked at the bottom centre on desktop
 * and at the top centre on phones in a polite live region, over the page, taking the pointer only
 * where it is drawn. The sentence wraps and is never cut, and it lies over what is there, moving
 * nothing. It arrives on the settle spring (dropping gently from above on phones, rising from
 * below on desktop) from 94%, and only fades under reduced motion. Something done shows a check
 * and leaves after a glance; a calm failure an info glyph and leaves once read; a serious failure
 * the warning glyph in red, and stays until its close button. A timed toast draws its time as a
 * line that pauses while it is held. A finger throws it away (`swipe.ts`). Mounted once for every
 * host, whatever number of scopes a page draws (`Toasts`).
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { Icon } from '../icons/icon.tsx'
import { PRESS } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'
import type { IconName } from '../lib/icon-names.ts'
import { MOTION } from '../motion/transitions.ts'
import { LEAVE_MS, useLeaveAfter } from './leave.ts'
import type { Toast, ToastLook } from './store.ts'
import { dismissToast, onToast, toastNow } from './store.ts'
import type { ToastPlace } from './swipe.ts'
import { useToastPlace, useToastSwipe } from './swipe.ts'

/** What each look draws: its glyph and colour, and how long it stays (none: until closed). */
const LOOKS: {
  readonly [L in ToastLook]: { readonly icon: IconName; readonly ms?: number }
} = {
  done: { icon: 'check', ms: LEAVE_MS.done },
  calm: { icon: 'info', ms: LEAVE_MS.read },
  error: { icon: 'warn' },
}

type Look = (typeof LOOKS)[ToastLook]

function CloseToast({ id }: { readonly id: number }) {
  return (
    <button
      type="button"
      aria-label="Close"
      title="Close"
      onClick={() => dismissToast(id)}
      className={cn('lx-toast-close', PRESS.icon)}
    >
      <Icon name="cross" size={13} />
    </button>
  )
}

/** The time a leaving toast has left, as a line that shrinks and pauses while it is held. */
function ToastLine({ ms, held }: { readonly ms: number; readonly held: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-slot="toast-line"
      className="lx-toast-line animate-toast-line"
      style={{ animationDuration: `${ms}ms`, animationPlayState: held ? 'paused' : 'running' }}
    />
  )
}

function toastMs(toast: Toast | null, look: Look | undefined): number | undefined {
  if (look?.ms === undefined) return undefined
  return toast?.action || toast?.detail ? Math.max(look.ms, LEAVE_MS.read) : look.ms
}

/** One toast: held while it is pointed at or focused, so it does not leave under the reader. */
function ToastCard(props: {
  readonly toast: Toast
  readonly look: Look
  readonly place: ToastPlace
  readonly held: boolean
  readonly hold: (on: boolean) => void
}) {
  const { toast, look, place, hold } = props
  const ms = toastMs(toast, look)
  const still = useReducedMotion() ?? false
  const swipe = useToastSwipe(() => dismissToast(toast.id), still, place)
  const enterY = place === 'top' ? -14 : 16
  return (
    <div data-slot="toast-swipe" className="lx-toast-swipe" {...swipe}>
      <motion.div
        data-slot="toast"
        data-look={toast.look}
        initial={still ? { opacity: 0 } : { opacity: 0, y: enterY, scale: 0.94 }}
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
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) hold(false)
        }}
        className="lx-toast"
      >
        <span className="lx-toast-glyph" aria-hidden="true">
          <Icon name={look.icon} size={15} />
        </span>
        <span className="lx-toast-body" data-has-detail={toast.detail ? '' : undefined}>
          <span className="lx-toast-text">{toast.text}</span>
          {toast.detail ? <span className="lx-toast-detail">{toast.detail}</span> : null}
        </span>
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
        {ms === undefined ? null : <ToastLine ms={ms} held={props.held} />}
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
  useLeaveAfter(toast?.id, toastMs(toast, look), () => toast && dismissToast(toast.id), held)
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
            place={place}
            held={held}
            hold={(on) => setHeldId(on ? toast.id : undefined)}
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
