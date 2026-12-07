/**
 * Where a composer's picker is drawn: in the host's own frame when it gives one (`Slots.panel`,
 * the phone's sheet from the bottom with its swipes), else in the ui's drawer from the bottom
 * (`drawer`: the model picker, which needs room), else in a popover over its chip (the model's
 * settings). On a phone both open in the same sheet.
 */
import type { ReactNode, RefObject } from 'react'

import type { PanelPlace } from '../../controls/popover.tsx'
import { Drawer } from '../../controls/drawer.tsx'
import { Popover } from '../../controls/popover.tsx'
import { useSlots } from '../../slots.tsx'

export function PickerFrame(props: {
  readonly open: boolean
  /** Where the popover stands, measured by its chip; null leaves it to the popover's side. */
  readonly place: PanelPlace | null
  readonly close: () => void
  readonly anchor: RefObject<HTMLDivElement | null>
  /** The frame's name for assistive tools (the phone's sheet shows none). */
  readonly title: string
  readonly className: string
  /** Whether the popover waits for its place before it opens. */
  readonly placed?: boolean
  /** Drawn in the drawer rather than a popover. */
  readonly drawer?: boolean
  readonly children: ReactNode
}) {
  const frame = useSlots().panel
  if (frame)
    return frame({ open: props.open, title: props.title, close: props.close, body: props.children })
  if (props.drawer)
    return (
      <Drawer open={props.open} close={props.close} title={props.title} className={props.className}>
        {props.children}
      </Drawer>
    )
  const ready = props.placed === false || props.place !== null
  return (
    <Popover
      open={props.open && ready}
      close={props.close}
      anchor={props.anchor}
      side="top"
      className={props.className}
      {...(props.place ? { place: props.place } : {})}
      escape={false}
    >
      {props.children}
    </Popover>
  )
}
