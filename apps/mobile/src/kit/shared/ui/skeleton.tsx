/**
 * The shape of what is loading.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/skeleton.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { cn } from '../lib/utils.ts'

interface SkeletonProps {
  className?: string
}

/** A loading placeholder with a CSS shimmer sweep (keyframes in app/styles/motion.css). */
function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'relative overflow-hidden rounded-md bg-muted/40',
        'before:absolute before:inset-0 before:-translate-x-full before:animate-[shimmer_2s_infinite] motion-reduce:before:animate-none',
        'before:bg-linear-to-r before:from-transparent before:via-muted-foreground/5 before:to-transparent',
        className,
      )}
    />
  )
}

export { Skeleton }
