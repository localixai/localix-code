/**
 * What a click on a gathered context's chip in a sent message opens, beside the text that was
 * sent. A page, and comments on its elements, open the page at its address (in Chrome: the tab
 * that shows it, or a new one); the page it came from (its target, its load) is not known any
 * more. The chip asks this only of a host that has pages. Every other source, and a page sent
 * before its address was kept, opens nothing: its chip shows the text.
 */
import type { ContextSource, Intent, PromptPart } from '@localix-code/contracts'

type Context = Extract<PromptPart, { kind: 'context' }>

/** The page at `url`, named `label` until it has its title. */
const showPage = (url: string, label: string): Intent => ({
  type: 'ref.show',
  ref: { kind: 'page', target: null, url, label, epoch: null },
})

const OPENS: { readonly [S in ContextSource]?: (part: Context, ref: string) => Intent } = {
  page: (part, url) => showPage(url, part.label),
  // Comments on a page's elements: the page they are on, named by its address (the chip's label
  // names the comments).
  element: (_part, url) => showPage(url, url),
}

/** The intent a click on `part` posts, or null when its chip shows what was sent instead. */
export function sentOpens(part: Context): Intent | null {
  const open = OPENS[part.source]
  return open === undefined || part.ref === null ? null : open(part, part.ref)
}
