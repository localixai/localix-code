/**
 * The person's recent models, which the page's model popover draws: in the extension's global
 * state (most recent first, at most 8), updated whenever a model option is set on a session or on
 * the new chat. Favourites live in localixd, for every client; the ones this extension kept before
 * in the setting `localix.favoriteModels` are carried there once (`carryFavorites`). The list
 * arithmetic and the lookup of the option's category are pure.
 */
import type { SessionId, ViewState } from '@localix-code/contracts'

import { optionTarget } from '../pick/option-target.ts'

const RECENT_KEY = 'localix.recentModels'
const MAX_RECENT = 8

/** A stored value as a list of strings; anything else is empty. */
export function stringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === 'string')
}

export function withRecent(list: readonly string[], value: string): readonly string[] {
  return [value, ...list.filter((entry) => entry !== value)].slice(0, MAX_RECENT)
}

/** The model value an option change sets, or null when the option is not the model. */
export function pickedModel(
  state: ViewState,
  session: SessionId | null,
  option: string,
  value: string | boolean,
): string | null {
  if (typeof value !== 'string') return null
  const found = optionTarget(state, session)?.options.find((entry) => entry.id === option)
  return found?.category === 'model' ? value : null
}

export interface ModelListPorts {
  readonly state: () => ViewState
  readonly recentStore: {
    get(key: string): unknown
    update(key: string, value: unknown): Thenable<void>
  }
  readonly favorites: () => unknown
  readonly writeFavorites: (list: readonly string[]) => Thenable<void>
  /** The lists changed: the settings go out again. */
  readonly changed: () => void
  readonly warn: (message: string) => void
}

export class ModelLists {
  /** Carried already in this window: a second answer of localixd carries nothing. */
  private carried = false

  constructor(private readonly ports: ModelListPorts) {}

  recent(): readonly string[] {
    return stringList(this.ports.recentStore.get(RECENT_KEY))
  }

  /** An option was set on a session (or, with none, on the new chat). */
  optionSet(session: SessionId | null, option: string, value: string | boolean): void {
    const model = pickedModel(this.ports.state(), session, option, value)
    if (model === null || this.recent()[0] === model) return
    this.ports.recentStore.update(RECENT_KEY, withRecent(this.recent(), model)).then(
      () => this.ports.changed(),
      (error: unknown) => this.ports.warn(`keeping recent models: ${String(error)}`),
    )
  }

  /**
   * The stars kept in `localix.favoriteModels` before localixd kept them: each starred there
   * (`star`) in the order starred, then the setting cleared. Nothing when it is empty, or
   * once done.
   */
  carryFavorites(star: (value: string) => void): void {
    if (this.carried) return
    this.carried = true
    const kept = stringList(this.ports.favorites())
    if (kept.length === 0) return
    for (const value of kept) star(value)
    this.ports
      .writeFavorites([])
      .then(undefined, (error: unknown) => this.ports.warn(`carrying the stars: ${String(error)}`))
  }
}
