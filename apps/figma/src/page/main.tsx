/**
 * The plugin's page: it says it is there, is given what was kept, and shows the pairing with this
 * computer's localixd until there is one, then the chat. A plugin that localixd stops letting in
 * goes back to the pairing, which says so. The theme is Figma's, light or dark as the person has it.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// Tailwind's theme and utilities, in layers under the ui's own sheets.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/tailwind.css'
// Figma's colours over the ui's tokens: after the ui's sheets, so they win.
// oxlint-disable-next-line import/no-unassigned-import
import './theme.css'

import { consoleLog } from '@localix-code/runtime'
import { FirstLook, FirstPage, watchLinks } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import type { KeptPairing } from '../bridge.ts'
import type { Chat } from './chat.ts'
import { openChat } from './chat.ts'
import { ChatScreen } from './chat-screen.tsx'
import { copy, giveClipboard } from './copying.ts'
import { followTheme } from './follow-theme.ts'
import { PairScreen } from './pair-screen.tsx'
import { keptOf } from './kept-pairing.ts'
import type { PluginPort, Told } from './plugin-port.ts'
import { pluginPort, thisWindow } from './plugin-port.ts'
import { ResizeCorner } from './resize-corner.tsx'
import type { Why } from './words.ts'

type Start = Extract<Told, { readonly type: 'start' }>

type Hearing = { readonly [K in Told['type']]: (m: Extract<Told, { type: K }>) => void }

const browse = (plugin: PluginPort, url: string): void => plugin.post({ type: 'browse', url })

/** Draws what the plugin's other half says it kept: the chat, or the pairing before it. */
function page(plugin: PluginPort, draw: (screen: ReactNode) => void): Hearing {
  let chat: Chat | null = null

  function pair(address: string, why: Why): void {
    draw(
      <PairScreen
        key={why}
        why={why}
        address={address}
        browse={(url) => browse(plugin, url)}
        paired={(pairing) => {
          plugin.post({ type: 'keep', kept: { pairing: keptOf(pairing) } })
          // The other half says again how things stand, now with the pairing: the one way in.
          plugin.post({ type: 'ready' })
        }}
      />,
    )
  }

  function talk(start: Start, pairing: KeptPairing): void {
    const { address, kept, selection, draws } = start
    const opened = openChat({
      plugin,
      address,
      pairing,
      kept,
      draws,
      refused: () => {
        if (chat !== opened) return
        chat = null
        opened.close()
        plugin.post({ type: 'keep', kept: { pairing: null } })
        pair(address, 'lost')
      },
    })
    chat = opened
    opened.select(selection)
    draw(<ChatScreen chat={opened} />)
  }

  return {
    selection: ({ selection }) => chat?.select(selection),
    start: (start) => {
      const { kept, address } = start
      chat?.close()
      if (kept.pairing === null) pair(address, 'first')
      else talk(start, kept.pairing)
    },
  }
}

/** How long the other half of the plugin has to say what was kept before the page says it did not. */
const ANSWER_MS = 5_000

/** Figma did not answer the page: said, never an empty window. */
function NoAnswer() {
  return (
    <FirstPage>
      <FirstLook title="Figma did not answer" lead="Close this window and open the plugin again.">
        {null}
      </FirstLook>
    </FirstPage>
  )
}

function run(): void {
  const plugin = pluginPort(thisWindow())
  const element = document.getElementById('root')
  if (element === null) return
  const root = createRoot(element)
  document.documentElement.dataset['look'] = 'browser'
  followTheme(document.documentElement)
  giveClipboard()
  watchLinks({
    open: async (url) => browse(plugin, url),
    copy,
    tabs: false,
    log: (text) => consoleLog.warn(text),
  })
  let resizes = false
  const heard = page(plugin, (screen) =>
    root.render(
      <StrictMode>
        {screen}
        {resizes ? <ResizeCorner resize={(size) => plugin.post({ type: 'size', size })} /> : null}
      </StrictMode>,
    ),
  )
  plugin.hear((message) => {
    if ('resizes' in message) ({ resizes } = message)
    ;(heard[message.type] as (m: Told) => void)(message)
  })
  const unanswered = setTimeout(() => root.render(<NoAnswer />), ANSWER_MS)
  const started = plugin.hear(() => {
    clearTimeout(unanswered)
    started()
  })
  plugin.post({ type: 'ready' })
}

run()
