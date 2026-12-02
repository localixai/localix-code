//! The WebView entry is the only place that speaks to the native kit.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Chat, type Bridge } from './app'
import { joinFindRow } from './find-row'
import { createChat } from './session'

declare global {
  /** What the window calls on the chat's page: a frame of localixd's or of the host's. */
  interface Window { A: ReturnType<typeof createChat>['frame'] }
}

const bridge: Bridge = {
  menu: menuAbove,
  menuUnder,
  openLink(url) { post(`o ${url}`) },
}
// localixd's messages are JSON text already: they go out as an action (`k`) as they are.
const chat = createChat({
  send: act,
  wire: (text) => post(`k${text}`),
  relink: () => post('k"relink"'),
})
window.A = chat.frame
createRoot(byId('chat', HTMLElement)).render(<Chat chat={chat} bridge={bridge} />)
joinFindRow(document)
post('r 0 0')
