/**
 * What the commands and the editor's other entry points can ask of the chat: show it, focus it,
 * put context into its composer, open a session in an editor tab, restart the daemon. The host
 * implements it; commands take it without knowing the host.
 */
import type { DraftPart, Route } from '@localix-code/contracts'

/** What the commands do with the chat. */
export interface Chat {
  /** Shows the visible chat, on `route` when given. */
  reveal(route: Route | null): Promise<void>
  focus(): Promise<void>
  /** Puts parts into the visible chat's composer, revealing it. */
  insert(parts: readonly DraftPart[]): Promise<void>
  openInEditor(route: Route): void
  restart(): Promise<void>
  showLogs(): void
  openSettings(): Thenable<unknown>
  dispose(): Promise<void>
}
