/**
 * The side panel: the chat beside one tab. Chrome starts localixd for it (`native/port.ts`): no
 * port, no token, nothing to set. Until localixd answers, the panel shows the setup screen
 * (`setup/`), which says the one command that installs or mends it and opens the chat by itself
 * once it does. Then it finds its tab, runs the shared client in this page (the runtime's
 * `createPageClient`, over Chrome's native messaging), mounts the shared ui with New Chat and
 * History in its corner, and tells the composer what the tab shows as it changes, so the page is
 * offered as the prompt's context. Every new chat starts in a folder of its own under the chats'
 * folder localixd named (`chat-folder.ts`), the one place the browser may reach. The agent gets
 * hands in the browser: the `window` tool on the panel's tab and the tabs it opens (`hands/`),
 * served by this page to the agent through localixd (`agent-tools.ts`), the files each chat's own
 * (`chat-hands.ts`), held as long as its turn lasts (`turn-hands.ts`). A selection the person
 * asked about from the page's right-click menu comes into the draft quoted (`asks-in.ts`).
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// Tailwind's theme and utilities, in layers under the ui's own sheets.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/tailwind.css'
// The browser's light and dark over the ui's tokens: after the ui's sheets, so it wins.
// oxlint-disable-next-line import/no-unassigned-import
import './theme.css'
// oxlint-disable-next-line import/no-unassigned-import

import type { Intent, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import {
  consoleLog,
  createPageClient,
  followPresence,
  pageActions,
  presenceOf,
} from '@localix-code/runtime'
import { ChatCorner, createPageStore, mount } from '@localix-code/ui'
import type { Transport } from '@localix-ai/localixd-sdk'
import { createRoot } from 'react-dom/client'

import pkg from '../../package.json'
import type { Opened } from '../native/port.ts'
import { HOST, openNative } from '../native/port.ts'
import { REACHED } from '../reached.ts'
import { SetupScreen } from '../setup/setup-screen.tsx'
import { holding, sharedHands } from '../hands/index.ts'
import { panelServer } from './agent-tools.ts'
import { takeAsks } from './asks-in.ts'
import { chatHands } from './chat-hands.ts'
import { chatFolderName, randomTail, withOwnFolders } from './chat-folder.ts'
import { panelIntents, panelReaders } from './intents.ts'
import { panelTab, watchTab } from './tab.ts'
import { turnsHeard, withTurns } from './turn-hands.ts'

/** The panel's one view: the chat. */
const VIEW = viewId('panel') as ViewId

/** localixd, started by Chrome for this panel; the worker, which may be waiting for one, is told. */
const open = async (): Promise<Opened> => {
  const opened = await openNative({
    connect: () => chrome.runtime.connectNative(HOST),
    lastError: () => chrome.runtime.lastError?.message,
  })
  // With nobody to hear it Chrome refuses it: the worker tries by itself as it starts.
  chrome.runtime.sendMessage(REACHED).catch(() => undefined)
  return opened
}

/** The system Chrome runs on, for how the setup screen says to open a terminal. */
const platform = (): string =>
  (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ''

/** A fresh element for what fills the panel, the setup screen's taken away first. */
function freshRoot(): HTMLElement {
  const root = document.createElement('div')
  root.id = 'root'
  document.getElementById('root')?.replaceWith(root)
  if (root.parentElement === null) document.body.append(root)
  return root
}

/** The chat, once localixd said hello: its first connection is the one that did. */
async function chat(first: Opened): Promise<void> {
  const tab = await panelTab(location.search)
  // The store posts what the person does; the client is made next, so it is reached late.
  const intents: { act: (intent: Intent) => void } = { act: () => undefined }
  const store = createPageStore({
    post: (intent) => intents.act(intent),
    saved: null,
    save: () => undefined,
  })
  const post = store.receive
  let kept: Transport | null = first.transport
  const { host } = sharedHands({ panelTab: tab, log: (text) => consoleLog.info(text) })
  const client = createPageClient({
    post,
    connect: async () => {
      const transport = kept
      kept = null
      return transport ?? (await open()).transport
    },
    folder: first.hello.chats,
    client: {
      name: 'localix-code-chrome',
      title: 'Localix Code for Chrome',
      version: pkg.version,
    },
    view: VIEW,
    answers: (parts) =>
      panelIntents(
        { ...parts, post, copy: (text) => navigator.clipboard.writeText(text), log: consoleLog },
        VIEW,
      ),
    readers: () => panelReaders(consoleLog),
    daemonActions: pageActions(),
    log: consoleLog,
    // The panel is beside one chat at a time: the chats it serves share its tabs, not their files.
    mcp: {
      server: panelServer(),
      tools: chatHands({
        host,
        request: (...asked) => client.request(...asked),
        chats: first.hello.chats,
        folderOf: (called) => {
          const { open: chats, sessions } = store.snapshot().view
          return [...Object.values(chats), ...sessions].find(({ id }) => id === called)?.cwd ?? null
        },
      }),
    },
  })
  const act = withOwnFolders({
    chats: first.hello.chats,
    act: client.act,
    request: client.request,
    name: () => chatFolderName(new Date(), randomTail),
    log: (text) => consoleLog.warn(text),
  })
  followPresence(window, (moment) => client.hostEvent(presenceOf(moment)))
  // Cancel on Chrome's bar ends the agent's work in every tab, until the person writes again.
  holding.cancelEndsAll()
  intents.act = withTurns(holding, act)
  // The browser is let go once the agent's turn ended, and as the panel closes.
  const turns = turnsHeard(holding)
  store.subscribe(() => turns(store.snapshot().view.sessions))
  addEventListener('pagehide', () => holding.releaseAll())
  // The tab beside the panel is what the composer offers when nothing else is attached.
  if (tab !== null)
    watchTab(tab, (page) =>
      post({
        type: 'sight',
        sight: page && {
          kind: 'page',
          target: { kind: 'chrome', tab: page.tab },
          epoch: null,
          url: page.url,
          label: page.title || page.url,
        },
      }),
    )
  mount(freshRoot(), store, { here: 'chrome', corner: <ChatCorner tell={post} /> })
  client.act({ type: 'ready' })
  // A right-click's question about the page's selection, put into the draft.
  if (tab !== null) takeAsks(tab, (parts) => post({ type: 'insert', parts }))
}

function start(): void {
  const setup = createRoot(freshRoot())
  const opened = (done: Opened): void => {
    setup.unmount()
    chat(done).catch((error: unknown) =>
      consoleLog.error(`the chat did not start: ${String(error)}`),
    )
  }
  setup.render(<SetupScreen open={open} opened={opened} platform={platform()} />)
}

start()
