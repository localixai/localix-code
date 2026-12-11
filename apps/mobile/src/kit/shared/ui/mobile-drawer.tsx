/**
 * The phone's drawer: a sheet from the bottom, or the navigation drawer from the left.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/mobile-drawer.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { cn } from '@localix-code/ui'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useEffect, useRef, type ReactNode } from 'react'
import { feelKit } from '../lib/feel.ts'
import { Drawer, DrawerContent, DrawerTrigger } from './drawer.tsx'
import { useLayer } from './layer-store.ts'
import { DrawerFocusScope, DrawerLayout, RetainedBackdrop } from './mobile-drawer-parts.tsx'
import { SettlingHeight } from './settling-height.tsx'
import { useSheetRelease } from './sheet-release.ts'
import { useSnaps } from './sheet-snaps.ts'

interface MobileDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The accessible name; it is also the visible title unless `headerContent` replaces it. */
  title: string
  children: ReactNode
  trigger?: ReactNode
  height?: string
  returnFocus?: () => void
  /** Replaces the visible title with a compact toolbar while keeping the accessible name. */
  headerContent?: ReactNode
  showHeader?: boolean
  /** Keeps the content mounted while closed, so panel state (a preview frame) survives. */
  keepMounted?: boolean
  /**
   * `bottom`: a sheet of `height`. `left`: the full-height navigation drawer, `min(85vw, 360px)`
   * wide, padded by the safe areas. A swipe toward its edge closes either; nothing opens the
   * left one from the screen's edge, which belongs to the system's Back gesture (iOS, Android).
   */
  edge?: 'bottom' | 'left'
  /**
   * The left drawer as glass across the whole screen: what it covers shows through, blurred and
   * darkened (`phone.css`, `.phone-glass`), and nothing beside it dims.
   */
  glass?: boolean
  /**
   * The heights a sheet from the bottom stops at, as shares of the screen (`[0.55, 1]`): it opens
   * at the first, a swipe up takes it to the next, a swipe down back or shut.
   */
  snapPoints?: readonly number[]
  /** Opened by a finger's drag that was already felt (the drawer pulled out): no touch on opening. */
  quietOpen?: boolean
}

/**
 * Vaul 1.1 does not forward modal=false to its Radix root. For a retained surface an explicit
 * non-modal scope stops a closed drawer from hiding the rest of the application.
 */
function PersistentDrawerScope({
  enabled,
  open,
  onOpenChange,
  children,
}: {
  enabled: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  if (!enabled) return children
  return (
    <DialogPrimitive.Root modal={false} open={open} onOpenChange={onOpenChange}>
      {children}
    </DialogPrimitive.Root>
  )
}

/** Makes everything outside the drawer around `body` inert; the elements it changed, to restore. */
function makeOutsideInert(body: HTMLElement): { element: HTMLElement; inert: boolean }[] {
  const restored: { element: HTMLElement; inert: boolean }[] = []
  let branch: HTMLElement | null = body.closest('[data-slot="drawer-content"]')
  while (branch?.parentElement) {
    for (const sibling of branch.parentElement.children) {
      if (!isOutsider(sibling, branch)) continue
      restored.push({ element: sibling, inert: sibling.inert })
      sibling.inert = true
    }
    branch = branch.parentElement
    if (branch === document.body) break
  }
  return restored
}

/** An element beside the drawer's branch that the drawer makes inert (its backdrop stays live). */
function isOutsider(sibling: Element, branch: HTMLElement): sibling is HTMLElement {
  return (
    sibling !== branch &&
    sibling instanceof HTMLElement &&
    !sibling.hasAttribute('data-preview-backdrop')
  )
}

/**
 * While a retained drawer is open, everything outside it is made inert (it is not modal, so Radix
 * does not do it); focus moves into the drawer and returns to the opener on close.
 */
function useRetainedFocus(active: boolean, returnFocus?: () => void) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const body = bodyRef.current
    if (!active || !body) return undefined
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const restored = makeOutsideInert(body)
    ;(closeRef.current ?? body).focus({ preventScroll: true })
    return () => {
      for (const { element, inert } of restored) element.inert = inert
      if (returnFocus) returnFocus()
      else restoreOpenerFocus(openerRef.current)
    }
  }, [active, returnFocus])
  return { closeRef, bodyRef, openerRef }
}

/** Attributes of a retained drawer's content: always mounted, inert and hidden while closed. */
function retainedContentProps(keepMounted: boolean, open: boolean) {
  if (!keepMounted) return {}
  return {
    forceMount: true as const,
    inert: !open,
    'aria-hidden': open ? undefined : true,
    'aria-modal': open ? true : undefined,
  }
}

/** Gives focus back to the opener unless another drawer is still open. */
/**
 * A text field the drawer was opened from is not focused again on a touch screen: focusing it
 * would raise the on-screen keyboard, which the person did not ask for, and pan the page under it.
 */
function typesText(element: HTMLElement): boolean {
  return (
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLInputElement ||
    element.isContentEditable
  )
}

function restoreOpenerFocus(opener: HTMLElement | null): void {
  const stillOpen = document.querySelector('[data-slot="drawer-content"][data-state="open"]')
  if (stillOpen || !opener?.isConnected) return
  if (typesText(opener) && matchMedia('(pointer: coarse)').matches) return
  opener.focus({ preventScroll: true })
}

/**
 * A sheet or drawer that opens is a choice the hand feels; one open as the page starts (a server
 * being set up) is no touch of the person's, and one a drag pulled out was felt by that drag.
 */
function useFeelOpening(open: boolean, quiet: boolean): void {
  const before = useRef(open)
  useEffect(() => {
    if (open && !before.current && !quiet) feelKit('choice')
    before.current = open
  }, [open, quiet])
}

/**
 * How far a sheet is dragged toward its edge, as a share of what shows of it, before letting go
 * shuts it: a fifth, as a phone's own sheets do, slow or quick (a quick flick shuts it sooner).
 */
const CLOSE_SHARE = 0.2

/** The sheet's or the drawer's own look: its ground, its width, its clearance of the system's bars. */
function contentClass(left: boolean, glass: boolean): string {
  return cn(
    glass ? 'phone-glass' : 'bg-background',
    'pb-[env(safe-area-inset-bottom,0px)]',
    left && glass
      ? 'pt-[env(safe-area-inset-top,0px)] pr-[env(safe-area-inset-right,0px)] pl-[env(safe-area-inset-left,0px)] data-[vaul-drawer-direction=left]:w-full data-[vaul-drawer-direction=left]:sm:max-w-none'
      : null,
    left && !glass
      ? 'pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] data-[vaul-drawer-direction=left]:w-[min(85vw,360px)] data-[vaul-drawer-direction=left]:sm:max-w-none'
      : null,
    left
      ? null
      : 'max-h-[calc(100dvh-env(safe-area-inset-top,0px)-8px)] pr-[env(safe-area-inset-right,0px)] pl-[env(safe-area-inset-left,0px)]',
    'data-[vaul-drawer-direction=bottom]:md:left-0 data-[vaul-drawer-direction=bottom]:md:w-full data-[vaul-drawer-direction=bottom]:md:translate-x-0',
  )
}

/**
 * The mobile surface for panels, viewers and navigation menus (below 1024px). Drawers restore
 * focus; close by a swipe that starts anywhere on them, the scrim, Escape, Back (the layer stack,
 * `useLayer`) or their 44px close button; and honor the safe areas.
 */
function MobileDrawer({
  open,
  onOpenChange,
  title,
  children,
  trigger,
  height = '88dvh',
  returnFocus,
  headerContent,
  showHeader = true,
  keepMounted = false,
  edge = 'bottom',
  glass = false,
  snapPoints,
  quietOpen = false,
}: MobileDrawerProps) {
  const { closeRef, bodyRef, openerRef } = useRetainedFocus(keepMounted && open, returnFocus)
  const snaps = useSnaps(snapPoints, open)
  useFeelOpening(open, quietOpen)
  const release = useSheetRelease(edge, CLOSE_SHARE, () => onOpenChange(false))
  const left = edge === 'left'
  const depth = useLayer({ open, close: () => onOpenChange(false) })

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      direction={edge}
      fixed
      autoFocus
      modal={!keepMounted}
      closeThreshold={CLOSE_SHARE}
      // The page follows the keyboard itself (the window resizes over it); vaul's own pass would
      // set a sheet's height for the keyboard and keep it after the keyboard went.
      repositionInputs={false}
      {...release}
      {...snaps.root}
    >
      <PersistentDrawerScope enabled={keepMounted} open={open} onOpenChange={onOpenChange}>
        <RetainedBackdrop
          show={keepMounted && open}
          depth={depth}
          onClose={() => onOpenChange(false)}
        />
        {trigger && <DrawerTrigger asChild>{trigger}</DrawerTrigger>}
        <DrawerContent
          {...retainedContentProps(keepMounted, open)}
          {...snaps.content}
          height={left ? '100dvh' : (snaps.height ?? height)}
          edge={edge}
          depth={depth}
          aria-describedby={undefined}
          // A sheet shuts by a gesture, a tap above it or Back, never because focus went
          // elsewhere: coming back from the browser (a sign-in) moves focus to the page's body,
          // which would otherwise shut the sheet that waits for the sign-in's end.
          onFocusOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (keepMounted) return
            openerRef.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null
            ;(closeRef.current ?? bodyRef.current)?.focus({ preventScroll: true })
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (returnFocus) returnFocus()
            else restoreOpenerFocus(openerRef.current)
          }}
          className={contentClass(left, glass)}
        >
          <DrawerFocusScope open={open} keepMounted={keepMounted}>
            <DrawerLayout
              title={title}
              headerContent={headerContent}
              showHeader={showHeader}
              closeRef={closeRef}
              bodyRef={bodyRef}
            >
              {height === 'auto' ? <SettlingHeight>{children}</SettlingHeight> : children}
            </DrawerLayout>
          </DrawerFocusScope>
        </DrawerContent>
      </PersistentDrawerScope>
    </Drawer>
  )
}

export { MobileDrawer }
