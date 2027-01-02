/**
 * The keys nobody holds are the chat's. With a keyboard at hand its field takes them as the chat comes on the screen, as
 * the window comes to the person, and by a press on the frame round it, whose buttons never take the caret away. A press on
 * what is read leaves them with nobody, so that words can be chosen and copied there; the next letter, a paste, an undo or
 * Select All goes to the field all the same, its caret where it was. What holds the keys keeps them (a search, a list
 * walked with the arrows, a dialog over the chat), and a terminal or a file written in last has them back before the chat
 * does, unless the chat was pressed since. A finger's keyboard comes up by a tap in the field alone (`lib/caret.ts`).
 */
import { useEffect } from 'react'

import { focusLost, offerCaret, touchFirst } from '../lib/caret.ts'
import { dialogOver } from '../lib/dialog-over.ts'
import { onMac } from '../workspace/key-table.ts'
import type { MessageField } from './field/message-field.ts'
import type { FieldRef } from './use-draft.ts'

type Field = Pick<MessageField, 'node' | 'focus' | 'letGo'>

/** What words are written in and gone on with. A box of one line is done with once it is left. */
const WRITTEN_IN = 'textarea, [contenteditable="true"]'
/** The frame's own ground: what stands in it over the field is read, and may be chosen. */
const GROUND = '.lx-composer-field, .lx-composer-foot'
/** What opens over it has the presses on it, and the keys by them. */
const OVER = '.lx-popover, .lx-in-page, [role="dialog"], [role="menu"]'
/** A card a press has opened, whose keys nobody holds. The caret coming to the field shuts it. */
const CARD = '.lx-popover, .lx-in-page'
/** Paste, undo and Select All, by their places on the keyboard. */
const CHORDS: ReadonlySet<string> = new Set(['KeyV', 'KeyZ', 'KeyA'])

/** Whether nobody holds the keys: nothing does, or a button that a mouse pressed, to which a letter says nothing. */
function areFree(): boolean {
  if (focusLost()) return true
  const node = document.activeElement
  return node !== null && node.matches('button, a') && !node.matches(':focus-visible')
}

/** Whether a key writes in a field, or is one of its chords; `begun`: it has words, which a space goes on with. */
function isWriting(event: KeyboardEvent, mac: boolean, begun: boolean): boolean {
  const { key, code, metaKey, ctrlKey, altKey } = event
  if (!metaKey && !ctrlKey) return key === ' ' ? begun : key === 'Dead' || key.length === 1
  const isHeld = mac ? metaKey && !ctrlKey : ctrlKey && !metaKey
  if (!isHeld || altKey || !CHORDS.has(code)) return false
  // All of what: of the words that are chosen, where there are any.
  return code !== 'KeyA' || (document.getSelection()?.isCollapsed ?? true)
}

/** Whether words are chosen on the page anywhere but in `field`: they would be no more as it takes the caret. */
function areChosen(field: HTMLElement): boolean {
  const chosen = document.getSelection()
  return chosen !== null && !chosen.isCollapsed && !field.contains(chosen.anchorNode)
}

const isShown = (node: HTMLElement): boolean =>
  node.isConnected && node.closest('[inert]') === null && node.checkVisibility()

const elementOf = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target : null

/** Brings them home to `field` until the returned call. */
export function keysHome(field: () => Field | null, mac: boolean): () => void {
  /** The chat has come on the screen, and its field has not had them yet. */
  let isOwed = true
  let pressed: Element | null = null
  let written: HTMLElement | null = null

  /** Whether they came to `to`. */
  const comes = (to: Pick<Field, 'focus'> | null, over: Element | undefined): boolean => {
    if (to === null || over === undefined || !areFree() || dialogOver(over)) return false
    offerCaret(to)
    isOwed = false
    return true
  }
  const toField = () => comes(field(), field()?.node)
  /** To whoever wrote last: the chat, or what stands beside it. */
  const toWriter = (): 'field' | 'beside' | null => {
    const own = field()
    const isBeside =
      written !== null &&
      written !== own?.node &&
      isShown(written) &&
      own?.node.closest('.lx-session')?.contains(pressed) !== true
    if (!comes(isBeside ? written : own, own?.node)) return null
    return isBeside ? 'beside' : 'field'
  }

  const heard = {
    focus: () => {
      const own = field()
      if (own !== null && areChosen(own.node)) return
      // They come back to what they were reading there.
      if (document.querySelector(CARD) !== null) return
      if (isOwed) toField()
      else toWriter()
    },
    // What the chat was chosen in may go only after it has come: a palette, a menu.
    keyup: () => settle(),
    click: () => settle(),
    pointerdown: ({ target }: Event) => {
      pressed = elementOf(target)
    },
    focusin: ({ target }: Event) => {
      if (target instanceof HTMLElement && target.matches(WRITTEN_IN)) written = target
    },
    mousedown: (event: MouseEvent) => {
      const own = field()
      const target = elementOf(event.target)
      const frame = target?.closest(GROUND)?.closest('.lx-composer')
      const isOurs = frame?.contains(own?.node ?? null) === true && target?.closest(OVER) === null
      if (own === null || !isOurs || event.button !== 0 || touchFirst()) return
      if (own.node.contains(event.target as Node)) return
      event.preventDefault()
      own.focus()
    },
    keydown: (event: KeyboardEvent) => {
      const own = field()
      const isBegun = (own?.node.textContent ?? '') !== ''
      if (event.defaultPrevented || !isWriting(event, mac, isBegun)) return
      // Words chosen in it before are out of sight by then: a letter goes after them, never in their place.
      if (toWriter() === 'field') own?.letGo()
    },
  }
  const settle = () => {
    if (isOwed) requestAnimationFrame(() => (isOwed && document.hasFocus() ? toField() : undefined))
  }

  const page = new AbortController()
  for (const [type, hear] of Object.entries(heard))
    window.addEventListener(type, hear as EventListener, { signal: page.signal })
  if (document.hasFocus()) toField()
  return () => {
    isOwed = false
    page.abort()
  }
}

/** The composer's `field` as the home of the keys, while it is on the screen. */
export function useKeysHome(field: FieldRef): void {
  useEffect(() => keysHome(() => field.current, onMac()), [field])
}
