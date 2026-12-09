/**
 * The welcome as a page of its own, for a host that lays it over its whole window (the app, over
 * every view the window holds) rather than over a chat: the same steps the chat would show, in
 * the same root as the ui's, and `done` when the person finishes or skips it.
 */
import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import type { Slots } from '../slots.tsx'
import { SlotsProvider } from '../slots.tsx'
import type { Product } from '../welcome/products.ts'
import { Welcome } from '../welcome/welcome.tsx'

/** Draws the welcome of `slots.here` alone in `element`; `done` once it is finished. */
export function mountWelcome(
  element: HTMLElement,
  slots: Slots & { readonly here: Product },
  done: () => void,
): void {
  createRoot(element).render(
    <StrictMode>
      <MotionConfig reducedMotion="user">
        <SlotsProvider value={slots}>
          <div className="lx-app">
            <Welcome here={slots.here} done={done} />
          </div>
        </SlotsProvider>
      </MotionConfig>
    </StrictMode>,
  )
}
