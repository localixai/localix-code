/**
 * The ui's buttons. `Button` comes in the lab's few looks: `ink` (the one primary of a screen or
 * a card: the text's own colour with the ground on it, never a hue, whatever the host's theme
 * paints its own buttons), `quiet` (a veil on hover, for the way out) and `danger` (a quiet button
 * in the error tone). Every look is the same weight as the text around it, never bold. `block` makes one the full
 * width of its column and tall enough for a thumb: the one action at the foot of a first-run or a
 * phone's screen. `LinkButton` is the quiet button that opens a web page, an anchor the host
 * opens in the person's browser. `IconButton` is a square
 * glyph button whose name is its label, said to screen readers and shown on hover.
 */
import type { ButtonHTMLAttributes, KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { forwardRef, useEffect, useRef, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { RollingWords } from '../motion/rolling-words.tsx'
import type { Countdown } from './countdown-ring.tsx'
import { CountdownRing } from './countdown-ring.tsx'

const BUTTON_LOOKS = ['ink', 'quiet', 'danger'] as const
export type ButtonLook = (typeof BUTTON_LOOKS)[number]

const LOOK_CLASS: { readonly [L in ButtonLook]: string } = {
  ink: 'lx-button lx-button-ink',
  quiet: 'lx-button lx-button-quiet',
  danger: 'lx-button lx-button-quiet lx-button-danger',
}

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'>

export interface ButtonProps extends Native {
  readonly look?: ButtonLook
  readonly icon?: IconName | undefined
  /** A mark of its own in the glyph's place, where no line glyph names the thing (a sign-in
   *  way's GitHub or Google). */
  readonly mark?: ReactNode
  /** A glyph after the words, for a button that leads on: `chevron-right` to a page. */
  readonly trail?: IconName | undefined
  /** A key hint drawn at the end: `1`, `↵`. */
  readonly hint?: string | undefined
  /** The full width of its column, 44px tall: a screen's one action at its foot. */
  readonly block?: boolean | undefined
  /** The size of the text beside it: an action in a thin bar or a notice row. */
  readonly small?: boolean | undefined
  /** Sends the form it is in; every other button is `type="button"`, so none sends one by chance. */
  readonly submit?: boolean | undefined
  /** Busy with an async action: keeps focus via `aria-busy`/`aria-disabled`, blocks double-submit. */
  readonly loading?: boolean | undefined
  /** Presses itself after `seconds`, a draining ring at its end (a flow's Continue). */
  readonly countdown?: Countdown | undefined
  readonly children: ReactNode
}

const PRESS_MS = 120

/** Gives Enter/Space keyboard activation the same tactile press state as pointer clicks. */
function useKeyPress(
  disabled: boolean,
  onKeyDown?: ButtonProps['onKeyDown'],
  onKeyUp?: ButtonProps['onKeyUp'],
) {
  const [pressed, setPressed] = useState(false)
  const release = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (release.current !== null) clearTimeout(release.current)
    },
    [],
  )
  return {
    pressed,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if ((event.key === 'Enter' || event.key === ' ') && !event.repeat && !disabled) {
        if (release.current !== null) clearTimeout(release.current)
        setPressed(true)
      }
      onKeyDown?.(event)
    },
    onKeyUp: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        if (release.current !== null) clearTimeout(release.current)
        release.current = setTimeout(() => setPressed(false), PRESS_MS)
      }
      onKeyUp?.(event)
    },
  }
}

function ButtonLead(props: {
  readonly loading: boolean | undefined
  readonly icon: IconName | undefined
  readonly mark: ReactNode
}) {
  if (props.loading) return <span className="lx-spinner" aria-hidden="true" />
  if (props.icon) return <Icon name={props.icon} />
  return props.mark ?? null
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    look = 'quiet',
    icon,
    mark,
    trail,
    hint,
    block,
    small,
    submit,
    loading,
    countdown,
    children,
    className,
    onClick,
    onKeyDown,
    onKeyUp,
    ...rest
  },
  ref,
) {
  const keyPress = useKeyPress(Boolean(loading || rest.disabled), onKeyDown, onKeyUp)
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault()
      return
    }
    onClick?.(event)
  }
  const classes = [
    LOOK_CLASS[look],
    block ? 'lx-button-block' : null,
    small ? 'lx-button-small' : null,
    countdown ? 'lx-button-counting' : null,
    className,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <button
      ref={ref}
      type={submit ? 'submit' : 'button'}
      className={classes}
      aria-busy={loading || undefined}
      aria-disabled={loading || rest['aria-disabled'] || undefined}
      data-pressed={keyPress.pressed || undefined}
      onClick={handleClick}
      onKeyDown={keyPress.onKeyDown}
      onKeyUp={keyPress.onKeyUp}
      {...rest}
    >
      <ButtonLead loading={loading} icon={icon} mark={mark} />
      <span className="lx-button-label">
        {/* Words that change (Add → Adding…) roll into place; anything else stands as given. */}
        {typeof children === 'string' ? <RollingWords>{children}</RollingWords> : children}
      </span>
      {trail ? <Icon name={trail} /> : null}
      {hint ? <Key hint={hint} /> : null}
      {countdown ? <CountdownRing {...countdown} /> : null}
    </button>
  )
})

/** A button that opens `href` in the person's browser, the host taking the link, or an app by
 *  its own address (Open Localix Code): quiet, or a screen's one primary where that is a page to
 *  go to (`ink`, `block`: Download for Mac). */
export function LinkButton({
  href,
  icon,
  look = 'quiet',
  block,
  asked,
  children,
}: {
  readonly href: string
  readonly icon?: IconName | undefined
  readonly look?: ButtonLook
  readonly block?: boolean
  /** The person chose the browser by its words: the link asks no more (`page/link-leave.tsx`). */
  readonly asked?: boolean
  readonly children: ReactNode
}) {
  const classes = block ? `${LOOK_CLASS[look]} lx-button-block` : LOOK_CLASS[look]
  // A web page opens beside this one; an app's own address (Localix Code's) hands over in place,
  // with no empty tab left behind.
  const web = /^https?:/.test(href)
  return (
    <a
      className={classes}
      href={href}
      data-lx-asked={asked ? '' : undefined}
      {...(web ? { target: '_blank', rel: 'noreferrer' } : {})}
    >
      {icon ? <Icon name={icon} /> : null}
      <span className="lx-button-label">{children}</span>
    </a>
  )
}

/** The glyphs a key hint draws instead of its text: the font's own arrows render unevenly. */
const KEY_ICONS: Readonly<Record<string, IconName>> = { '⏎': 'enter' }

/** A key hint: `esc`, `2`, or Enter as the editor's own glyph. */
export function Key({ hint }: { readonly hint: string }) {
  const icon = KEY_ICONS[hint]
  return (
    <kbd className="lx-kbd" aria-hidden="true">
      {icon ? <Icon name={icon} size={10} /> : hint}
    </kbd>
  )
}

export interface IconButtonProps extends Native {
  /** The line glyph it is, or `mark`: a glyph of another set (the picker's star). */
  readonly icon?: IconName
  readonly mark?: ReactNode
  readonly label: string
  readonly size?: 'sm' | 'md'
  /** A state that is on, said by the glyph in the text's ink at rest rather than the soft one
   *  (remote access on): never the accent, and no fill, which stays for pointed at and open. */
  readonly lit?: boolean
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, mark, label, size = 'md', lit, className, ...rest },
  ref,
) {
  const base = `lx-icon-button lx-icon-button-${size}`
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={className ? `${base} ${className}` : base}
      data-lit={lit ? 'true' : undefined}
      {...rest}
    >
      {icon ? <Icon name={icon} /> : mark}
    </button>
  )
})
