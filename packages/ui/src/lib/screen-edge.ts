/** The edges of a screen the shelf of sessions may be at (`shelf/shelf.tsx`), and the notch, which is a place of its own at the top one: as this device's
 *  preference has it. */
const EDGES = ['right', 'left', 'top', 'bottom'] as const
export type Edge = (typeof EDGES)[number]

export const SHELF_PLACES = [...EDGES, 'notch'] as const
export type ShelfPlace = (typeof SHELF_PLACES)[number]

/** The edge it is drawn at there. */
export const edgeOf = (place: ShelfPlace): Edge => (place === 'notch' ? 'top' : place)
