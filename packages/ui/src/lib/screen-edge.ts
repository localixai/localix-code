/** The edges of a screen the shelf of sessions may be at (`shelf/shelf.tsx`), and the notch, which is a place of its own at the top one: as this device's
 *  preference has it. */
export type Edge = 'right' | 'left' | 'top' | 'bottom'

export const SHELF_PLACES = ['left', 'top', 'notch', 'bottom', 'right'] as const
export type ShelfPlace = (typeof SHELF_PLACES)[number]

/** The edge it is drawn at there. */
export const edgeOf = (place: ShelfPlace): Edge => (place === 'notch' ? 'top' : place)
