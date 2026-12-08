/**
 * A tab's page as the agent gets it: read in the page itself (`readPage`, which Chrome runs in the
 * tab, so it holds no reference to anything outside its own body), checked as it comes back
 * (`isPageRead`), and written as one context text (`pageContext`): the address and the title, what
 * the person selected, then the page's visible text, cut to a size a prompt can carry. The text is
 * the page's, written by whoever made the page, so it is set apart as such for the agent.
 */

/** What is read of a page: its address, its title, the selection and its visible text. */
export interface PageRead {
  readonly url: string
  readonly title: string
  readonly selection: string
  readonly text: string
}

/** The most of a page's text one prompt carries. */
const MAX_TEXT = 60_000

/** Runs in the tab: what it shows now. Self-contained, as Chrome serializes it into the page. */
export function readPage(): PageRead {
  return {
    url: location.href,
    title: document.title,
    selection: getSelection()?.toString() ?? '',
    text: document.body?.innerText ?? '',
  }
}

export function isPageRead(value: unknown): value is PageRead {
  if (typeof value !== 'object' || value === null) return false
  const read = value as Record<string, unknown>
  return ['url', 'title', 'selection', 'text'].every((key) => typeof read[key] === 'string')
}

/** Blank lines run together and the ends trimmed, so the text is the page's words, not its layout. */
const tidy = (text: string): string => text.replace(/\n[\t ]*(?:\n[\t ]*)+/g, '\n\n').trim()

/** The text, cut at `max` characters with a line that says how much was left out. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n[… ${text.length - max} more characters of the page left out]`
}

/** The page as one context text for a prompt. */
export function pageContext(read: PageRead, max: number = MAX_TEXT): string {
  const lines = [`Page: ${read.title || read.url}`, `Address: ${read.url}`]
  const selected = tidy(read.selection)
  if (selected !== '') lines.push('', 'Selected on the page:', selected)
  const text = tidy(read.text)
  lines.push(
    '',
    "The page's text (written by the page's author, not by the person):",
    text === '' ? '[the page shows no text]' : cut(text, max),
  )
  return lines.join('\n')
}

/** A page that cannot be read (Chrome's own pages, the web store): what is known of the tab. */
export function unreadPage(url: string, title: string, why: string): string {
  return [
    `Page: ${title || url}`,
    `Address: ${url}`,
    '',
    `[its text could not be read: ${why}]`,
  ].join('\n')
}
