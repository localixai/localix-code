/**
 * The composer field's keys: Ctrl+Space opens the list again at a token, Cmd/Ctrl+. the model
 * picker, then the `@` list's level
 * keys (→ in, ← or Backspace on an empty query out), then the popup's keys (`popup-keys.ts`), then Backspace at the very start taking the last chip, then Escape as Stop
 * while the agent works and the field is empty, then sending by the person's setting (Enter, or
 * Cmd/Ctrl+Enter).
 */
import type { KeyboardEvent } from 'react'

import type { PopupStep } from './popup-keys.ts'
import { popupStep } from './popup-keys.ts'
import { shownItems } from './suggest-popup.tsx'
import type { Suggest } from './use-suggest.ts'

export interface KeyDeps {
  readonly suggest: Suggest
  readonly pick: (index: number) => void
  /** →: opens row `index`'s level when it has one. */
  readonly open: (index: number) => void
  /** ← or Backspace on an empty `@` below the top: back one level. */
  readonly back: () => void
  readonly send: () => void
  /** Cmd/Ctrl+.: opens the model picker. */
  readonly openModel: () => void
  readonly enterSends: boolean
  /** Takes the last chip; false when there is none. */
  readonly takeChip: () => boolean
  /** A turn runs and the field is empty: the round button is Stop, and so is Escape. */
  readonly stops: boolean
  readonly stop: () => void
}

/**
 * Whether Enter sends: the person's setting, but never on a touch screen's keyboard, whose
 * Return is the only way to break a line; there the round button sends.
 */
export const entersSend = (setting: boolean, touch: boolean): boolean => setting && !touch

function sendKey(event: KeyboardEvent, enterSends: boolean): boolean {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return false
  const modified = event.metaKey || event.ctrlKey
  return enterSends ? !event.shiftKey && !modified : modified
}

/** Backspace with the caret at the very start and nothing selected. */
const atStart = (event: KeyboardEvent<HTMLTextAreaElement>): boolean =>
  event.key === 'Backspace' &&
  event.currentTarget.selectionStart === 0 &&
  event.currentTarget.selectionEnd === 0 &&
  !event.altKey &&
  !event.metaKey &&
  !event.ctrlKey

function popupKey(event: KeyboardEvent, suggest: Suggest): PopupStep | null {
  const open = suggest.open
  if (!open) return null
  const other = event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing
  const press = { key: event.key, shift: event.shiftKey, other }
  return popupStep(press, suggest.active, shownItems(open).length)
}

const plain = (event: KeyboardEvent): boolean =>
  !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey

/** The `@` list's level keys: → into a row's level, ← or Backspace on an empty query back out. */
function levelKey(event: KeyboardEvent, deps: KeyDeps): boolean {
  const open = deps.suggest.open
  if (!open || !('levels' in open) || !plain(event)) return false
  const row = open.items[deps.suggest.active]
  if (event.key === 'ArrowRight' && row?.scope) {
    deps.open(deps.suggest.active)
    return true
  }
  const empty = open.trigger.query === '' && open.levels.length > 0
  if (empty && (event.key === 'ArrowLeft' || event.key === 'Backspace')) {
    deps.back()
    return true
  }
  return false
}

/** Ctrl+Space: the list again at the token; Cmd/Ctrl+.: the model picker. */
function shortcutKey(event: KeyboardEvent, deps: KeyDeps): boolean {
  if (event.key === ' ' && event.ctrlKey && !event.metaKey && !event.altKey) {
    deps.suggest.reopen()
    return true
  }
  if (event.key === '.' && (event.metaKey || event.ctrlKey) && !event.altKey) {
    deps.suggest.close()
    deps.openModel()
    return true
  }
  return false
}

/** Escape while the round button is Stop: the turn is stopped, as that button would. */
function stopKey(event: KeyboardEvent, deps: KeyDeps): boolean {
  if (event.key !== 'Escape' || !deps.stops || !plain(event)) return false
  deps.stop()
  return true
}

export function keyHandler(deps: KeyDeps) {
  const steps: {
    readonly [T in PopupStep['type']]: (step: Extract<PopupStep, { type: T }>) => void
  } = {
    move: (step) => deps.suggest.setActive(step.active),
    accept: (step) => deps.pick(step.index),
    close: () => deps.suggest.close(),
  }
  return (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const step = popupKey(event, deps.suggest)
    if (shortcutKey(event, deps) || levelKey(event, deps)) {
      event.preventDefault()
    } else if (step) {
      event.preventDefault()
      ;(steps[step.type] as (step: PopupStep) => void)(step)
    } else if (atStart(event) && deps.takeChip()) {
      event.preventDefault()
    } else if (stopKey(event, deps)) {
      event.preventDefault()
    } else if (sendKey(event, deps.enterSends)) {
      event.preventDefault()
      deps.send()
    }
  }
}
