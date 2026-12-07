/**
 * The starred models, kept by localixd for every client of it: asked once the daemon is ready
 * (`_ai.localix/models/favorites`), followed by what it says when any client changes them
 * (`_ai.localix/models/favorites_changed`), and changed by a star in the picker
 * (`_ai.localix/models/favorite`). A star shows at once; the daemon's answer, or what it says of
 * the change, is the list that stays. A star it refuses is said, and the list asked again.
 */
import type { CoreIntent } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { obj, strings } from './wire.ts'

/** The list in a result or a notification: its strings, in the order starred. */
const listed = (payload: unknown): readonly string[] => strings(obj(payload), 'favorites')

function show(tx: Tx, favourites: readonly string[]): void {
  emit(tx, { op: 'favourites', favourites })
}

export function askFavourites(tx: Tx): void {
  call(tx, '_ai.localix/models/favorites', {}, { kind: 'favourites' })
}

export function onFavouriteIntent(
  tx: Tx,
  intent: Extract<CoreIntent, { readonly type: 'model.favorite' }>,
): void {
  const rest = tx.state.view.favourites.filter((value) => value !== intent.value)
  show(tx, intent.on ? [...rest, intent.value] : rest)
  call(tx, '_ai.localix/models/favorite', { value: intent.value, on: intent.on }, { kind: 'star' })
}

export function onFavourites(tx: Tx, payload: unknown): void {
  show(tx, listed(payload))
}

/** A star refused: said, and the list asked again so the stars show what is kept. */
export function onStarFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `the starred models could not be kept: ${error.message}`)
  askFavourites(tx)
}

/** The list not read (a localixd from before it kept stars): said once, never asked again. */
export function onFavouritesFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `the starred models could not be read: ${error.message}`)
}
