/**
 * The shared button, which never leaves a focus ring behind a tap.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/button.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { cn } from '@localix-code/ui'
import type { VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps, TouchEvent } from 'react'
import { buttonVariants } from './button-variants.ts'

interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

/**
 * The shared button. It blurs on touch end so a tap never leaves a focus ring (or the mobile
 * keyboard's focus) behind; keyboard focus keeps its ring.
 */
function Button({ className, variant, size, asChild = false, onTouchEnd, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button'
  const handleTouchEnd = (event: TouchEvent<HTMLButtonElement>): void => {
    event.currentTarget.blur()
    onTouchEnd?.(event)
  }
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      onTouchEnd={handleTouchEnd}
      {...props}
    />
  )
}

export { Button }
