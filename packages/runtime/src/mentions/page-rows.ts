/**
 * The pages' level of the `@` list, pure (TERM-136): the row that leads into the window's open
 * web pages from the top, its crumb, and a page as a row that attaches the page's own chip, the
 * same ref the page in front is offered as, so a page attached either way is one chip. A host
 * whose window has no pages (the browser, an editor) gives none and shows no row.
 */
import type { Crumb, PageRef, Suggestion } from '@localix-code/contracts'

import { plural } from './labels.ts'
import { encodeScope } from './scope.ts'

/** The window's open pages, as chips name them; asked each time the list is. */
export type OpenPages = () => readonly PageRef[]

const SCOPE = encodeScope({ level: 'pages' })

/** The top row that leads into the open pages. */
export function pagesRow(count: number): Suggestion {
  return {
    ref: null,
    scope: SCOPE,
    label: 'Pages',
    detail: plural(count, 'page'),
    group: 'context',
    icon: 'page',
  }
}

/** The pages level's crumb. */
export const pagesCrumb = (): Crumb => ({ scope: SCOPE, label: 'Pages' })

/** An address as a row shows it beside the title: without its scheme or a closing slash. */
export const pageAddress = (url: string): string =>
  url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/$/, '')

/** One open page, which attaches as its chip. */
export function pageRow(page: PageRef): Suggestion {
  return {
    ref: page,
    scope: null,
    label: page.label,
    detail: pageAddress(page.url),
    group: 'context',
    icon: 'page',
  }
}

/** The top's Pages row, when a page is open; none otherwise. */
export function pagesTop(open: OpenPages | undefined): readonly Suggestion[] {
  const count = open?.().length ?? 0
  return count === 0 ? [] : [pagesRow(count)]
}

/** The pages level: each open page as its chip's row. */
export const pageRows = (open: OpenPages | undefined): readonly Suggestion[] =>
  (open?.() ?? []).map(pageRow)
