/**
 * The element portaled overlays must mount into: the fullscreen element while one is active (a
 * portal into <body> is invisible behind a fullscreen element), otherwise Radix's default.
 */
export function getActivePortalContainer(): HTMLElement | undefined {
  if (typeof document === 'undefined') return undefined
  return document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : undefined
}
