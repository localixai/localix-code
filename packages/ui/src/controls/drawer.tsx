/**
 * The ui's drawer: a sheet that rises from the bottom of the page over a veil, as wide as the page
 * up to a reading width, most of its height, for a choice that needs room (the model picker). A
 * click on the veil or Escape closes it (Escape is its content's to handle, so a field inside can
 * take it first); a host with a layer stack (the phone's Back) is told it opened
 * (`Slots.useLayer`). Its content keeps the focus it takes; closing gives it back to the opener.
 */
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { useSlots } from '../slots.tsx'

export interface DrawerProps {
  readonly open: boolean
  readonly close: () => void
  /** Its name for assistive tools. */
  readonly title: string
  readonly className?: string
  readonly children: ReactNode
}

function noLayer(): void {}

export function Drawer({ open, close, title, className, children }: DrawerProps) {
  const useLayer = useSlots().useLayer ?? noLayer
  useLayer(open, close)
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div className="lx-app lx-drawer-layer">
      <div
        className="lx-drawer-veil"
        aria-hidden="true"
        onMouseDown={(event) => event.preventDefault()}
        onClick={close}
      />
      <section
        className={className ? `lx-drawer ${className}` : 'lx-drawer'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="lx-drawer-grip" aria-hidden="true" />
        {children}
      </section>
    </div>,
    document.body,
  )
}
