/**
 * Joining class names, later utilities overriding earlier ones.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/lib/utils.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Joins class names and lets later Tailwind utilities override earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
