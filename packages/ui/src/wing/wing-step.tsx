/**
 * Localix Wing as one of the first steps, on a computer that has it: what the small window over other apps does, its switch, and
 * what the system must let it do, asked once it is on.
 */
import type { CSSProperties } from 'react'

import { SwitchRow } from '../home/daemon-rows.tsx'
import { StepWords } from '../welcome/steps-frame.tsx'
import { WingLeaves } from './wing-leaves.tsx'
import type { WingState } from './wing-on.ts'
import { switchWing } from './wing-on.ts'

/** Some app's window, and Wing small over it, listening; in the line of the products' own pictures (`welcome/pictures.tsx`). */
const Picture = () => (
  <svg className="lx-pic lx-pic-hero lx-pic-live" viewBox="6 4 188 112" aria-hidden="true">
    <rect className="lx-pic-frame" x={8} y={6} width={184} height={108} rx={10} pathLength={1} />
    {[24, 36, 48, 60, 72].map((y, index) => (
      <line
        key={y}
        className="lx-pic-text"
        x1={22}
        x2={[120, 150, 104, 88, 76][index]}
        y1={y}
        y2={y}
      />
    ))}
    <rect className="lx-pic-over" x={100} y={58} width={80} height={44} rx={9} />
    <g className="lx-pic-row" style={{ '--row': 0 } as CSSProperties}>
      <rect className="lx-pic-mark" x={109} y={67} width={9} height={9} rx={3} />
      <line className="lx-pic-write" x1={124} x2={170} y1={71.5} y2={71.5} />
    </g>
    {[6, 12, 16, 9, 13, 5].map((tall, index) => (
      <line
        key={index}
        className="lx-pic-voice"
        x1={112 + index * 6}
        x2={112 + index * 6}
        y1={89 - tall / 2}
        y2={89 + tall / 2}
      />
    ))}
  </svg>
)

export function WingStep(props: { readonly wing: WingState; readonly keys: string }) {
  const { wing, keys } = props
  return (
    <>
      <Picture />
      <StepWords
        title="Localix Wing"
        lead={`A small window over the app you are in: it answers, fixes, translates and fills in. Press ${keys} anywhere, and speak or type.`}
      />
      <div className="lx-voice-welcome">
        <div className="lx-steps-rows">
          <SwitchRow name="Localix Wing" on={wing.on} toggle={() => switchWing(!wing.on)} />
          {wing.on ? <WingLeaves wing={wing} missing /> : null}
        </div>
      </div>
    </>
  )
}
