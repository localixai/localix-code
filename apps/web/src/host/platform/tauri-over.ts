/**
 * Who hears where the element a comment is written about stands (TERM-173), as the shell tells it
 * while the page scrolls: one note at a time in a page.
 */
import type { PageOver, PageStands } from '@localix-code/ui'

export function tauriOver(): {
  readonly over: PageOver
  /** The shell said where the element written about in page `id` stands. */
  readonly stood: (id: string, at: PageStands) => void
} {
  const hearing = new Map<string, (at: PageStands) => void>()
  return {
    stood: (id, at) => hearing.get(id)?.(at),
    over: {
      stands: (id, heard) => {
        hearing.set(id, heard)
        return () => {
          if (hearing.get(id) === heard) hearing.delete(id)
        }
      },
    },
  }
}
