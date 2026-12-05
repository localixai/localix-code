/**
 * The chat's live failure: the last of the session's own items when it is an error notice (the
 * agent could not finish, a prompt was refused) and nothing has followed it. While a turn runs or
 * a question waits there is none. It is said over the composer with what can be done about it
 * (`dock/alerts.ts`) rather than in the conversation; once anything follows it, it is the
 * conversation's history like every notice.
 */
import type { Item, NoticeItem, NoticeLevel } from '@localix-code/contracts'

/** Which levels of notice are a failure the person can act on. */
const FAILS: { readonly [L in NoticeLevel]: boolean } = { info: false, warning: false, error: true }

/** The live failure of `items` (the session's own, `mainItems`), when `idle`; else null. */
export function liveError(items: readonly Item[], idle: boolean): NoticeItem | null {
  const last = items.at(-1)
  if (!idle || !last || !('level' in last)) return null
  return FAILS[last.level] && last.subagent === null ? last : null
}
