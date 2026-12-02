//! The board's WebView adapter keeps the native JSON contract at its edge.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Board } from './app'
import { type BoardModel, createBoard } from './model'

declare global {
  interface Window {
    /** The app paints the board with a frame. */
    B: BoardModel['frame']
    /** The app refuses an action, with the words the person reads. */
    E: BoardModel['refuse']
  }
}

const model = createBoard()
window.B = model.frame
window.E = model.refuse
const root = document.getElementById('board')
if (!root) throw new Error('the board page has no #board')
createRoot(root).render(
  <Board model={model} bridge={{ act, under: menuUnder, menu: systemMenu }} />,
)
post('r 0 0')
