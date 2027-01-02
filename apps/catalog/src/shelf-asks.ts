/**
 * What a session on the shelf may ask, for its frames (`shelf-frame.tsx`, `&asks=<leave|long|choose|link>`): a leave of one line, and three that are answered in the chat. Answered, the session is at work again.
 */
import type { ShelfItem } from '@localix-code/ui/catalog'
import { useMemo, useState } from 'react'

const SAYS: Readonly<Record<string, string>> = {
  long: 'Run a command of 9 lines?',
  choose: 'Which subagent showed best in the panel?',
  link: 'Sign in to the issue tracker to let the agent read your issues',
}

/** The second of the sessions asks that. */
export function useAsking(items: readonly ShelfItem[], what: string | null): readonly ShelfItem[] {
  const [isAnswered, setAnswered] = useState(false)
  return useMemo(() => {
    if (what === null) return items
    const answered = () => setAnswered(true)
    return items.map((item, at): ShelfItem => {
      if (at !== 1) return item.is === 'asks' ? { ...item, is: 'rests' } : item
      const { answers: _, ...plain } = item
      if (isAnswered)
        return { ...plain, is: 'works', says: 'Running the command', stop: () => undefined }
      const says = SAYS[what]
      return says === undefined
        ? { ...plain, says: 'Push to main?', answers: { yes: 'Allow', say: answered } }
        : { ...plain, says, isAsked: true }
    })
  }, [items, what, isAnswered])
}
