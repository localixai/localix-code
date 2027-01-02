/** The last turn of a chat, by its items: where the person's last question stands, and what was answered to it. Pure. */
import type { Item } from '@localix-code/contracts'

/** -1, nothing was asked. */
export const lastAsked = (items: readonly Item[]): number =>
  items.findLastIndex((item) => 'echo' in item)

/** Said to the person: a thought is timed, and is not. */
export const isSaid = (item: Item): item is Extract<Item, { readonly markdown: string }> =>
  'markdown' in item && !('startedAt' in item) && item.subagent === null

/** What the agent has answered last, or writes now; null, nothing yet. */
export const answerIn = (items: readonly Item[]) =>
  items.slice(lastAsked(items) + 1).findLast(isSaid) ?? null
