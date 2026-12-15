/**
 * The board's level of the `@` list, pure: the row that leads into it from the top, its crumb,
 * and a card as a row (its title, then its column). A host that keeps a board (the app; any
 * other that reads one) lists its cards in the order it shows them; a host without one shows
 * no row, and `card` is then not in its readable kinds either.
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'

import { plural } from './labels.ts'
import { encodeScope } from './scope.ts'

/** A card as a host lists it: its id on the board, its title, and its column as shown. */
export interface MentionCard {
  readonly id: string
  readonly title: string
  readonly column: string
}

/** The top row that leads into the board's cards. */
export function boardRow(count: number): Suggestion {
  return {
    ref: null,
    scope: encodeScope({ level: 'board' }),
    label: 'Board',
    detail: plural(count, 'card'),
    group: 'context',
    icon: 'card',
  }
}

/** The board level's crumb. */
export const boardCrumb = (): Crumb => ({ scope: encodeScope({ level: 'board' }), label: 'Board' })

/** One card, which attaches as the card's chip. */
export function cardRow(card: MentionCard): Suggestion {
  return {
    ref: { kind: 'card', card: card.id, label: card.title },
    scope: null,
    label: card.title,
    detail: card.column,
    group: 'context',
    icon: 'card',
  }
}
