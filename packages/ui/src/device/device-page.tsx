/**
 * The page of a device's tab before it is a device's (TERM-183): one title over whatever the
 * computer has to say, the devices to choose from or the program they need, on the screen every
 * choice of a start stands on, so one gives way to the other with nothing moving.
 */
import type { ReactNode } from 'react'

import { StartScreen } from '../first-run/start-screen.tsx'

export function DevicePage(props: {
  readonly lead?: string
  readonly children?: ReactNode
  readonly foot?: ReactNode
}) {
  return (
    <StartScreen
      at="devices"
      order={0}
      head={{}}
      still
      title="Open a Device"
      lead={props.lead}
      foot={props.foot}
    >
      {props.children}
    </StartScreen>
  )
}
