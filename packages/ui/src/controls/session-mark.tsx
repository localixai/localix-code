/**
 * What leads a session wherever one is named (its row, the crumbs, the palette): its agent's mark
 * once an agent has it, else the neutral glyph of a chat. Decorative: the title is beside it.
 */
import { Icon } from '../icons/icon.tsx'
import { HarnessIcon } from './harness-icon.tsx'

export function SessionMark(props: {
  /** The session's agent; null before one has it. */
  readonly harness: { readonly name: string } | null
  readonly svg: string | null
  readonly size?: number
}) {
  const { harness, svg, size = 14 } = props
  if (harness === null) return <Icon name="chat" size={size} />
  return <HarnessIcon svg={svg} name={harness.name} size={size} />
}
