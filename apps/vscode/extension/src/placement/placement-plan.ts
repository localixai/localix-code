/**
 * Where the chat view goes, pure: `localix.location` names a place (the Secondary Side Bar by
 * default, the Primary Side Bar, the bottom panel), each one of our view containers. The view is
 * moved on the first run and when the setting changes, never on a later start with the setting
 * as it was (the person may have dragged it; the editor keeps their layout). An editor without
 * the container (no Secondary Side Bar) leaves it where it is, and that is remembered too, so no
 * start tries again. Only the first run reveals it.
 */

const LOCATIONS = ['right', 'left', 'panel'] as const
export type Location = (typeof LOCATIONS)[number]

export const CONTAINER_OF: Readonly<Record<Location, string>> = {
  right: 'workbench.view.extension.localix-right',
  left: 'workbench.view.extension.localix',
  panel: 'workbench.view.extension.localix-panel',
}

export function asLocation(value: unknown): Location {
  return LOCATIONS.find((location) => location === value) ?? 'right'
}

export interface PlacementFacts {
  readonly setting: Location
  /** What was applied last (global state); null on the first run. */
  readonly placedAt: Location | null
  /** Whether this editor has the setting's container. */
  readonly available: boolean
}

export interface Placement {
  /** The container to move the view to; null to leave it. */
  readonly moveTo: string | null
  /** Whether to show it now (the first run only). */
  readonly reveal: boolean
  /** What to remember as applied; null when nothing changed. */
  readonly remember: Location | null
}

export function placementPlan(facts: PlacementFacts): Placement {
  const first = facts.placedAt === null
  if (!first && facts.placedAt === facts.setting)
    return { moveTo: null, reveal: false, remember: null }
  return {
    moveTo: facts.available ? CONTAINER_OF[facts.setting] : null,
    reveal: first,
    remember: facts.setting,
  }
}
