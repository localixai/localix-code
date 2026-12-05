/**
 * The rows both menu families draw alike.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/menu/menu-parts.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { ChevronRight } from 'lucide-react'
import type { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui'
import type { ComponentProps, ComponentType, ReactNode } from 'react'
import { PRESS, SURFACE } from '../../lib/kit.ts'
import { RADIX_FLOATING_TRANSITION_CLASS } from '../../lib/motion.ts'
import { getActivePortalContainer } from '../../lib/portal.ts'
import { cn } from '../../lib/utils.ts'

/**
 * The one look of every menu, right-click and dropdown alike (Localix `POPOVER_SURFACE` and
 * `MENU_*`): frosted glass (`.glass-surface`), 12px corners, 24px rows for a fine pointer and
 * 44px for a finger, an answer to a click in 100ms.
 */
export const MENU_SURFACE = cn(
  SURFACE.overlay,
  'z-(--z-popover) min-w-40 max-w-88 overflow-x-hidden overflow-y-auto overscroll-contain p-1',
  RADIX_FLOATING_TRANSITION_CLASS,
  'duration-100 data-[state=closed]:duration-100',
)

/*
 * A row sits on glass, so its tint is the glass token (`--glass-hover`), not the page's. Its
 * corner is the panel's 12px minus the 4px between them: 8px (`rounded-md`).
 */
const MENU_ITEM = cn(
  PRESS.row,
  "relative flex min-h-6 cursor-default items-center gap-2 rounded-md px-2 py-1 text-xs/4 text-foreground outline-hidden select-none duration-(--duration-fast) ease-(--ease-soft) focus:bg-glass-hover data-[highlighted]:bg-glass-hover data-[state=open]:bg-glass-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50 pointer-coarse:min-h-11 pointer-coarse:text-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
)

const MENU_DANGER =
  'text-destructive focus:bg-destructive/10 data-[highlighted]:bg-destructive/10 [&_svg]:text-destructive'

const MENU_LABEL = 'px-2 pt-1.5 pb-1 text-2xs font-medium text-text-faint select-none'

const MENU_SEPARATOR = '-mx-1 my-1 h-px bg-glass-border'

/**
 * A menu gives focus back to its trigger when it closes, unless the chosen action already moved
 * it (Rename's input, a confirm dialog): taking it back would blur that input and close it.
 */
export function keepMovedFocus(event: Event): void {
  const active = document.activeElement
  if (active && active !== document.body) event.preventDefault()
}

type Part<K extends 'Item' | 'Label' | 'Separator' | 'SubTrigger' | 'SubContent'> = ComponentProps<
  (typeof DropdownMenuPrimitive)[K]
>

/** The parts of a Radix menu namespace (ContextMenu or DropdownMenu) the rows render with. */
interface MenuPrimitives {
  Portal: ComponentType<{ container?: HTMLElement | null; children?: ReactNode }>
  Item: ComponentType<Part<'Item'>>
  Label: ComponentType<Part<'Label'>>
  Separator: ComponentType<Part<'Separator'>>
  SubTrigger: ComponentType<Part<'SubTrigger'>>
  SubContent: ComponentType<Part<'SubContent'>>
}

/**
 * The rows both Radix menu families draw alike (Localix `createMenuRows`): Radix builds both on
 * one menu primitive, so only the namespace differs. A row added here reaches both menus.
 * `placement` is the family's own height cap and transform origin, written out in full so
 * Tailwind finds the classes.
 */
export function createMenuRows(P: MenuPrimitives, slot: string, placement: string) {
  function Item({
    className,
    tone = 'default',
    ...props
  }: Part<'Item'> & { tone?: 'default' | 'danger' }) {
    return (
      <P.Item
        data-slot={`${slot}-item`}
        className={cn(MENU_ITEM, tone === 'danger' && MENU_DANGER, className)}
        {...props}
      />
    )
  }

  function Label({ className, ...props }: Part<'Label'>) {
    const Primitive = P.Label
    return <Primitive className={cn(MENU_LABEL, className)} {...props} />
  }

  function Separator({ className, ...props }: Part<'Separator'>) {
    const Primitive = P.Separator
    return <Primitive className={cn(MENU_SEPARATOR, className)} {...props} />
  }

  function SubTrigger({ className, children, ...props }: Part<'SubTrigger'>) {
    const Primitive = P.SubTrigger
    return (
      <Primitive className={cn(MENU_ITEM, className)} {...props}>
        {children}
        <ChevronRight aria-hidden="true" className="ml-auto size-3.5 text-text-faint" />
      </Primitive>
    )
  }

  /** Portalled: inside the scrolling parent panel a submenu would be clipped by it. */
  function SubContent({
    className,
    sideOffset = 2,
    alignOffset = -4,
    collisionPadding = 8,
    ...props
  }: Part<'SubContent'>) {
    return (
      <P.Portal container={getActivePortalContainer() ?? null}>
        <P.SubContent
          sideOffset={sideOffset}
          alignOffset={alignOffset}
          collisionPadding={collisionPadding}
          className={cn(MENU_SURFACE, placement, className)}
          {...props}
        />
      </P.Portal>
    )
  }

  return { Item, Label, Separator, SubTrigger, SubContent }
}
