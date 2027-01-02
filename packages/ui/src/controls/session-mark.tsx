/**
 * What leads a session wherever one is named, on every device (its row, the crumbs, the palette, a tab, the small window): its
 * agent's mark; before one has it, the neutral glyph of a chat. How it stands (at work, asking, done) is said beside it or in
 * its corner, never in its place.
 */
import type { HarnessView, SessionRow } from '@localix-code/contracts'

import { Icon } from '../icons/icon.tsx'
import { HarnessIcon } from './harness-icon.tsx'

/** What a session's lead is read from: its row, or as much of one as is known. */
export type Led = Partial<Pick<SessionRow, 'harness'>>

export interface SessionMarkProps {
  /** Nothing known of it yet: a chat. */
  readonly of: Led | undefined
  /** Its agent's mark. */
  readonly svg: string | null
  readonly size?: number
}

/** The mark of a session's agent among those there are; null where there is none. */
export const svgOf = (
  of: Led | undefined,
  harnesses: readonly Pick<HarnessView, 'id' | 'icon'>[],
): string | null => harnesses.find(({ id }) => id === of?.harness?.id)?.icon ?? null

export function SessionMark({ of, svg, size = 14 }: SessionMarkProps) {
  const harness = of?.harness ?? null
  if (harness === null) return <Icon name="chat" size={size} />
  return <HarnessIcon svg={svg} name={harness.name} size={size} />
}
