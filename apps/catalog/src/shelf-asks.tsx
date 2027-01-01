/**
 * What a session on the shelf may ask, for its frames (`shelf-frame.tsx`, `&asks=<leave|long|choose|link>`): a leave of one line, one with a command to be read, questions with answers to choose from, and a page
 * to open. The questions are the stories' own. Answered, the session is at work again.
 */
import { story } from '@localix-code/fixtures'
import { UiScope } from '@localix-code/ui'
import type { UiHost } from '@localix-code/ui'
import type { ShelfItem } from '@localix-code/ui/catalog'
import { Asks } from '@localix-code/ui/catalog'
import { useMemo, useState } from 'react'

import { machineOf } from './spot-machine.ts'

const STORIES: Readonly<Record<string, string>> = {
  long: 'long-run-ask',
  choose: 'questions',
  link: 'link-ask',
}
const SAYS: Readonly<Record<string, string>> = {
  long: 'Run a command of 9 lines?',
  choose: 'Which subagent showed best in the panel?',
  link: 'Sign in to the issue tracker to let the agent read your issues',
}

/** What of a question's card does something here. */
type Heard = { readonly [T in Parameters<UiHost['post']>[0]['type']]?: () => void }

/** The second of the sessions asks that. */
export function useAsking(items: readonly ShelfItem[], what: string | null): readonly ShelfItem[] {
  const [isAnswered, setAnswered] = useState(false)
  return useMemo(() => {
    if (what === null) return items
    const answered = () => setAnswered(true)
    const heard: Heard = { answer: answered }
    return items.map((item, at): ShelfItem => {
      if (at !== 1) return item.is === 'asks' ? { ...item, is: 'rests' } : item
      const { answers: _, ...plain } = item
      if (isAnswered)
        return { ...plain, is: 'works', says: 'Running the command', stop: () => undefined }
      const name = STORIES[what]
      if (name === undefined)
        return { ...plain, says: 'Push to main?', answers: { yes: 'Allow', say: answered } }
      const { state } = story(name, Date.now())
      const [session] = Object.values(state.open)
      if (session === undefined) return item
      const own = machineOf({ label: '', told: null }).host
      const host: typeof own = {
        ...own,
        post: (intent) => heard[intent.type]?.(),
      }
      const asks = (
        <UiScope state={state} host={host} place="sidebar">
          <Asks session={session} />
        </UiScope>
      )
      return { ...plain, says: SAYS[what] ?? '', asks }
    })
  }, [items, what, isAnswered])
}
