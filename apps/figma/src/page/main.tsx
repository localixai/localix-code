/**
 * The plugin's page: it says it is there, is given what was kept, and shows what follows from it
 * (`screens.tsx`). The theme is Figma's, light or dark as the person has it.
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
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { copy, giveClipboard } from './copying.ts'
import { followTheme } from './follow-theme.ts'
import type { Told } from './plugin-port.ts'
import { pluginPort, thisWindow } from './plugin-port.ts'
import { ResizeCorner } from './resize-corner.tsx'
import { screens } from './screens.tsx'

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
    open: async (url) => plugin.post({ type: 'browse', url }),
    copy,
    tabs: false,
    log: (text) => consoleLog.warn(text),
  })
  let resizes = false
  const heard = screens(plugin, (screen) =>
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
