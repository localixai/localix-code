/**
 * Pressing the ui's controls in a test as a click would: a button by its accessible name in what
 * the test drew (`press`), and an entry of the ui's menu, which is drawn over the page in the
 * document's body and found there (`pickEntry`).
 */

/** What a test drew, searched for its buttons. */
interface Drawn {
  readonly querySelectorAll: (selector: string) => ArrayLike<unknown>
}

/** Presses the button in `drawn` whose accessible name is `name`. */
export function press(drawn: Drawn, name: string): void {
  const button = Array.from(drawn.querySelectorAll('button')).find(
    (each) => (each as HTMLButtonElement).getAttribute('aria-label') === name,
  ) as HTMLButtonElement | undefined
  if (!button) throw new Error(`no button named ${name}`)
  button.click()
}

/** Picks the entry of the open menu whose words are `words`. */
export function pickEntry(words: string): void {
  const entries = globalThis.document.querySelectorAll<HTMLElement>(
    '[role="menuitem"], [role="option"]',
  )
  const entry = Array.from(entries).find((each) => each.textContent?.trim() === words)
  if (!entry) throw new Error(`no ${words} in a menu`)
  entry.click()
}
