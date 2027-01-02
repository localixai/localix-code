/**
 * The small window as one of the first steps: what the shelf at the edge of the screen is, before it is first seen there, the key that has the chat come out
 * of it, where it is to be, which the picture shows as it is chosen, and the switch that Settings has. Only where the host has such a window.
 */
import { useState } from 'react'

import { SwitchRow } from '../controls/setting-rows.tsx'
import { usePreferences } from '../lib/preferences.ts'
import { ShelfScene } from '../shelf/shelf-picture.tsx'
import { StepWords } from '../welcome/steps-frame.tsx'
import { keyWords } from '../workspace/keys.ts'
import { ShelfPlaces } from './shelf-places.tsx'
import { switchSmallWindow } from './switch.ts'

const WHAT = 'A shelf at the edge of the screen shows which chats work, ask or are done.'

export function SmallWindowStep({ on }: { readonly on: boolean }) {
  const keys = keyWords('open-small')
  const { smallEdge } = usePreferences()
  const [first] = useState(smallEdge)
  const [isMoved, setMoved] = useState(false)
  if (smallEdge !== first && !isMoved) setMoved(true)
  return (
    <>
      <ShelfScene place={smallEdge} live={!isMoved} />
      <StepWords
        title="Your Chats over Any App"
        lead={keys === '' ? WHAT : `${WHAT} ${keys} opens the one you are at.`}
      />
      {on ? (
        <div className="lx-welcome-places">
          <ShelfPlaces />
        </div>
      ) : null}
      <div className="lx-welcome-switch">
        <SwitchRow name="Small window" on={on} toggle={() => switchSmallWindow(!on)} />
      </div>
    </>
  )
}
