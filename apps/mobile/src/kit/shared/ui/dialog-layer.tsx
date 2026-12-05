/**
 * The layer the phone puts the ui's dialogs in: a modal dialog of the same kind as its sheets
 * (they are dialogs of one library at one version), so a dialog over a sheet is a layer over a
 * layer as a sheet over a sheet is: the sheet under it stops holding focus and the pointer, the
 * dialog's field takes the keys, and Escape or a tap outside is Cancel. Its look is the ui's.
 */
import { Dialog as DialogPrimitive } from 'radix-ui'
import type { ReactNode } from 'react'

export function DialogLayer(props: { readonly card: ReactNode; readonly close: () => void }) {
  return (
    <DialogPrimitive.Root
      open
      modal
      onOpenChange={(open) => {
        if (!open) props.close()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-label="Dialog"
          aria-describedby={undefined}
          // The card focuses its own field, or the act it asks about.
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          {props.card}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
