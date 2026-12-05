/**
 * The sheet that slides from an edge (the drawer from the left, a sheet from the bottom).
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/drawer.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { useState, type ComponentProps } from 'react'
import { Drawer as DrawerPrimitive } from 'vaul'
import { TYPE } from '../lib/kit.ts'
import { RADIX_OVERLAY_TRANSITION_CLASS } from '../lib/motion.ts'
import { getActivePortalContainer } from '../lib/portal.ts'
import { cn } from '../lib/utils.ts'
import { useSheetGestures, type DrawerEdge } from './drawer-gesture.ts'
import { layerZ } from './layer-store.ts'

const DEFAULT_HEIGHT = '90dvh'

/**
 * The grab mark of each edge: small to see, 44px to a finger (`touch-hit`, C3). The whole sheet
 * drags (drawer-gesture.ts), so the mark says that it can, rather than being the only place.
 */
const HANDLE: { readonly [E in DrawerEdge]: string | null } = {
  bottom: 'relative mx-auto mt-2 h-1 w-10 shrink-0',
  left: 'absolute top-1/2 right-1.5 h-10 w-1 -translate-y-1/2',
  top: null,
  right: null,
}

function Drawer({
  shouldScaleBackground = false,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Root>) {
  return (
    <DrawerPrimitive.Root
      data-slot="drawer"
      {...props}
      shouldScaleBackground={shouldScaleBackground}
      setBackgroundColorOnScale={false}
      noBodyStyles
    />
  )
}

function DrawerTrigger({ ...props }: ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerPortal({ container, ...props }: ComponentProps<typeof DrawerPrimitive.Portal>) {
  return (
    <DrawerPrimitive.Portal
      data-slot="drawer-portal"
      container={container ?? getActivePortalContainer()}
      {...props}
    />
  )
}

function DrawerClose({ ...props }: ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({ className, ...props }: ComponentProps<typeof DrawerPrimitive.Overlay>) {
  return (
    <DrawerPrimitive.Overlay
      data-slot="drawer-overlay"
      className={cn('scrim fixed inset-0', RADIX_OVERLAY_TRANSITION_CLASS, className)}
      {...props}
    />
  )
}

interface DrawerContentProps extends ComponentProps<typeof DrawerPrimitive.Content> {
  /** A CSS height (`88dvh`, `100dvh`, `auto`): it follows the viewport without a measure. */
  height?: string
  /** The edge it slides from, as the root's `direction`: which drag closes it, where its mark is. */
  edge?: DrawerEdge
  /** Its place on the layer stack (`useLayer`): a sheet opened from a sheet stands above it. */
  depth?: number
}

function DrawerContent({
  className,
  children,
  forceMount,
  height = DEFAULT_HEIGHT,
  edge = 'bottom',
  depth = 0,
  ref,
  style,
  ...props
}: DrawerContentProps) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  useSheetGestures(node, edge)
  const handle = HANDLE[edge]

  const setRef = (element: HTMLDivElement | null): void => {
    setNode(element)
    if (typeof ref === 'function') ref(element)
    else if (ref) ref.current = element
  }

  return (
    <DrawerPortal forceMount={forceMount}>
      <DrawerOverlay
        forceMount={forceMount}
        style={{ zIndex: layerZ(depth, 'scrim') }}
        className={forceMount ? 'data-[state=closed]:hidden' : undefined}
      />
      <DrawerPrimitive.Content
        forceMount={forceMount}
        ref={setRef}
        data-slot="drawer-content"
        style={{ height, zIndex: layerZ(depth, 'surface'), ...style }}
        className={cn(
          // `overflow-clip`, never `hidden`: vaul draws a `::after` twice the sheet's height
          // beyond its edge, and a box that hides its overflow is still a scroller that `focus()`
          // or `scrollIntoView` moves onto that blank. The body inside is the one that scrolls.
          'group/drawer-content fixed flex flex-col overflow-clip border-control-border bg-surface-raised text-popover-foreground shadow-drawer focus:outline-none',
          'data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[80dvh] data-[vaul-drawer-direction=top]:rounded-b-(--radius) data-[vaul-drawer-direction=top]:border-b',
          'data-[vaul-drawer-direction=bottom]:shadow-sheet data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:mt-24 data-[vaul-drawer-direction=bottom]:rounded-t-2xl data-[vaul-drawer-direction=bottom]:border-t',
          'data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:right-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:border-l data-[vaul-drawer-direction=right]:sm:max-w-sm',
          'data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:left-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:border-r data-[vaul-drawer-direction=left]:sm:max-w-sm',
          // Centered on wide screens.
          'data-[vaul-drawer-direction=bottom]:md:left-1/2 data-[vaul-drawer-direction=bottom]:md:w-[min(92%,51.25rem)] data-[vaul-drawer-direction=bottom]:md:-translate-x-1/2',
          className,
          forceMount && 'data-[state=closed]:pointer-events-none data-[state=closed]:invisible',
        )}
        {...props}
      >
        {handle ? (
          <div
            aria-hidden="true"
            data-slot="drawer-handle"
            className={cn(
              'touch-hit cursor-grab rounded-full bg-foreground/15 active:cursor-grabbing',
              handle,
            )}
          />
        ) : null}
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="drawer-header"
      className={cn('flex shrink-0 flex-col gap-1 p-4 text-left', className)}
      {...props}
    />
  )
}

function DrawerTitle({ className, ...props }: ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn(TYPE.title, 'font-heading text-base text-foreground sm:text-lg', className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerPortal,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
}
