/**
 * The hands' bench: a page of the extension's own, in the e2e build alone (`vite.e2e.config.ts`),
 * that serves the same window tool the panel and the worker serve and hands it to the test, which
 * calls it from outside. The pages under test are never attached to: a debugger of the test's
 * would keep a page out of sight awake and hide what a person's Chrome does.
 */
import type { WindowTool } from '@localix-code/runtime'
import { respond, windowTool } from '@localix-code/runtime'

import { browserHands } from '../../../src/hands/index.ts'
import { agentTools } from '../../../src/panel/agent-tools.ts'

/** The file every path names here, and its bytes: a test says no path of this computer. */
const FILE = 'aGVsbG8gYnl0ZXM='
const files = async (paths: readonly string[]) =>
  paths.map((path) => ({ path, name: path.split('/').at(-1) ?? path, data: FILE }))

const tools = new Map<string, WindowTool>()
const servers = new Map<string, ReturnType<typeof agentTools>['tools']>()

/** Until tab `tab` has loaded. */
function loaded(tab: number): Promise<void> {
  return new Promise((done) => {
    const heard = (id: number, change: { readonly status?: string }): void => {
      if (id !== tab || change.status !== 'complete') return
      chrome.tabs.onUpdated.removeListener(heard)
      done()
    }
    chrome.tabs.onUpdated.addListener(heard)
    void chrome.tabs.get(tab).then((now) => heard(tab, { status: now.status ?? '' }))
  })
}

const bench = {
  /** A caller of its own: beside the tab `panelTab`, or with none in tabs of its own. */
  make(name: string, panelTab: number | null): void {
    tools.set(name, windowTool(browserHands({ panelTab, log: () => undefined, files })))
  },
  /** One call as an agent makes it, and how long it took. */
  async call(name: string, input: Readonly<Record<string, unknown>>) {
    const tool = tools.get(name)
    if (tool === undefined) throw new Error(`no caller ${name}`)
    const from = performance.now()
    const answer = await tool.call(input)
    return { ...answer, ms: Math.round(performance.now() - from) }
  },
  info: (name: string) => tools.get(name)?.info,
  /** The MCP server the panel beside tab `panelTab` would serve its chat's agent. */
  serve(name: string, panelTab: number | null): void {
    const hands = browserHands({ panelTab, log: () => undefined, files })
    servers.set(name, agentTools(hands, undefined, panelTab !== null).tools)
  },
  /** One message of the agent's to that server, and its answer. */
  async respond(name: string, method: string, params: unknown): Promise<unknown> {
    const box = servers.get(name)
    if (box === undefined) throw new Error(`no server ${name}`)
    return respond(box, method, params)
  },
  /** A window at `url`, loaded: its tab, behind another when it is to be. */
  async openWindow(url: string, behind: boolean): Promise<number> {
    const made = await chrome.windows.create({ url, width: 1280, height: 860, focused: false })
    const tab = made?.tabs?.[0]?.id
    if (made?.id === undefined || tab === undefined) throw new Error('no window')
    await loaded(tab)
    if (behind) await chrome.tabs.create({ windowId: made.id, url: 'about:blank', active: true })
    return tab
  },
  async closeWindowOf(tab: number): Promise<void> {
    const { windowId } = await chrome.tabs.get(tab)
    await chrome.windows.remove(windowId)
  },
  /** What the page of `tab` says it saw happen (its `saw`), read in the page's own world. */
  async saw(tab: number): Promise<unknown> {
    const [one] = await chrome.scripting.executeScript({
      target: { tabId: tab },
      world: 'MAIN',
      func: () => JSON.parse(JSON.stringify(Reflect.get(window, 'saw') ?? null)) as unknown,
    })
    return one?.result
  },
}

Object.assign(globalThis, { bench })
