/**
 * The small window as one of the first steps: what the shelf at the edge of the screen is, before it is first seen there, the key that has the chat come out
 * of it, and the switch that Settings has. Only where the host has such a window.
 */
import { SwitchRow } from '../controls/setting-rows.tsx'
import { ProductPicture } from '../welcome/pictures.tsx'
import { StepWords } from '../welcome/steps-frame.tsx'
import { keyWords } from '../workspace/keys.ts'
import { switchSmallWindow } from './switch.ts'

const WHAT = 'A shelf at the edge of the screen shows which chats work, ask or are done.'

export function SmallWindowStep({ on }: { readonly on: boolean }) {
  const keys = keyWords('open-small')
  return (
    <>
      <ProductPicture product="shelf" size="hero" live />
      <StepWords
        title="Your Chats over Any App"
        lead={keys === '' ? WHAT : `${WHAT} ${keys} opens the one you are at.`}
      />
      <div className="lx-welcome-switch">
        <SwitchRow name="Small window" on={on} toggle={() => switchSmallWindow(!on)} />
      </div>
    </>
  )
}
