/**
 * The dropdown in the shared menu look.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/dropdown-menu.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { cn } from '@localix-code/ui'
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { getActivePortalContainer } from '../lib/portal.ts'
import { MENU_SURFACE, createMenuRows, keepMovedFocus } from './menu/menu-parts.tsx'

/** The Radix dropdown in the shared menu look, so a "⋯" menu and a right-click menu are one family. */
const PLACEMENT =
  'max-h-(--radix-dropdown-menu-content-available-height) origin-(--radix-dropdown-menu-content-transform-origin)'

const DropdownMenu = DropdownMenuPrimitive.Root
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger

const rows = createMenuRows(DropdownMenuPrimitive, 'dropdown-menu', PLACEMENT)
const DropdownMenuItem = rows.Item

function DropdownMenuContent({
  className,
  sideOffset = 4,
  collisionPadding = 8,
  onCloseAutoFocus,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal container={getActivePortalContainer()}>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          keepMovedFocus(event)
        }}
        className={cn(MENU_SURFACE, PLACEMENT, className)}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  )
}

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem }
