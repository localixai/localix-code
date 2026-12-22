/**
 * Localix Code for Chrome's hands: the agent in the side panel's chat drives browser tabs through
 * the shared `window` tool, kind `browser`, in the language every host's pages speak: the probe in
 * the page, the outline with refs, the tool's fields and short steps, changes told against the last
 * whole read. Chrome's own part: the probe lives in the tab's isolated world, a page is acted in by
 * a real pointer and keyboard while the agent works in it (`held-tabs.ts`), no script of the
 * agent's runs in a page, and a page keeps the size of its window.
 */
import type { GivenFile } from '@localix-code/contracts'
import type { WindowHost } from '@localix-code/runtime'

import type { Done, HandAction, KeyPrefix } from '@localix-code/hands'
import {
  answered,
  browserFields,
  description,
  doersOf,
  HandActs,
  HandTabs,
  TAB_ACTIONS,
  WindowGroups,
} from '@localix-code/hands'

import { chromeDebug } from './debug.ts'
import { chromeWindowTabs } from './groups-chrome.ts'
import { HeldTabs } from './held-tabs.ts'
import { OpenedTabs } from './opened-tabs.ts'
import { arrived } from './page-acting.ts'
import { came, chromePage } from './page-port.ts'
import { chromeInjector, ProbeLink } from './probe-link.ts'
import { shoot } from './shot.ts'
import { followed, loadedTab } from './tab-load.ts'
import { tabsWith } from './tabs-chrome.ts'

/** Chrome's tab `id`, its id known. */
async function tabOf(id: number): Promise<chrome.tabs.Tab & { readonly id: number }> {
  return { ...(await chrome.tabs.get(id)), id }
}

/** The actions a call may be, as the tool lists them: the page's, then (beside a chat alone) the
 *  person's tabs'. */
const ACTIONS: readonly HandAction[] = ['open', 'interact', 'steps', 'screenshot', 'close', 'guide']
type Action = HandAction | (typeof TAB_ACTIONS)[number]

type Input = Readonly<Record<string, unknown>>

/** Whether this Chrome runs on a Mac, asked once. */
function onMac(): () => Promise<boolean> {
  let said: Promise<boolean> | null = null
  return () => (said ??= chrome.runtime.getPlatformInfo().then(({ os }) => os === 'mac'))
}

/** The tabs this page of the extension holds, one keeper for every agent it serves: Chrome's
 *  debugger is the extension's, not an agent's. */
const held = new HeldTabs(chromeDebug, async (id) => (await chrome.tabs.get(id)).url ?? '')
const opened = new OpenedTabs(held)
const tabsChrome = tabsWith(opened)
const mac = onMac()

/** How the chat these hands serve holds them: at rest once its turn ended, stopped with it, going
 *  on by the person's next word, and gone with the page they live in. */
export const holding: Pick<HeldTabs, 'rest' | 'stop' | 'resume' | 'releaseAll' | 'follow'> = held

/**
 * The window tool's host for the panel beside tab `panelTab`, or with none (`null`) for the
 * machine's browser, where the person's own tabs are out of reach (`dispatch.ts`). Its `fields`
 * are the page's own, for the tool's schema beside the shared ones; `dispose` stops following
 * Chrome's tabs for it. Its tabs are keyed under `prefix` (a chat of the app's scope, `c:w1`), and
 * every word of the tool names them so; with none, `w1`. `files` reads what an upload names: the
 * extension reaches no file but by the program the agent works for.
 */
export function browserHands(deps: {
  readonly panelTab: number | null
  readonly log: (text: string) => void
  readonly prefix?: KeyPrefix
  readonly files: (paths: readonly string[]) => Promise<readonly GivenFile[]>
}): WindowHost & {
  readonly fields: Readonly<Record<string, object>>
  readonly dispose: () => void
} {
  const link = new ProbeLink(chromeInjector)
  const tabs = new HandTabs(deps.panelTab, tabsChrome, deps.prefix)
  const beside = deps.panelTab !== null
  const acts = new HandActs({
    where: beside ? 'beside' : 'own',
    tabs,
    page: (tab) => chromePage(tab.id, { link, held, mac, files: deps.files }),
    go: async (tab, url) => {
      const load = await followed(tab.id, () => chrome.tabs.update(tab.id, { url }))
      if (load.failed !== null) came(load)
      await arrived(tab.id, { link, held })
      return load.here
    },
    come: async (tab) => {
      await loadedTab(tab.id)
      await arrived(tab.id, { link, held })
    },
    shoot: async (tab, subject) =>
      shoot({ link, injector: chromeInjector, held, tab: await tabOf(tab.id) }, subject),
  })
  const groups = beside
    ? new WindowGroups(chromeWindowTabs(deps.panelTab), deps.panelTab, tabs.prefix)
    : null
  const doers: Readonly<Record<Action, (input: Input) => Promise<Done>>> = doersOf(
    acts.doers,
    groups,
  )
  const act = (action: Action) => async (input: Input) => {
    try {
      return answered(action, await doers[action](input))
    } catch (error) {
      deps.log(
        `window ${action}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
      )
      throw error
    }
  }
  return {
    kinds: ['browser'],
    description: description(beside ? 'beside' : 'own', tabs.prefix),
    state: () => [],
    tabs: () => tabs.list(),
    acts: Object.fromEntries(
      [...ACTIONS, ...(beside ? TAB_ACTIONS : [])].map((action) => [action, act(action)]),
    ),
    fields: browserFields(beside ? 'beside' : 'own'),
    dispose: () => tabs.dispose(),
  }
}
