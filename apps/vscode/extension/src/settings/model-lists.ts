/**
 * The person's starred and recent models, which the page's model popover draws: favourites live in
 * the setting `localix.favoriteModels` (Global, in the order starred), recents in the extension's
 * global state (most recent first, at most 8), updated whenever a model option is set on a session
 * or on the new chat. The list arithmetic and the lookup of the option's category are pure.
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

export function withFavorite(
  list: readonly string[],
  value: string,
  on: boolean,
): readonly string[] {
  const rest = list.filter((entry) => entry !== value)
  return on ? [...rest, value] : rest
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

  /** Star or unstar; the setting's change sends the settings again. */
  favorite(value: string, on: boolean): void {
    const next = withFavorite(stringList(this.ports.favorites()), value, on)
    this.ports
      .writeFavorites(next)
      .then(undefined, (error: unknown) => this.ports.warn(`starring a model: ${String(error)}`))
  }
}
