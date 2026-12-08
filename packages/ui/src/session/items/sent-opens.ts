/**
 * What a click on a gathered context's chip in a sent message opens, beside the text that was
 * sent. A page opens at its address (in Chrome: the tab that shows it, or a new one); the tab it
 * came from is not known any more. The chip asks this only of a host that has pages. Every other
 * source, and a page sent before its address was kept, opens nothing: its chip shows the text.
 */
import type { ContextSource, Intent, PromptPart } from '@localix-code/contracts'

type Context = Extract<PromptPart, { kind: 'context' }>

const OPENS: { readonly [S in ContextSource]?: (part: Context, ref: string) => Intent } = {
  page: (part, url) => ({
    type: 'ref.show',
    ref: { kind: 'page', tab: null, url, label: part.label },
  }),
}

/** The intent a click on `part` posts, or null when its chip shows what was sent instead. */
export function sentOpens(part: Context): Intent | null {
  const open = OPENS[part.source]
  return open === undefined || part.ref === null ? null : open(part, part.ref)
}
