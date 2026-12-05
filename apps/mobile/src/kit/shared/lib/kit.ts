/**
 * The kit's recipes: the one place a surface, a row, a press or an entrance gets its values.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/lib/kit.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */

/*
 * The kit's recipes (docs/UI_PRIMITIVES.md, "The kit"): the one place a surface, a row, a press,
 * an entrance or a swap gets its values. Components compose these instead of writing their own
 * radii, tints, durations or springs, so every screen reads as one product. A recipe that a
 * component needs and that is not here is added here, once, for everyone.
 */

/** Surfaces, three levels: the page, a panel or section card, a well inside a card. */
export const SURFACE = {
  /** A section or panel card: hairline, no shadow in dark, the faintest one in light. */
  card: 'rounded-2xl border border-border/60 bg-card text-card-foreground shadow-xs dark:shadow-none',
  /** A tinted well inside a card (never a second border). */
  well: 'rounded-xl bg-foreground/[0.03]',
  /**
   * A floating surface: menus, popovers, hover cards, tooltips, the palette, a toast. The frosted
   * glass of the `--glass-*` tokens (`.glass-surface`: fill, hairline, shadow; solid where blur is
   * unsupported or less transparency is asked for), so all of them are one material.
   */
  overlay: 'glass-surface rounded-xl text-popover-foreground',
  /** The hairline between parts of a card. */
  hairline: 'h-px shrink-0 bg-border',
  /**
   * A small inset square that holds a mark (a step's badge on a timeline): opaque, so a rail
   * drawn behind it stops at its edge.
   */
  inset: 'rounded-md border border-border/60 bg-surface-raised',
} as const

/** A row in a list or menu: the tint when pointed at, and when it is the chosen one. */
export const ROW = {
  base: 'rounded-lg transition-colors duration-(--duration-fast) ease-(--ease-soft) motion-reduce:transition-none',
  hover: 'hover:bg-foreground/[0.045]',
  /** A row holding the keyboard focus (or one of its controls) lights as a pointed one does. */
  within: 'focus-within:bg-foreground/[0.045]',
  /** Put on the chosen row (with `data-chosen`, `aria-current` or `aria-selected` as fits). */
  chosen: 'bg-foreground/[0.06] text-foreground',
  muted: 'text-muted-foreground',
  /** A menu row the keyboard or a list's own highlight is on (Radix `data-highlighted` rows use `focus:`). */
  focus: 'focus:bg-foreground/[0.06] focus:text-foreground',
} as const

/** What a press does to a control: it shrinks, `transform` only, never under reduced motion. */
export const PRESS = {
  button:
    'transition-[transform,background-color,color,border-color,box-shadow] active:scale-[0.98] motion-reduce:transform-none',
  icon: 'transition-[transform,background-color,color] active:scale-[0.92] motion-reduce:transform-none',
  row: 'transition-[transform,background-color,color] active:scale-[0.98] motion-reduce:transform-none',
} as const

/**
 * The icon-only button (a row's action, a panel header's, a toolbar's): quiet ink, the row tint
 * on hover, the chosen tint while pressed in or expanded, the press shrink, a focus ring. `look`
 * is everything but the size; `size` is the default one (44px for a finger, 24px for a fine
 * pointer, a 14px icon); a toolbar with another fine size overrides it with its own classes.
 */
export const ICON_BUTTON = {
  look: [
    'flex shrink-0 items-center justify-center rounded-md text-text-faint outline-none',
    'duration-(--duration-fast) ease-(--ease-soft) hover:text-foreground',
    'focus-visible:ring-2 focus-visible:ring-ring/80 active:bg-surface-active',
    'aria-expanded:bg-foreground/[0.06] aria-expanded:text-foreground',
    'aria-pressed:bg-foreground/[0.06] aria-pressed:text-foreground',
    'disabled:pointer-events-none disabled:opacity-50',
    ROW.hover,
    PRESS.icon,
  ].join(' '),
  size: 'size-11 pointer-fine:size-6 [&_svg]:size-3.5',
} as const

/** Type the kit uses for titles, lines under them and numbers. */
export const TYPE = {
  title: 'font-semibold tracking-tight text-balance',
  line: 'text-muted-foreground text-pretty',
  number: 'tabular-nums',
} as const
