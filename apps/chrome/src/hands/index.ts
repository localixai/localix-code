/**
 * Localix Code for Chrome's hands: the agent in the side panel's chat drives browser tabs through
 * the shared `window` tool, kind `browser`, in the language and by the algorithm of the desktop
 * app's page tabs: the same probe in the page, the outline with refs, the same fields and short
 * steps, changes told against the last whole read, the same words. Chrome differs where it must:
 * the probe lives in the tab's isolated world (no debugger, no bar), no script of the agent's
 * runs in a page, and a page keeps the size of its window.
 */
import type { WindowAnswer, WindowHost } from '@localix-code/runtime'

import type { HandAction } from './acts.ts'
import { HandActs } from './acts.ts'
import { BROWSER_FIELDS } from './fields.ts'
import { description } from './guide.ts'
import { WindowGroups } from './groups.ts'
import { chromeWindowTabs } from './groups-chrome.ts'
import type { Done } from './interact.ts'
import { chromePage } from './page-port.ts'
import { chromeInjector, ProbeLink } from './probe-link.ts'
import { shoot } from './shot.ts'
import { followed, START_MS } from './tab-load.ts'
import { HandTabs } from './tabs.ts'
import { chromeTabs } from './tabs-chrome.ts'

/** A call's report and page, as one text. */
const textOf = (done: Done): string =>
  [done.report, done.state ?? ''].filter((part) => part.trim() !== '').join('\n\n')

/** A call's `Done` as the tool answers it: its text, and a picture when there is one. */
const answerOf = (done: Done): WindowAnswer =>
  done.shot === undefined ? textOf(done) : { text: textOf(done), images: [done.shot] }

/** Chrome's tab `id`, its id known. */
async function tabOf(id: number): Promise<chrome.tabs.Tab & { readonly id: number }> {
  return { ...(await chrome.tabs.get(id)), id }
}

/** The actions a call may be, as the tool lists them: the page's, then the window's tabs'. */
const ACTIONS: readonly HandAction[] = ['open', 'interact', 'steps', 'screenshot', 'close', 'guide']
const TAB_ACTIONS = ['tabs', 'group', 'ungroup'] as const
type Action = HandAction | (typeof TAB_ACTIONS)[number]

type Input = Readonly<Record<string, unknown>>

/** An action that answers in words alone, as a `Done`. */
const told =
  (work: (input: Input) => Promise<string>) =>
  async (input: Input): Promise<Done> => ({ report: await work(input), state: null, missed: false })

/** The window tool's host for the panel beside tab `panelTab`. Its `fields` are the page's own,
 *  for the tool's schema beside the shared ones. */
export function browserHands(deps: {
  readonly panelTab: number | null
  readonly log: (text: string) => void
}): WindowHost & { readonly fields: Readonly<Record<string, object>> } {
  const link = new ProbeLink(chromeInjector)
  const tabs = new HandTabs(deps.panelTab, chromeTabs)
  const acts = new HandActs({
    beside: deps.panelTab !== null,
    tabs,
    page: (tab) => chromePage(tab.id, link, chromeInjector),
    go: (tab, url) => followed(tab.id, () => chrome.tabs.update(tab.id, { url }), START_MS),
    shoot: async (tab, selector) =>
      shoot(link, chromeInjector, { tab: await tabOf(tab.id), selector }),
  })
  const groups = new WindowGroups(chromeWindowTabs(deps.panelTab), deps.panelTab)
  const doers: Readonly<Record<Action, (input: Input) => Promise<Done>>> = {
    ...acts.doers,
    // `ids` are the person's tabs, as `tabs` lists them; without, the agent's own by key.
    close: (input) =>
      input['ids'] === undefined ? acts.doers.close(input) : told((i) => groups.close(i))(input),
    tabs: told(() => groups.list()),
    group: told((input) => groups.group(input)),
    ungroup: told((input) => groups.ungroup(input)),
  }
  const answered = (action: Action) => async (input: Input) => {
    try {
      const done = await doers[action](input)
      // Steps that stopped at one that missed are the agent's to see as an error.
      if (action === 'steps' && done.missed) throw new Error(textOf(done))
      return answerOf(done)
    } catch (error) {
      deps.log(
        `window ${action}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
      )
      throw error
    }
  }
  return {
    kinds: ['browser'],
    description: description(deps.panelTab !== null),
    state: () => [],
    tabs: () => tabs.list(),
    acts: Object.fromEntries(
      [...ACTIONS, ...TAB_ACTIONS].map((action) => [action, answered(action)]),
    ),
    fields: BROWSER_FIELDS,
  }
}
