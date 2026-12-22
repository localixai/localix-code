/**
 * What a person asks of the work an agent does in a chat: one call, subagent or terminal of it
 * stopped alone, and a call read whole as it is opened.
 */
import type { ItemId, SessionId } from './brand.ts'

export type WorkIntent =
  | { readonly type: 'tool.cancel'; readonly session: SessionId; readonly tool: ItemId }
  /** The rest of a call whose heavy parts are away (`ToolRest`), as it is opened. */
  | { readonly type: 'tool.whole'; readonly session: SessionId; readonly tool: ItemId }
  /** Stop a subagent that runs as its own session (`SubagentView.stop` is `session`). */
  | { readonly type: 'subagent.stop'; readonly session: SessionId; readonly subagent: string }
  /** Stop one background terminal alone (`terminal/cancel`); the turn and the rest go on. */
  | { readonly type: 'terminal.cancel'; readonly session: SessionId; readonly terminal: string }
