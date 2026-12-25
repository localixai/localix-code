/**
 * How the way to a device's screen ended, and the words of another program put as the window's own.
 */

/** How a screen's way ended: gone on the way, to be made again; or over, with why where there is
 *  one to say. */
export type WayEnd = { readonly lost: true } | { readonly over: string | null }

/** Words of a program as a sentence of the window. */
export const sentence = (words: string): string => {
  const said = words.trim()
  const whole = said.charAt(0).toUpperCase() + said.slice(1)
  return /[.!?…]$/.test(whole) ? whole : `${whole}.`
}
