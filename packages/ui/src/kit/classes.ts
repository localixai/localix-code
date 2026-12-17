/**
 * The kit's recipes: the one place a surface, a row, a press or an entrance gets its values.
 *
 * The pages' shared kit (the phone's, the web's), first made for Localix Remote's web client.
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
/** The keyboard's ring on a row or a button that draws its own look. */
export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

export const ROW = {
  base: 'rounded-lg transition-colors duration-(--duration-fast) ease-(--ease-soft) motion-reduce:transition-none',
  hover: 'pointer-fine:hover:bg-[var(--lx-veil-2)]',
  /** A row holding the keyboard focus (or one of its controls) lights as a pointed one does. */
  within: 'focus-within:bg-[var(--lx-veil-2)]',
  /** Put on the chosen row (with `data-chosen`, `aria-current` or `aria-selected` as fits). */
  chosen: 'bg-[var(--lx-veil-3)] text-foreground',
  muted: 'text-muted-foreground',
  /** A menu row the keyboard or a list's own highlight is on (Radix `data-highlighted` rows use `focus:`). */
  focus: 'focus:bg-[var(--lx-veil-3)] focus:text-foreground',
} as const

/** What a press does to a control: it shrinks, `transform` only, never under reduced motion. */
export const PRESS = {
  button:
    'transition-[transform,background-color,color,border-color,box-shadow] duration-(--duration-fast) ease-(--ease-soft) active:scale-[0.97] motion-reduce:transform-none',
  icon: 'transition-[transform,background-color,color] duration-(--duration-fast) ease-(--ease-soft) active:scale-[0.92] motion-reduce:transform-none',
  row: 'transition-[transform,background-color,color] duration-(--duration-fast) ease-(--ease-soft) active:scale-[0.98] motion-reduce:transform-none',
} as const

/**
 * The icon-only button (a row's action, a panel header's, a toolbar's): quiet ink, the row tint
 * on hover, the chosen tint while pressed in or expanded, the press shrink, a focus ring. `look`
 * is everything but the size; `size` is the default one (44px for a finger, 24px for a fine
 * pointer, a 14px icon); a toolbar with another fine size overrides it with its own classes.
 */
export const ICON_BUTTON = {
  look: [
    'flex shrink-0 items-center justify-center rounded-md text-text-soft outline-none',
    // A bare <button> keeps the browser's grey face and outset border: the ui loads no preflight.
    'border-0 bg-transparent p-0',
    'duration-(--duration-fast) ease-(--ease-soft) pointer-fine:hover:text-foreground',
    'focus-visible:ring-2 focus-visible:ring-ring active:bg-[var(--lx-veil-3)]',
    'aria-expanded:bg-[var(--lx-veil-2)] aria-expanded:text-foreground',
    'aria-pressed:bg-[var(--lx-veil-2)] aria-pressed:text-foreground',
    'disabled:pointer-events-none disabled:opacity-[var(--lx-disabled-opacity)]',
    ROW.hover,
    PRESS.icon,
  ].join(' '),
  size: 'size-11 pointer-fine:size-6 [&_svg]:size-3.5',
} as const

/**
 * A find row's parts, the editor's and a terminal's alike: its buttons (a finger's 44px, a fine
 * pointer's 28px), the toggles inside the field, the field itself and its input.
 */
export const FIND_ROW = {
  button: `${ICON_BUTTON.look} size-11 pointer-fine:size-7`,
  toggle: `${ICON_BUTTON.look} size-9 pointer-fine:size-6`,
  field: 'lx-input flex min-w-0 items-center gap-0.5 pr-1 pointer-fine:h-7',
  // A bare <input> keeps the browser's border and padding: the ui loads no preflight.
  input: [
    'h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-foreground outline-none',
    'placeholder:text-text-faint',
  ].join(' '),
} as const

/** Type the kit uses for titles, lines under them and numbers. */
export const TYPE = {
  title: 'font-semibold tracking-tight text-balance',
  line: 'text-muted-foreground text-pretty',
  number: 'tabular-nums',
} as const
