/** What an app or a site may be for (`places.ts`). */
export const PLACES = [
  'mail',
  'chat',
  /** Where a person writes to an assistant. */
  'agent',
  'thread',
  'code',
  'review',
  'terminal',
  'files',
  'calendar',
  'tasks',
  'notes',
  'document',
  'sheet',
  'slides',
  'design',
  'reader',
  'pictures',
  'media',
  'map',
  'contacts',
  'settings',
  'shop',
  'browser',
  'secrets',
] as const
export type Place = (typeof PLACES)[number]
