/**
 * Whether the microphone rests for who talks by voice: they have shut it, and it opens by itself no more, in no chat, until
 * they speak by a press or a key again. How they talk stays as it was chosen; another start of the app listens again.
 */
import { useSyncExternalStore } from 'react'

let rests = false
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}

export function putToRest(is: boolean): void {
  if (is === rests) return
  rests = is
  for (const place of places) place()
}

export const useRests = (): boolean => useSyncExternalStore(follow, () => rests)
