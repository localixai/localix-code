/**
 * When a transcript asks for its older rows (TERM-155): with no button and no words, as a phone's
 * own chats read back. While the rows do not fill the screen it asks at once, pinned to the end or
 * not, so a short tail never reads as the whole chat; once they do, it asks as the top comes near.
 * Pure.
 */

export interface OlderAsk {
  /** Older rows can be had: kept out of the page, or still with the daemon and not loading. */
  readonly more: boolean
  /** The rows fill the screen with room to scroll. */
  readonly fills: boolean
  /** The top of the rows is near the screen. */
  readonly nearTop: boolean
}

export const wantsOlder = (ask: OlderAsk): boolean => ask.more && (!ask.fills || ask.nearTop)

/** How much more than the screen the rows must be before they count as filling it (px). */
const FILL_MARGIN = 48

/** Whether `root`'s rows fill it. */
export const fillsScreen = (root: HTMLElement): boolean =>
  root.scrollHeight > root.clientHeight + FILL_MARGIN
