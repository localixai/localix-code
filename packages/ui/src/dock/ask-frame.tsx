/**
 * The frame every question to the person is drawn in. It takes the composer's place (the field
 * and its toolbar step aside until the question is answered), so there is one place to answer:
 * a head saying who asks (the agent, or the subagent whose step it is) with the question's
 * place among those waiting, Write First, which puts it off while a message is typed
 * (`composer/ask-later.ts`), and a close that refuses it, the title, a body that scrolls on its
 * own under a height cap, and the answers in a footer pinned under it. Enter gives the primary answer and Escape the refusal while the focus
 * is in the frame; a kind adds its own keys (an option's number). It takes the focus when it
 * appears unless the person is typing somewhere else, and again when its next step took away the
 * control that had it.
 */
import type { Answer, Ask, SessionView } from '@localix-code/contracts'
import { motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { useAskLater } from '../composer/ask-later.ts'
import { IconButton } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { typingIn } from '../lib/caret.ts'
import { MOTION } from '../motion/transitions.ts'

/** Where the question stands among those waiting, and who puts it. */
export interface AskPlace {
  /** Who asks: `Claude Code`, a subagent's name. */
  readonly who: string
  /** 1-based place, and how many wait in all (this one included). */
  readonly at: number
  readonly of: number
}

/** What every kind's view of a question is given. */
export interface AskViewProps<A extends Ask = Ask> {
  readonly ask: A
  readonly session: SessionView
  readonly place: AskPlace
}

/** Sends the person's answer to the question. */
export function useAnswer({ ask, session }: Pick<AskViewProps, 'ask' | 'session'>) {
  const host = useHost()
  return (answer: Answer): void =>
    host.post({ type: 'answer', session: session.id, ask: ask.id, answer })
}

export interface AskFrameProps {
  readonly place: AskPlace
  /** What kind of question it is, beside who asks: `asks`, `wants to edit`. */
  readonly label: string
  readonly title: ReactNode
  readonly children?: ReactNode
  /** Decision rows pinned under the scrolling body (`answer-rows.tsx`). */
  readonly choices?: ReactNode
  /** The answers as buttons; none when `choices` or the body lists them. */
  readonly footer?: ReactNode
  /** The primary answer, on Enter; none when Enter belongs to a field. */
  readonly onSubmit?: (() => void) | undefined
  /** The refusal, on Escape and the close button. */
  readonly onRefuse: () => void
  readonly refuseLabel: string
  /** Which of its steps it shows, where it has several. */
  readonly step?: number
  /** A key pressed in the frame, not in a field; returns whether it was used. */
  readonly onKey?: ((key: string) => boolean) | undefined
}

function Head({ place, label, refuse }: { place: AskPlace; label: string; refuse: ReactNode }) {
  const later = useAskLater()
  return (
    <div className="lx-ask-head">
      <span className="lx-ask-who">{place.who}</span>
      <span className="lx-ask-label">{label}</span>
      {place.of > 1 ? (
        <span className="lx-ask-progress">
          {place.at} of {place.of}
        </span>
      ) : null}
      <span className="lx-ask-spacer" />
      {later ? (
        <button type="button" className="lx-ghost-button lx-ask-later" onClick={later}>
          Write First
        </button>
      ) : null}
      {refuse}
    </div>
  )
}

/**
 * What a key does in the frame: Escape in a field leaves the field (`leave`) and else refuses;
 * Enter gives the primary answer unless a focused button, link or text area takes it (Cmd/Ctrl+
 * Enter gives it from anywhere); Space on a focused button or link is that control's own too, so
 * on the refusal it never picks the marked answer; a kind's own keys work outside fields. Null:
 * the key is not the frame's.
 */
function keyAct(
  key: string,
  target: EventTarget | null,
  shift: boolean,
  props: AskFrameProps,
): (() => void) | 'leave' | null {
  const typing = typingIn(target)
  if (key === 'Escape') return typing ? 'leave' : props.onRefuse
  if (key === 'Enter') {
    const own = target instanceof HTMLElement && target.closest('button, a, textarea')
    return !shift && props.onSubmit && !own ? props.onSubmit : null
  }
  if (typing || !props.onKey) return null
  if (key === ' ' && target instanceof HTMLElement && target.closest('button, a')) return null
  const onKey = props.onKey
  return onKey(key) ? () => undefined : null
}

export function AskFrame(props: AskFrameProps) {
  const { place, label, title, children, choices, footer, onRefuse, refuseLabel } = props
  const root = useRef<HTMLElement>(null)
  const still = useReducedMotion() ?? false
  const asked = useRef(false)
  useEffect(() => {
    const now = document.activeElement
    const first = !asked.current
    asked.current = true
    // A later step takes the keys only where nothing has them: its control went with the last one.
    const lost = now === null || now === document.body
    if (typingIn(now) || (!first && !lost)) return
    root.current?.focus({ preventScroll: true })
  }, [props.step])
  return (
    <motion.section
      ref={root}
      className="lx-ask"
      tabIndex={-1}
      aria-label={`${place.who} ${label}`}
      initial={still ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={MOTION.section}
      onKeyDown={(event) => {
        // Cmd/Ctrl+Enter answers from anywhere, a field or a text area too, as the editor's chat.
        const mod = event.metaKey || event.ctrlKey
        if (mod && event.key === 'Enter' && props.onSubmit && !event.altKey) {
          event.preventDefault()
          props.onSubmit()
          return
        }
        if (mod || event.altKey) return
        const act = keyAct(event.key, event.target, event.shiftKey, props)
        if (!act) return
        event.preventDefault()
        if (event.key === 'Escape') event.stopPropagation()
        if (act === 'leave') root.current?.focus({ preventScroll: true })
        else act()
      }}
    >
      <Head
        place={place}
        label={label}
        refuse={<IconButton icon="cross" label={refuseLabel} size="sm" onClick={onRefuse} />}
      />
      <div className="lx-ask-title">{title}</div>
      {children ? <div className="lx-ask-body">{children}</div> : null}
      {choices ? <div className="lx-ask-choices">{choices}</div> : null}
      {footer ? <div className="lx-ask-footer">{footer}</div> : null}
    </motion.section>
  )
}
