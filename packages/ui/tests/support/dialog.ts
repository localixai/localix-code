/**
 * Answering the ui's dialog in a test: it is drawn over the page, in the document's body, so it
 * is found there rather than in the element the test drew.
 */

/** Presses the button with `words` on the dialog that is up. */
export function confirm(words: string): void {
  const card = globalThis.document.querySelector('[role="alertdialog"]')
  const button = Array.from(card?.querySelectorAll('button') ?? []).find(
    (each) => each.textContent === words,
  )
  if (!button) throw new Error(`no ${words} in a dialog`)
  button.click()
}
