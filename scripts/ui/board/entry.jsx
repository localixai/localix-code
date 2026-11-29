//! The board's WebView adapter keeps the native JSON contract at its edge.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Board } from './app'
import { createBoard } from './model'

const model = createBoard()
window.B = model.frame
window.E = model.refuse
createRoot(document.getElementById('board')).render(
  <Board model={model} bridge={{ act, under: menuUnder, menu: systemMenu }} />,
)
post('r 0 0')
