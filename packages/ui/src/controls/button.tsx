/**
 * The ui's buttons. `Button` comes in the lab's few looks: `ink` (the solid primary of a card),
 * `quiet` (a veil on hover, for the way out), `theme` (the editor's own button, for the one action
 * a screen is about) and `danger` (a quiet button in the error tone). `block` makes one the full
 * width of its column and tall enough for a thumb: the one action at the foot of a first-run or a
 * phone's screen. `IconButton` is a square
 * glyph button whose name is its label, said to screen readers and shown on hover.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { forwardRef } from 'react'

import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'

const BUTTON_LOOKS = ['ink', 'quiet', 'theme', 'danger'] as const
export type ButtonLook = (typeof BUTTON_LOOKS)[number]

const LOOK_CLASS: { readonly [L in ButtonLook]: string } = {
  ink: 'lx-button lx-button-ink',
  quiet: 'lx-button lx-button-quiet',
  theme: 'lx-button lx-button-theme',
  danger: 'lx-button lx-button-quiet lx-button-danger',
}

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'>

export interface ButtonProps extends Native {
  readonly look?: ButtonLook
  readonly icon?: IconName | undefined
  /** A key hint drawn at the end: `1`, `↵`. */
  readonly hint?: string | undefined
  /** The full width of its column, 44px tall: a screen's one action at its foot. */
  readonly block?: boolean | undefined
  readonly children: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { look = 'quiet', icon, hint, block, children, className, ...rest },
  ref,
) {
  const classes = [LOOK_CLASS[look], block ? 'lx-button-block' : null, className]
    .filter(Boolean)
    .join(' ')
  return (
    <button ref={ref} type="button" className={classes} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      <span className="lx-button-label">{children}</span>
      {hint ? <Key hint={hint} /> : null}
    </button>
  )
})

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
  readonly icon: IconName
  readonly label: string
  readonly size?: 'sm' | 'md'
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, size = 'md', className, ...rest },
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
      {...rest}
    >
      <Icon name={icon} />
    </button>
  )
})
