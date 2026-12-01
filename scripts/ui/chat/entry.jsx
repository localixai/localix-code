//! The WebView entry is the only place that speaks to the native kit.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Chat } from './app'
import { createChat } from './session'

const bridge = {
  menu: menuAbove,
  menuUnder,
  openLink(url) { post(`o ${url}`) },
}
// localixd's messages are JSON text already: they go out as an action (`k`) as they are.
const chat = createChat({
  send: act,
  wire: (text) => post(`k${text}`),
  relink: () => act('relink'),
})
window.A = chat.frame
createRoot(document.getElementById('chat')).render(<Chat chat={chat} bridge={bridge} />)
post('r 0 0')
