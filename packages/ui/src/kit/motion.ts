/**
 * Transitions and the overlay state classes the shared primitives move with.
 *
 * The pages' shared kit (the phone's, the web's), first made for Localix Remote's web client.
 */

/*
 * Radix state classes for the shared overlay primitives. Each honors reduced motion. They rely on
 * tw-animate-css (animate-in / fade-in-0 / zoom-in-95 / slide-in-from-*).
 */
/**
 * A layer's scrim (a dialog's, a drawer's): it fades in and out, under reduced motion too (a fade
 * is not a movement; utilities.css keeps 150ms there). While a finger drags a sheet, vaul sets its
 * opacity inline, so it lightens as the sheet goes.
 */
export const RADIX_OVERLAY_TRANSITION_CLASS =
  'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200 data-[state=closed]:duration-150 ease-(--ease-soft) data-[state=closed]:ease-(--ease-exit)'

/*
 * A floating panel (popover, select, tooltip, menu): arrives in 200ms from 6px off its anchor on
 * the soft ease and leaves in 150ms on the exit ease, so it never lingers after it is dismissed.
 * Panels set `origin-(--radix-*-transform-origin)`, so the zoom grows from the trigger's corner.
 */
export const RADIX_FLOATING_TRANSITION_CLASS =
  'motion-reduce:animate-none motion-reduce:transition-none motion-reduce:transform-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-1.5 data-[side=left]:slide-in-from-right-1.5 data-[side=right]:slide-in-from-left-1.5 data-[side=top]:slide-in-from-bottom-1.5 duration-200 data-[state=closed]:duration-150 ease-(--ease-soft) data-[state=closed]:ease-(--ease-exit)'

/*
 * One motion recipe for an inline disclosure: a header, the chevron in it and the grid-rows body
 * it reveals (a strip, a tool row, a reasoning block). The chevron and the body settle together
 * on `--duration-normal`; the header's hover tint is a separate gesture on `--duration-fast`. All
 * three run on the soft ease, written out because the app's default transition ease is another.
 */
export const COLLAPSIBLE_MOTION = {
  /** The header row: its hover and open tint. */
  header:
    'transition-colors duration-(--duration-fast) ease-(--ease-soft) motion-reduce:transition-none',
  /** The disclosure chevron's turn. */
  chevron:
    'transition-transform duration-(--duration-normal) ease-(--ease-soft) motion-reduce:transition-none',
  /** The grid-rows body the chevron points at. */
  body: 'transition-[grid-template-rows,opacity] duration-(--duration-normal) ease-(--ease-soft) motion-reduce:transition-none',
} as const

/**
 * An entrance in CSS (tw-animate-css): a fade and a short rise on the soft ease; none under
 * reduced motion.
 */
export const ENTER =
  'animate-in fill-mode-both fade-in-0 slide-in-from-bottom-2 duration-300 ease-(--ease-soft) motion-reduce:animate-none'
