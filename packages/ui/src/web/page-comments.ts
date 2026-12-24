/**
 * The person's comments on a page, as data (TERM-173). They live in one place, the draft of the
 * chat's message, each an `element` chip: the page draws them from there and changes them there, so
 * a chip taken out of the message takes its number off the page, and a message sent takes them all.
 * One element has one comment: picked again, it is that comment that opens. Pure.
 */
import type { ContextRef, DraftPart, ElementEvidence } from '@localix-code/contracts'
import { ELEMENT_LIMITS } from '@localix-code/contracts'

import type { Draft } from '../host.tsx'
import type { PageMarks, PickedElement } from './web-pages.ts'

type RefPart = Extract<DraftPart, { kind: 'ref' }>

/** A line of the page's words as the row and the chip show it: one line, to its bound. */
const line = (text: string, most: number): string =>
  text.replaceAll(/\s+/g, ' ').trim().slice(0, most)

/** What names an element: its accessible name, else its role; a box has none that says anything. */
const elementLabel = (element: ElementEvidence): string =>
  line(element.name, ELEMENT_LIMITS.name) ||
  (element.role === 'generic' || element.role === '' ? 'Element' : element.role)

/** The chip a comment puts in the composer: `page` the page's id in the window, `id` the comment's
 *  own, so two notes on one element stay two chips. */
export function commentRef(
  picked: PickedElement,
  note: string,
  ids: { readonly page: string; readonly id: string },
): RefPart & { readonly ref: Comment } {
  const title = picked.title.trim()
  return {
    kind: 'ref',
    ref: {
      kind: 'element',
      id: ids.id,
      page: {
        target: { kind: 'internal', id: ids.page },
        url: picked.url,
        label: title === '' ? picked.url : title,
        epoch: picked.epoch,
      },
      note: note.trim().slice(0, ELEMENT_LIMITS.note),
      element: picked.element,
      label: elementLabel(picked.element),
    },
  }
}

export type Comment = Extract<ContextRef, { kind: 'element' }>

/** An address without its fragment: a jump inside a page leaves its comments where they are. */
const bare = (url: string): string => url.split('#')[0] ?? url

/** The window's page a comment is on; null for one of a Chrome tab, which this page does not draw. */
const pageOf = ({ page }: Comment): string | null =>
  page.target !== null && 'id' in page.target ? page.target.id : null

const commentOf = (part: DraftPart, page: string): Comment | null =>
  // Of all references an `element` alone holds one.
  'ref' in part && 'element' in part.ref && pageOf(part.ref) === page ? part.ref : null

/** The draft's comments on the page `page`, in the order they were made: their numbers. */
export const commentsOn = (draft: Draft, page: string): readonly Comment[] =>
  draft.parts.map((part) => commentOf(part, page)).filter((one) => one !== null)

/** The comment already made on `picked`; null for an element without one. */
export const commentAt = (all: readonly Comment[], picked: PickedElement): Comment | null =>
  all.find(
    ({ element, page }) =>
      element.selector !== null &&
      element.selector === picked.element.selector &&
      bare(page.url) === bare(picked.url),
  ) ?? null

/** The draft with `comment`: in its own place where it was, else after the rest. */
export function withComment(draft: Draft, comment: Comment): Draft {
  const part: DraftPart = { kind: 'ref', ref: comment }
  const own = (one: DraftPart) => commentOf(one, pageOf(comment) ?? '')?.id === comment.id
  return draft.parts.some(own)
    ? { ...draft, parts: draft.parts.map((one) => (own(one) ? part : one)) }
    : { ...draft, parts: [...draft.parts, part] }
}

/** The draft without the comment `id` of the page `page`. */
export const withoutComment = (draft: Draft, page: string, id: string): Draft => ({
  ...draft,
  parts: draft.parts.filter((part) => commentOf(part, page)?.id !== id),
})

/** What the page at `url` shows of `all`: each one's number, and `on`, the element written about. */
export const marksOf = (
  all: readonly Comment[],
  url: string,
  on: PickedElement | null,
): PageMarks => ({
  marks: all.flatMap(({ element, page }, index) =>
    element.selector === null || bare(page.url) !== bare(url)
      ? []
      : [{ n: index + 1, selector: element.selector }],
  ),
  on: on?.element.selector ?? null,
})
