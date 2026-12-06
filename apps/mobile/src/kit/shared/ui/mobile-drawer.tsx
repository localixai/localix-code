/**
 * The phone's drawer: a sheet from the bottom, or the navigation drawer from the left.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/mobile-drawer.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { feelChoice } from '../lib/feel.ts'
import { cn } from '../lib/utils.ts'
import { Drawer, DrawerContent, DrawerTrigger } from './drawer.tsx'
import { useLayer } from './layer-store.ts'
import { DrawerFocusScope, DrawerLayout, RetainedBackdrop } from './mobile-drawer-parts.tsx'
import { SettlingHeight } from './settling-height.tsx'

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

/** A sheet or drawer that opens is a choice the hand feels. */
function useFeelOpening(open: boolean): void {
  useEffect(() => {
    if (open) feelChoice()
  }, [open])
}

/**
 * How far a sheet is dragged toward its edge, as a share of what shows of it, before letting go
 * shuts it: a fifth, as a phone's own sheets do, slow or quick (a quick flick shuts it sooner).
 */
const CLOSE_SHARE = 0.2

/**
 * A sheet's stops, as a phone's own half sheets have them: it opens at the lowest height (a share
 * of the screen), a swipe up lets it rise to the whole screen, a swipe down from there brings it
 * back to the lowest, and a longer one, or one from the lowest, shuts it. The height is the
 * sheet's own (`data-stops` eases it, `phone.css`); vaul's snap points are not used, since vaul,
 * let go below its lowest point, springs back up to it before the sheet can shut, and moves the
 * sheet to its point whenever the list of points changes. While a higher stop is left the sheet
 * carries `data-can-rise`, so a swipe up on its list raises it before the list scrolls
 * (`drawer-gesture.ts`).
 */
function useSnaps(points: readonly number[] | undefined, open: boolean) {
  const [full, setFull] = useState(false)
  const start = useRef<number | null>(null)
  useEffect(() => {
    if (open) setFull(false)
  }, [open])
  if (!points || points.length === 0) return { root: {}, content: {}, height: undefined }
  const lowest = points[0] ?? 1
  const height = full ? '100dvh' : `${lowest * 100}dvh`
  // The height React gave the sheet, put back once a finger's rise lets go of it.
  const settle = (sheet: HTMLElement): void => {
    sheet.style.height = height
  }
  return {
    root: {},
    // The finger's way is read on the sheet itself: vaul, let go after a drag up, tells nothing.
    // A drag down far enough shuts the sheet in vaul whatever height it has.
    content: {
      'data-stops': '',
      ...(full ? {} : { 'data-can-rise': '' }),
      onPointerDown: (event: { readonly clientY: number }) => {
        start.current = event.clientY
      },
      // A half sheet follows the finger up as it rises, to the screen's top at most, so it is
      // the sheet that moves under the finger and not its list or the page behind.
      onPointerMove: (event: { readonly clientY: number; readonly currentTarget: HTMLElement }) => {
        const from = start.current
        if (from === null || full) return
        const up = Math.max(0, from - event.clientY)
        event.currentTarget.style.height = `min(100dvh, calc(${lowest * 100}dvh + ${up}px))`
      },
      onPointerCancel: (event: { readonly currentTarget: HTMLElement }) => {
        start.current = null
        settle(event.currentTarget)
      },
      onPointerUp: (event: { readonly clientY: number; readonly currentTarget: HTMLElement }) => {
        const from = start.current
        start.current = null
        settle(event.currentTarget)
        if (from === null) return
        const moved = event.clientY - from
        if (!full && moved < -RISE_PX) {
          setFull(true)
          feelChoice()
        } else if (full && moved > RISE_PX) {
          setFull(false)
          feelChoice()
        }
      },
    },
    height,
  }
}

/** How far a finger moves a half sheet up, or a whole one down, to go to the other stop. */
const RISE_PX = 48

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
}: MobileDrawerProps) {
  const { closeRef, bodyRef, openerRef } = useRetainedFocus(keepMounted && open, returnFocus)
  const snaps = useSnaps(snapPoints, open)
  useFeelOpening(open)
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
            if (returnFocus) {
              returnFocus()
              return
            }
            restoreOpenerFocus(openerRef.current)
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
