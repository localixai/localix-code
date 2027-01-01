/** The edges of a screen the shelf of sessions may be at (`shelf/shelf.tsx`), as this device's preference has it. */
export const EDGES = ['right', 'left', 'top', 'bottom'] as const
export type Edge = (typeof EDGES)[number]
