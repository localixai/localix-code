/** What is looked up by a word: nothing stands in it but what was put there, and nothing is put there after. */
export function table<T extends object>(entries: T): Readonly<T> {
  const made = Object.create(null) as T
  return Object.freeze(Object.assign(made, entries))
}
