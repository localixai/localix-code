/**
 * Localix Code for Chrome's hands: the agent in the side panel's chat drives browser tabs through
 * the shared `window` tool, kind `browser`, in the language every host's pages speak: the probe in
 * the page, the outline with refs, the tool's fields and short steps, changes told against the last
 * whole read. Chrome differs where it must: the probe lives in the tab's isolated world (no
 * debugger, no bar), no script of the agent's runs in a page, and a page keeps the size of its
 * window.
 */
import type { WindowAnswer, WindowHost } from '@localix-code/runtime'

import type { HandAction } from './acts.ts'
import { HandActs } from './acts.ts'
import { doersOf, TAB_ACTIONS } from './dispatch.ts'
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

/** The actions a call may be, as the tool lists them: the page's, then (beside a chat alone) the
 *  person's tabs'. */
const ACTIONS: readonly HandAction[] = ['open', 'interact', 'steps', 'screenshot', 'close', 'guide']
type Action = HandAction | (typeof TAB_ACTIONS)[number]

type Input = Readonly<Record<string, unknown>>

/**
 * The window tool's host for the panel beside tab `panelTab`, or with none (`null`) for the
 * machine's browser, where the person's own tabs are out of reach (`dispatch.ts`). Its `fields`
 * are the page's own, for the tool's schema beside the shared ones; `dispose` stops following
 * Chrome's tabs for it.
 */
export function browserHands(deps: {
  readonly panelTab: number | null
  readonly log: (text: string) => void
}): WindowHost & {
  readonly fields: Readonly<Record<string, object>>
  readonly dispose: () => void
} {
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
  const beside = deps.panelTab !== null
  const groups = beside ? new WindowGroups(chromeWindowTabs(deps.panelTab), deps.panelTab) : null
  const doers: Readonly<Record<Action, (input: Input) => Promise<Done>>> = doersOf(
    acts.doers,
    groups,
  )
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
    description: description(beside),
    state: () => [],
    tabs: () => tabs.list(),
    acts: Object.fromEntries(
      [...ACTIONS, ...(beside ? TAB_ACTIONS : [])].map((action) => [action, answered(action)]),
    ),
    fields: BROWSER_FIELDS,
    dispose: () => tabs.dispose(),
  }
}
