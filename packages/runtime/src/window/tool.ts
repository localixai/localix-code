/**
 * The `window` tool over a host's port: one definition every host serves (`contracts`'
 * `window-tool.json`), the host saying only what it has. `list` is the tool's own: the host's
 * state lines, then its tabs, under the shared versions (`listing.ts`); every other action is the
 * host's, by name, and an action it does not have is neither in its schema nor answered.
 */
import { WINDOW_LISTING, WINDOW_TOOL, windowSchema } from '@localix-code/contracts'

import type { ToolInfo } from '../mcp/tool-info.ts'
import { UPFRONT } from '../mcp/tool-info.ts'
import type { Entry } from './listing.ts'
import { Listings } from './listing.ts'

/** A tab of the host's window, as the listing says it. */
export interface WindowTab {
  readonly key: string
  readonly kind: string
  /** In sight now. */
  readonly shown: boolean
  /** What it holds, in a few words: a file's path, a terminal's program. */
  readonly detail: string
}

type Input = Readonly<Record<string, unknown>>

/** A picture an action gives back: base64 with no `data:` prefix, and its type. */
export interface WindowImage {
  readonly data: string
  readonly mimeType: string
}

/** What an action answers: its text, or its text with pictures (a screenshot). */
export type WindowAnswer =
  | string
  | { readonly text: string; readonly images: readonly WindowImage[] }

/** One action of the host's: its answer, or an `Error` the agent reads. */
export type WindowAct = (input: Input) => Promise<WindowAnswer>

/** What a host gives the tool. */
export interface WindowHost {
  readonly kinds: readonly string[]
  readonly description: string
  /** The window's state, first in a listing (`state.ts`). */
  readonly state: () => readonly Entry[]
  readonly tabs: () => readonly WindowTab[]
  /** The actions it has besides `list`, by name. */
  readonly acts: Readonly<Record<string, WindowAct>>
  /** Fields of its own kinds' actions, in the schema beside the shared ones (a page's `click`). */
  readonly fields?: Readonly<Record<string, object>>
}

interface WindowOutput {
  readonly text: string
  readonly isError: boolean
  readonly images?: readonly WindowImage[]
}

const outputOf = (answer: WindowAnswer): WindowOutput =>
  typeof answer === 'string'
    ? { text: answer, isError: false }
    : { text: answer.text, isError: false, images: answer.images }

export interface WindowTool {
  readonly info: ToolInfo
  readonly call: (input: Input) => Promise<WindowOutput>
}

/** The caller every listing of this host is kept for: the agents of one window share it. */
const CALLER = 'window'

const tabEntry = (tab: WindowTab): Entry => ({
  section: 'Open:',
  key: tab.key,
  line: `${tab.key} (${tab.kind})${tab.shown ? ' [shown]' : ''}: ${tab.detail}`,
})

const nothingOpen: Entry = { section: '', key: '', line: WINDOW_LISTING.nothing_open }

export function windowTool(host: WindowHost): WindowTool {
  const listings = new Listings()
  const list: WindowAct = async (input) => {
    const since = typeof input['since'] === 'number' ? input['since'] : null
    const tabs = host.tabs().map(tabEntry)
    return listings.answer(
      CALLER,
      [...host.state(), ...(tabs.length > 0 ? tabs : [nothingOpen])],
      since,
    )
  }
  const acts: Readonly<Record<string, WindowAct>> = { list, ...host.acts }
  const actions = Object.keys(acts)
  return {
    info: {
      ...UPFRONT,
      name: WINDOW_TOOL,
      description: host.description,
      inputSchema: windowSchema({
        actions,
        kinds: host.kinds,
        ...(host.fields ? { fields: host.fields } : {}),
      }),
    },
    call: async (input) => {
      const action = typeof input['action'] === 'string' ? input['action'] : ''
      const act = acts[action]
      if (act === undefined) {
        return {
          text: `\`action\` is one of ${actions.join(', ')}; nothing was done.`,
          isError: true,
        }
      }
      try {
        return outputOf(await act(input))
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }
}
