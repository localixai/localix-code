/**
 * What a cache of the page keeps a project's file or folder under. A path names a file inside one
 * project only: another project has a README.md too, and another computer the same folder, so a
 * cache that outlives a project keys each thing by the port that reaches the project (its files,
 * its folder's reader) and the name in it. One number per port, for the page's life.
 */
let made = 0
const numbers = new WeakMap<object, number>()

/** The key of `name` in the project `port` reaches: no other project's thing has it. */
export function keyIn(port: object, name: string): string {
  let known = numbers.get(port)
  if (known === undefined) {
    made += 1
    known = made
    numbers.set(port, known)
  }
  return `${known}\u0000${name}`
}
