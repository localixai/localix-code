/**
 * A light touch for a choice made in the kit's own controls (a sheet that opens, a sheet that
 * rises to the whole screen), played by what the app gives (`haptics.ts`); the kit names no
 * device of its own.
 */
let play: () => void = () => undefined

export function feelChoice(): void {
  play()
}

export function setChoiceFeel(next: () => void): void {
  play = next
}
