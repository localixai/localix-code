/**
 * The first steps gone through once more, at the person's word in Settings: each is shown whatever was answered before, one after
 * another, as it is in this window (`workspace/window-asks.tsx`), or the welcome where the product has one (`welcome/`).
 */
import { useSyncExternalStore } from 'react'

let isOn = false
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}

export function goThroughAgain(on = true): void {
  isOn = on
  for (const place of places) place()
}

export const useAgain = (): boolean => useSyncExternalStore(follow, () => isOn)
