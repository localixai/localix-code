/**
 * The corner a person makes the plugin's window larger by: Figma draws its window with no edge to
 * pull, so the page has one, at the bottom right as a system's window does. Pulled with the
 * pointer, or moved a step at a time with the arrow keys.
 */
import type { KeyboardEvent, PointerEvent } from 'react'
import { useRef } from 'react'

import type { WindowSize } from '../bridge.ts'

const STEP = 24
const KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
}

export function ResizeCorner({ resize }: { readonly resize: (size: WindowSize) => void }) {
  // Where the pull began, and the window's size then; the screen's own points, since the page's
  // move with the window.
  const pull = useRef<{ x: number; y: number; width: number; height: number } | null>(null)
  const by = (width: number, height: number): void =>
    resize({ width: innerWidth + width, height: innerHeight + height })
  return (
    <button
      type="button"
      className="figma-resize"
      aria-label="Resize the window"
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const { screenX: x, screenY: y } = event
        pull.current = { x, y, width: innerWidth, height: innerHeight }
      }}
      onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
        const from = pull.current
        if (from === null) return
        resize({
          width: from.width + event.screenX - from.x,
          height: from.height + event.screenY - from.y,
        })
      }}
      onLostPointerCapture={() => {
        pull.current = null
      }}
      onKeyDown={(event: KeyboardEvent) => {
        const step = KEYS[event.key]
        if (step === undefined) return
        event.preventDefault()
        by(...step)
      }}
    />
  )
}
