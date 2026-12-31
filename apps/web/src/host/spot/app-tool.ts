/**
 * The tool `app` as Localix Code's window serves it to every chat of this computer, while the person has
 * Localix Wing on: the page of the window over other apps does it (`app-line.ts`). An app that an agent
 * opens in the chat the person is at comes in front of them, and the chat comes along: Wing's window
 * grows out of the chat's place here. Once in a turn: back here by their own will, they are left to it.
 */
import type { WindowTool } from '@localix-code/runtime'
import type { PageStore, WingPort } from '@localix-code/ui'
import { atPage, chatPlace, mirrorHandsAsks, routeChat, wingOn } from '@localix-code/ui'

import { appsAsked } from './app-line.ts'
import type { AskingEnd } from './app-line.ts'
import { APP_TOOL } from './app-programs.ts'

type Input = Readonly<Record<string, unknown>>

const OFF =
  'Localix Wing is off: the person turns it on in Settings, and then the apps can be reached'

/** Whether an app comes in front by that call's program. */
export const opensApp = ({ program }: Input): boolean =>
  typeof program === 'string' && /(?<![.\w])open\s*\(/.test(program)

export interface AppTools {
  /** The tool in that chat; null, there is none now. */
  readonly tool: (chat: string) => WindowTool | null
  readonly release: () => void
}

interface Parts {
  readonly store: PageStore
  readonly wing: Pick<WingPort, 'from'>
  readonly folder: (chat: string) => string | null
  readonly line?: AskingEnd
  /** Where the person has the chat before them; null, they have not. */
  readonly sees?: (chat: string) => ReturnType<typeof chatPlace>
}

export function appTools({ store, wing, folder, line, sees }: Parts): AppTools {
  const end = line ?? appsAsked(mirrorHandsAsks)
  const before =
    sees ??
    ((chat: string) =>
      atPage() && routeChat(store.snapshot().route) === chat ? chatPlace() : null)
  /** The turn of each chat that has gone out with an app. */
  const gone = new Map<string, number | null>()
  const turnOf = (chat: string): number | null =>
    Object.values(store.snapshot().view.open).find(({ id }) => id === chat)?.turn.since ?? null
  const call = (chat: string) => async (input: Input) => {
    if (!wingOn()) return { text: OFF, isError: true }
    const turn = turnOf(chat)
    const isAgain = gone.has(chat) && gone.get(chat) === turn
    const at = opensApp(input) && !isAgain ? before(chat) : null
    if (at !== null) {
      gone.set(chat, turn)
      wing.from(at)
    }
    return end.call({ chat, folder: folder(chat) ?? '', seen: at !== null, input })
  }
  return {
    tool: (chat) => (wingOn() ? { info: APP_TOOL, call: call(chat) } : null),
    release: end.stop,
  }
}
