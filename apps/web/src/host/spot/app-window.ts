/**
 * The tool `app`: the apps a chat is and has been in as its tabs (`app-tabs.ts`), and what the system
 * shows over every app as the tab `system` (`system-page.ts`), driven by the hands every page of the
 * lab's is (`packages/hands`). An app is opened by its name, and the chat goes on there. Every chat of
 * this computer has it (`app-line.ts`), and the page of the window over other apps does its work.
 */
import { fields, number, string } from '@localix-code/contracts'
import type { HandAction, KeyedTab } from '@localix-code/hands'
import { answered, browserFields, description, HandActs, Reads } from '@localix-code/hands'
import type { ToolInfo, WindowAct, WindowTool } from '@localix-code/runtime'
import { windowTool } from '@localix-code/runtime'
import { askHands } from '@localix-code/ui'

import type { SpotShell } from '../platform/tauri-spot.ts'
import type { AppUnder } from './app-known.ts'
import { appNow as appOver } from './app-known.ts'
import { withoutLast } from './app-last.ts'
import { appPage } from './app-page.ts'
import { AppTabs } from './app-tabs.ts'
import { SYSTEM, systemPage } from './system-page.ts'

const ACTIONS: readonly HandAction[] = ['open', 'interact', 'screenshot', 'steps', 'guide']

/** The tool's name, and all of it but what it does. */
const APP = {
  name: 'app',
  kinds: ['app'],
  description: description('app'),
  fields: browserFields('app'),
  state: () => [],
}

const none: WindowAct = () => Promise.reject(new Error('nothing is done here'))

/** The tool as an agent is told of it, the same in every chat. */
export const appToolInfo = (): ToolInfo => {
  const acts = Object.fromEntries(ACTIONS.map((action) => [action, none]))
  return windowTool({ ...APP, tabs: () => [], acts }).info
}

/** Why there is no picture, told to the agent. */
const UNSEEN = {
  sees: 'the system asks the person now whether the app may be seen: try later',
  unseen: 'its window cannot be seen',
} as const

/** Why such a call is not carried out: the question is about one act, which stands beside it. */
const ASKS = 'nothing was done: `asks` stands in the very step it is about, beside what that does'

const isSystem = ({ key }: KeyedTab): boolean => key === SYSTEM

const never = (what: string) => () => Promise.reject(new Error(what))

const picture = fields({ data: string, width: number, height: number })

/** The app's window, or what the system has open over every app, as it looks. */
async function pictureOf(shell: SpotShell, desk: number, place: 'app' | typeof SYSTEM) {
  const seen = await shell.ask(desk, 'picture', { place }).catch((error: unknown) => {
    const why = error instanceof Error ? error.message : String(error)
    if (why === 'sees') shell.allow('sees')
    throw new Error(why === 'sees' || why === 'unseen' ? UNSEEN[why] : why, { cause: error })
  })
  const read = picture(seen)
  if (read === null) throw new Error(UNSEEN.unseen)
  const { data, width, height } = read
  return { picture: { mimeType: 'image/jpeg', data }, width, height }
}

/** The session's own places: where it is and has been, and how it comes to another. */
export interface Places {
  /** Where it is now last; none, the person has taken it back. */
  readonly under: () => readonly AppUnder[]
  /** Opens an app by its name. */
  readonly go: (app: string) => Promise<AppUnder>
  /** What was done on that hold has brought another app in front of it. */
  readonly moved: (desk: number) => Promise<void>
}

/** The tabs as the agent lists them, the app the session is in now first. */
function listed(all: readonly AppUnder[], tabs: AppTabs) {
  if (all.length === 0) return []
  return [
    ...all.toReversed().map((under, at) => ({
      key: appOver(under, tabs.of({ key: under.name })).name,
      kind: 'app',
      shown: at === 0,
      detail: at === 0 ? 'the app this is about now, also `app`' : 'where this was before',
    })),
    { key: SYSTEM, kind: 'app', shown: true, detail: 'the menu bar’s icons and what they open' },
  ]
}

/** The tool in the chat `chat`, over its apps as they are at each call. */
export function appWindow(shell: SpotShell, chat: string, places: Places): WindowTool {
  const reads = new Reads()
  const tabs = new AppTabs(places.under, reads)
  const asks = (words: string, yes: string) => askHands(chat, words, yes)
  const acts = new HandActs<KeyedTab>(
    {
      where: 'app',
      tabs: {
        get names() {
          return tabs.names
        },
        get: tabs.get,
        forOpen: async (_key, _beside, name = '') => ({
          tab: tabs.goes(await places.go(name), name),
          made: null,
        }),
        close: never('the app is the person’s to close'),
      },
      page: (tab) =>
        (isSystem(tab) ? systemPage : appPage)(shell, tabs.under(tab), asks, tabs.of(tab)),
      go: never('an app opens no address'),
      shoot: async (tab) => {
        const { desk } = tabs.under(tab)
        // Its places are none to press: the outline names all there is.
        if (isSystem(tab)) return { ...(await pictureOf(shell, desk, SYSTEM)), lies: null }
        const { picture: shown, width, height } = await pictureOf(shell, desk, 'app')
        tabs.of(tab).picture = { width, height }
        // Its places are the desk's to find: it knows where the window stood as it was taken.
        return { picture: shown, width, height, lies: { x: 0, y: 0, scale: 1 } }
      },
      begins: () => {
        const was = places.under().length
        // Taken back by the person meanwhile, it is worked in no more.
        return () => {
          if (was > 0) tabs.now()
        }
      },
    },
    reads,
  )
  /** An act may have brought another app in front: the session is there now. */
  const follows = async (): Promise<void> => {
    for (const { name, desk } of places.under()) {
      const { over } = tabs.of({ key: name })
      if (over === null || over.desk !== desk || over.name === name) continue
      tabs.renamed(name, over.name)
      await places.moved(desk).catch((error: unknown) => {
        shell.warn(`the app that came in front was not looked at: ${String(error)}`)
      })
    }
  }
  const act =
    (action: HandAction): WindowAct =>
    async (given) => {
      // That it is the last is for the window that shows the chat (`app-line.ts`).
      const input = withoutLast(given)
      if (input['asks'] !== undefined && action !== 'interact') throw new Error(ASKS)
      // A picture is of an app alone: unnamed, it is what is meant, whichever tab was the last.
      const isOfNow = action === 'screenshot' && input['tab'] === undefined
      try {
        return answered(await acts.doers[action](isOfNow ? { ...input, tab: 'app' } : input))
      } finally {
        await follows()
      }
    }
  return windowTool({
    ...APP,
    tabs: () => listed(places.under(), tabs),
    acts: Object.fromEntries(ACTIONS.map((action) => [action, act(action)])),
  })
}
