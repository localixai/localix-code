/**
 * What the kit's own controls give the hand, played by what the app gives (`haptics.ts`); the kit
 * names no device of its own. A `choice`: a sheet that opens at a tap, a sheet that rises to the
 * whole screen. A `threshold`: a drag that passes the point where letting go would shut a sheet
 * or move it to its other height, once each time it passes. A `warning`: a dialog that asks
 * before something is lost.
 */
export type KitTouch = 'choice' | 'threshold' | 'warning'

let play: (touch: KitTouch) => void = () => undefined

export function feelKit(touch: KitTouch): void {
  play(touch)
}

export function setKitFeel(next: (touch: KitTouch) => void): void {
  play = next
}
