//! The WebView entry is the only place that speaks to the native kit.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Chat } from './app'
import { createChat } from './session'

const bridge = {
  menu: menuAbove,
  across: observeAcross,
  inView(row, item) { rowInView(row, item); rowEdges(row) },
  openLink(url) { post(`o ${url}`) },
  terminal() { act('terminal') },
}
const chat = createChat({
  send: act,
  relink: () => act('relink'),
  install: () => act({ open: 'https://dl.localix.ai' }),
})
window.A = chat.frame
createRoot(document.getElementById('chat')).render(<Chat chat={chat} bridge={bridge} />)
post('r 0 0')
