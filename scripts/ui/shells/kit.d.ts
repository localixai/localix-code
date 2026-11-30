//! The pages' kit (src/page/kit.js) as the shells' scripts see it: globals the build puts after them.

type KitEntry =
  | { label: string; run?: () => unknown; marked?: boolean; off?: boolean; detail?: string; here?: boolean }
  | { line: true }
  | { head: string }
  | null | false | undefined

declare function post(text: string): void
declare function act(action: unknown): void
declare function systemMenu(x: number, y: number, entries: KitEntry[], above?: boolean): void
declare function menuUnder(anchor: Element, entries: KitEntry[]): void
