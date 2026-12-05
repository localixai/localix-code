/**
 * A short word to the person from the app itself (a file that could not be attached), where the
 * chat has no place of its own for it: one quiet card over the foot of the screen, above the
 * composer, that goes by itself after a while or at a tap. It lies over the chat and moves
 * nothing; a new word takes the place of the one shown.
 */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

/** How long a word stays, long enough to read a sentence twice. */
const SHOWN_MS = 6000

let show: ((text: string) => void) | null = null

/** Tells the person `text`; before `watchToasts` ran, nothing is shown. */
export function tell(text: string): void {
  show?.(text)
}

function ToastLayer() {
  const [text, setText] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  useEffect(() => {
    show = (next) => {
      setText(next)
      setRound((count) => count + 1)
    }
    return () => {
      show = null
    }
  }, [])
  useEffect(() => {
    const timer = text === null ? null : window.setTimeout(() => setText(null), SHOWN_MS)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [text, round])
  if (text === null) return null
  return (
    <div className="phone-toast" role="status" key={round} onClick={() => setText(null)}>
      {text}
    </div>
  )
}

/** Puts the toast's layer on the page, once. */
export function watchToasts(): void {
  const element = document.body.appendChild(document.createElement('div'))
  createRoot(element).render(<ToastLayer />)
}
