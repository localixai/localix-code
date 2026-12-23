/**
 * What a prompt takes of a tab's page: only what the person selected, read in the page itself
 * (`readSelection`, which Chrome runs in the tab, so it holds no reference to anything outside its
 * own body) and checked as it comes back (`selectionOf`). The page's text is never sent with the
 * prompt: the agent reads more through its tools (`resolve-page.ts` in the runtime).
 */

/** Runs in the tab: the text selected now. Self-contained, as Chrome serializes it into the page. */
export function readSelection(): string {
  return getSelection()?.toString() ?? ''
}

/** The selection a tab answered, or '' for a page that gave none (a page Chrome lets no script). */
export function selectionOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
