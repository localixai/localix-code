/** Whether first steps stand in this window: until they are gone nothing else speaks up beside them. */
import { useSyncExternalStore } from 'react'

let open = 0
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}
function put(by: 1 | -1): void {
  open += by
  for (const place of places) place()
}

/** They stand until the returned call. */
export function stepsStand(): () => void {
  put(1)
  return () => put(-1)
}

export const useStepsOpen = (): boolean => useSyncExternalStore(follow, () => open > 0)
