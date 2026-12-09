/**
 * The layer the phone puts the ui's dialogs in: a modal dialog of the same kind as its sheets
 * (they are dialogs of one library at one version), so a dialog over a sheet is a layer over a
 * layer as a sheet over a sheet is: the sheet under it stops holding focus and the pointer, the
 * dialog's field takes the keys, and Escape or a tap outside is Cancel. Its look is the ui's; one
 * that asks before something is lost is felt as a warning as it appears.
 */
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useCallback, type ReactNode } from 'react'

import { feelKit } from '../lib/feel.ts'

/**
 * A dialog that asks before something is lost (the ui's `danger` tone) is felt as a warning, the
 * moment its card is on the page: the portal mounts it a render after the layer, so the card is
 * read as it attaches, not in the layer's own effect.
 */
function useWarnOnDanger(): (node: HTMLDivElement | null) => void {
  return useCallback((node: HTMLDivElement | null) => {
    if (node?.querySelector('[data-tone="danger"]')) feelKit('warning')
  }, [])
}

export function DialogLayer(props: { readonly card: ReactNode; readonly close: () => void }) {
  const content = useWarnOnDanger()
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
          ref={content}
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
