/**
 * The button's variants and sizes.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/button-variants.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { PRESS } from '@localix-code/ui'
import { cva } from 'class-variance-authority'

/**
 * Button variants: 8px radius, hairline control borders, the kit's press (`PRESS.button`: 0.98,
 * off under reduced motion) and a 150ms transition. Sizes sit on the 4px rhythm and match the
 * fields (`FIELD.height`): default 36px, sm 32px, lg 40px, xs 24px; icon sizes are square. For a
 * finger (rule C3, keyed to the pointer, never the width: docs/LAYOUT.md, "Input capability") the
 * ones that sit beside fields (default, lg, icon, icon-lg) are 44px like `FIELD.height`; the compact
 * ones (xs, sm, icon-xs, icon-sm) keep their size, so a row of them stays a row, and take a 44px
 * target from `touch-hit`. Each variant has a hover and a press step; the busy look is `ActionButton`'s.
 */
export const buttonVariants = cva(
  [
    'group/button inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap',
    'rounded-md border border-transparent bg-clip-padding text-sm font-medium',
    PRESS.button,
    'duration-150 ease-(--ease-soft) select-none motion-reduce:transition-none',
    'disabled:pointer-events-none disabled:opacity-50',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    'outline-none focus-visible:border-control-border-focus focus-visible:ring-2 focus-visible:ring-ring/80',
    'aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/35',
  ],
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80',
        destructive: [
          'bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80',
          'focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/35',
        ].join(' '),
        outline: [
          'border-control-border bg-transparent text-foreground shadow-xs',
          'hover:border-control-border-hover hover:bg-surface-hover active:bg-surface-active',
          'aria-expanded:border-control-border-hover aria-expanded:bg-surface-hover',
        ].join(' '),
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] active:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_9%)]',
        ghost:
          'text-text-soft hover:bg-surface-hover hover:text-foreground active:bg-surface-active aria-expanded:bg-surface-hover aria-expanded:text-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3 pointer-coarse:h-11',
        xs: "touch-hit relative h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: 'touch-hit relative h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4 pointer-coarse:h-11',
        icon: 'size-9 pointer-coarse:size-11',
        'icon-xs': "touch-hit relative size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'touch-hit relative size-8',
        'icon-lg': 'size-10 pointer-coarse:size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)
