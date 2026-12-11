/**
 * A phone drawer's parts: its layout, its focus and its backdrop.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/mobile-drawer-parts.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { cn } from '@localix-code/ui'
import { FocusScope } from '@radix-ui/react-focus-scope'
import { X } from 'lucide-react'
import type { ReactNode, RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './button.tsx'
import { DrawerClose, DrawerHeader, DrawerPortal, DrawerTitle } from './drawer.tsx'
import { layerZ } from './layer-store.ts'

/*
 * The header is the sheet's title, centred under its grab mark, as a phone's own sheets have it.
 * A sheet closes by its gestures (a swipe down, a tap above it, the system's Back), so its close
 * button is there for assistive tech alone, and as the place the focus lands on opening.
 */
function MobileDrawerHeader({
  title,
  headerContent,
  closeRef,
}: {
  title: string
  headerContent?: ReactNode
  closeRef: RefObject<HTMLButtonElement | null>
}) {
  const { t } = useTranslation()
  return (
    <DrawerHeader className="flex-row items-center justify-center gap-2 px-4 pt-2 pb-3">
      <DrawerTitle
        className={cn(headerContent ? 'sr-only' : 'min-w-0 truncate text-[17px] font-semibold')}
      >
        {title}
      </DrawerTitle>
      {headerContent}
      <DrawerClose asChild>
        <Button
          ref={closeRef}
          variant="ghost"
          size="icon"
          className="sr-only"
          aria-label={t('common.close')}
        >
          <X className="size-4" />
        </Button>
      </DrawerClose>
    </DrawerHeader>
  )
}

/** The dimmed backdrop of a retained drawer; it is not modal, so it closes the drawer itself. */
export function RetainedBackdrop({
  show,
  depth,
  onClose,
}: {
  show: boolean
  depth: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  if (!show) return null
  return (
    <DrawerPortal>
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('common.close')}
        data-preview-backdrop
        style={{ zIndex: layerZ(depth, 'scrim') }}
        className="scrim fixed inset-0 touch-none"
        onClick={onClose}
      />
    </DrawerPortal>
  )
}

/** Traps focus while open; a retained drawer leaves focus alone on mount and unmount. */
export function DrawerFocusScope({
  open,
  keepMounted,
  children,
}: {
  open: boolean
  keepMounted: boolean
  children: ReactNode
}) {
  const keepFocus = (event: Event): void => {
    if (keepMounted) event.preventDefault()
  }
  return (
    <FocusScope
      asChild
      trapped={open}
      loop={open}
      onMountAutoFocus={keepFocus}
      onUnmountAutoFocus={keepFocus}
    >
      {children}
    </FocusScope>
  )
}

/**
 * The header (or only its accessible title), pinned, above the body: the drawer's one scroller,
 * so a tall drawer on a short phone or over the keyboard reaches every control with a finger,
 * and a scroll inside it never moves the page behind. A drag anywhere moves the sheet when the
 * list under the finger is at its start and the drag goes the closing way; otherwise the list
 * scrolls (drawer-gesture.ts). Only fields carry `NO_SHEET_DRAG`.
 */
export function DrawerLayout({
  title,
  headerContent,
  showHeader,
  closeRef,
  bodyRef,
  children,
}: {
  title: string
  headerContent: ReactNode
  showHeader: boolean
  closeRef: RefObject<HTMLButtonElement | null>
  bodyRef: RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showHeader ? (
        <MobileDrawerHeader title={title} headerContent={headerContent} closeRef={closeRef} />
      ) : (
        <DrawerTitle className="sr-only">{title}</DrawerTitle>
      )}
      <div
        ref={bodyRef}
        tabIndex={-1}
        className={cn(
          'scroll-edge-fade flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain outline-none',
          !showHeader && 'pt-2',
        )}
      >
        {children}
      </div>
    </div>
  )
}
