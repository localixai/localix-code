/**
 * An element a list is known to hold: its place is checked by the code that reads it (a loop
 * bound, a length just tested), and one missing is that code's mistake, said at once rather
 * than read on as `undefined`.
 */

/** `list[at]`, which the caller knows is there. */
export function nth<T>(list: ArrayLike<T>, at: number): T {
  const found = list[at]
  if (found === undefined) throw new RangeError(`no element at ${at} of ${list.length}`)
  return found
}
