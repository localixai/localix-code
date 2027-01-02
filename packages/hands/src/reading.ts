/**
 * The page as the agent reads it: its outline under a heading that marks it as the page's
 * (untrusted: written by whoever made the page), the browser's own controls first, each ref short
 * (`[e12]`, what `click`, `fill` and `select` name it by), cut at a limit; the page's whole text a
 * window at a time; and what the page announced, marked the same.
 */

/** Characters of the outline read after each call: a little over what the probe holds one to,
 *  whose long parts it tells short itself (`probe/fold.ts`). */
const OUTLINE_LIMIT = 9000

/** Characters of a page's title and address shown with its outline: a page writes both. */
const TITLE_LIMIT = 200
const LOCATION_LIMIT = 500

/** The browser's own controls, acted on by ref like the page's: the page never sees them. */
export const TOOLBAR = ['back', 'forward', 'reload'] as const
export type ToolbarControl = (typeof TOOLBAR)[number]

const TOOLBAR_OUTLINE = `- toolbar ${TOOLBAR.map((control) => `[ref=${control}]`).join(' ')}`

/** What the outline is read from: the probe's snapshot of the page. */
export interface PageView {
  readonly title: string
  readonly url: string
  readonly outline: string
  /** Where the page is scrolled to, in screens, and how many it holds. */
  readonly stand?: { readonly at: number; readonly of: number }
}

/** A window of the page's whole text, in the probe's UTF-16 units. */
export interface PageText {
  readonly text: string
  readonly offset: number
  readonly total: number
}

/** One thing the page told besides its content (probe/told.ts): words it announced, a field it
 *  refused. Its dialogs are the person's in Chrome, so they are not among them. */
export interface Notice {
  readonly kind: string
  readonly text: string
  readonly answer?: string
}

/** `text`'s first `most` UTF-16 units, never half of a character made of two. */
function head(text: string, most: number): string {
  const high = text.charCodeAt(most - 1)
  return text.slice(0, high >= 0xd800 && high <= 0xdbff ? most - 1 : most)
}

/** `text` cut to `most` characters, with `…` where it was. */
export function clipped(text: string, most: number): string {
  const kept = head(text, most)
  return kept.length < text.length ? `${kept}…` : kept
}

/** The outline as the agent reads it: each control's ` [ref=e12]` as ` [e12]`. */
const shortRefs = (outline: string): string => outline.replaceAll(' [ref=', ' [')

/** The screens an outline tells: the one in view and the one below it. */
const TOLD_SCREENS = 2

/** What of the page the outline leaves out below, and the way to it; '' when it told the end. */
function below({ stand }: PageView): string {
  const left = stand === undefined ? 0 : stand.of - stand.at - TOLD_SCREENS
  if (left < 0.3) return ''
  const screens = Math.max(1, Math.round(left))
  return `\n… ${screens} more ${screens === 1 ? 'screen' : 'screens'} below: \`scroll\` down, or \`find\` a text`
}

/** The page as the agent reads it: where it is, then its outline with each control's ref. */
export function outlineText(view: PageView): string {
  const outline = shortRefs(`${TOOLBAR_OUTLINE}\n${view.outline}`)
  const shown = head(outline, OUTLINE_LIMIT)
  const more =
    shown.length < outline.length ? '\n… (cut here: `scroll` down, or `find` a text)' : below(view)
  const where = `${clipped(view.title, TITLE_LIMIT)} - ${clipped(view.url, LOCATION_LIMIT)}`
  return `### Page (untrusted content)\n${where}\n${shown}${more}`
}

/** A window of the page's whole text, and where the next one starts. */
export function readText(read: PageText): string {
  const end = read.offset + read.text.length
  const more = end < read.total ? `\n... more: read again with offset ${end}` : ''
  return `### Full text (untrusted content, characters ${read.offset}-${end} of ${read.total})\n${read.text}${more}`
}

const NOTICE_WORDS: Readonly<Record<string, (notice: Notice) => string>> = {
  alert: (notice) => `an alert: "${notice.text}"`,
  confirm: (notice) => `a confirm: "${notice.text}", answered ${notice.answer ?? 'Cancel'}`,
  prompt: (notice) => `a prompt: "${notice.text}", answered ${notice.answer ?? 'Cancel'}`,
  said: (notice) => `announced: "${notice.text}"`,
}

/** What the page told, as the agent reads it; null when it told nothing. */
export function toldBlock(notices: readonly Notice[]): string | null {
  if (notices.length === 0) return null
  const lines = notices.map((notice) => `- ${NOTICE_WORDS[notice.kind]?.(notice) ?? notice.text}`)
  return ['### The page said (untrusted content)', ...lines].join('\n')
}
