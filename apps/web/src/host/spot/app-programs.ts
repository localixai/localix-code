/**
 * The tool `app` in one chat: an agent's programs (`packages/hands`, `program/`) over the apps the chat is and has been in
 * (`app-tabs.ts`) and what the system shows over every app (`system-page.ts`). Every chat of this computer has it (`app-line.ts`), and
 * the page of the window over other apps does its work.
 */
import { fields, number, string } from '@localix-code/contracts'
import type { KeyedTab, ProgramPorts } from '@localix-code/hands'
import { answered, APP_FIELDS, APP_GUIDE, Programs, Reads } from '@localix-code/hands'
import type { ToolInfo, ToolOutput, WindowTool } from '@localix-code/runtime'
import { describeError, UPFRONT } from '@localix-code/runtime'
import { askHands, dropHandsAsk, macSaid } from '@localix-code/ui'

import type { SpotShell } from '../platform/tauri-spot.ts'
import type { AppUnder } from './app-known.ts'
import { appCommands } from './app-commands.ts'
import { appPage } from './app-page.ts'
import { AppTabs } from './app-tabs.ts'
import { SYSTEM, systemPage } from './system-page.ts'

/** The tool as an agent is told of it, the same in every chat. */
export const APP_TOOL: ToolInfo = {
  ...UPFRONT,
  name: 'app',
  description: APP_GUIDE,
  inputSchema: APP_FIELDS,
}

/** Why there is no picture, told to the agent. */
const UNSEEN = {
  sees: 'the system asks the person now whether the app may be seen: try later',
  unseen: 'its window cannot be seen',
} as const

const isSystem = ({ key }: KeyedTab): boolean => key === SYSTEM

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
  /** Whether the turn that began now has been ended by the person since; none, that is not known. */
  readonly ended?: () => () => boolean
  /** When the person last wrote in the chat, which tells one word of theirs from the next; none, that is not known. */
  readonly wrote?: () => number | null
}

/** The tool as it answers here: `goesOn`, what the call began is still under way, and nothing is finished by it. */
export interface AppTool extends WindowTool {
  readonly call: (
    input: Readonly<Record<string, unknown>>,
  ) => Promise<ToolOutput & { readonly goesOn?: true }>
}

/** The person has stopped the turn a program was begun in. */
const ENDED = 'the person has stopped it'
/** They have pressed the chat's Mac button meanwhile. */
const TAKEN = 'the person lets this chat use the apps no more: say so, and do nothing else there'

/** The tool in the chat `chat`, over its apps as they are at each call. */
export function appPrograms(shell: SpotShell, chat: string, places: Places): AppTool {
  const reads = new Reads()
  const tabs = new AppTabs(places.under, reads)
  /** For as long as they take: the program waits, and its calls come back meanwhile. */
  const asks = async (words: string, yes: string): Promise<boolean> => {
    for (;;) {
      const said = await askHands(chat, words, yes)
      if (said !== null) return said
    }
  }
  const page: ProgramPorts<KeyedTab>['page'] = (tab, asking) =>
    (isSystem(tab) ? systemPage : appPage)(shell, tabs.under(tab), asking, tabs.of(tab))
  const shoot = async (tab: KeyedTab) => {
    const { desk } = tabs.under(tab)
    // Its places are none to press: the outline names all there is.
    if (isSystem(tab)) return { ...(await pictureOf(shell, desk, SYSTEM)), lies: null }
    const { picture: shown, width, height } = await pictureOf(shell, desk, 'app')
    tabs.of(tab).picture = { width, height }
    // Its places are the desk's to find: it knows where the window stood as it was taken.
    return { picture: shown, width, height, lies: { x: 0, y: 0, scale: 1 } }
  }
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
  const now = (): KeyedTab => ({ key: tabs.now().name })
  const programs = new Programs<KeyedTab>({
    now,
    open: async (name) => tabs.goes(await places.go(name)),
    commands: appCommands(shell),
    system: { key: SYSTEM },
    page,
    shoot,
    reads,
    did: follows,
    begins: () => {
      const had = places.under().length > 0
      const isEnded = places.ended?.()
      return () => {
        if (isEnded?.() === true) throw new Error(ENDED)
        if (macSaid(chat) === false) throw new Error(TAKEN)
        // Taken back by the person meanwhile, it is worked in no more.
        if (had) tabs.now()
      }
    },
    asks,
    turn: () => places.wrote?.() ?? null,
    unasks: () => dropHandsAsk(chat),
    clock: {
      now: () => performance.now(),
      date: Date.now,
      rest: (ms) => new Promise((done) => void setTimeout(done, ms)),
    },
  })
  return {
    info: APP_TOOL,
    call: async (input) => {
      try {
        const done = await programs.call(input)
        const answer = answered(done)
        return {
          ...(typeof answer === 'string' ? { text: answer } : answer),
          isError: false,
          ...(done.goesOn === true ? { goesOn: true } : {}),
        }
      } catch (error) {
        return { text: describeError(error), isError: true }
      }
    },
  }
}
