/**
 * The names of a program and what they hold: each block its own, over those around it. A name said further down the block is
 * known there and holds nothing yet, as the language has it, so that a program that uses it too soon is told so.
 */

interface Cell {
  value: unknown
  /** It is given once (`const`). */
  fixed: boolean
  isReady: boolean
}

export class Scope {
  private readonly cells = new Map<string, Cell>()

  constructor(private readonly around: Scope | null = null) {}

  /** The name is of this block; it holds nothing until it is given. */
  hoist(name: string, fixed: boolean): void {
    this.cells.set(name, { value: undefined, fixed, isReady: false })
  }

  /** Gives a name of this block what it holds, for the first time. */
  give(name: string, value: unknown, fixed = false): void {
    const cell = this.cells.get(name)
    if (cell === undefined) this.cells.set(name, { value, fixed, isReady: true })
    else {
      cell.value = value
      cell.isReady = true
    }
  }

  private cell(name: string): Cell {
    const cell = this.cells.get(name) ?? this.around?.cell(name)
    if (cell === undefined) throw new ReferenceError(`there is no \`${name}\` here`)
    if (!cell.isReady) throw new ReferenceError(`\`${name}\` is used before it is given`)
    return cell
  }

  read(name: string): unknown {
    return this.cell(name).value
  }

  /** Changes what a name holds. */
  write(name: string, value: unknown): void {
    const cell = this.cell(name)
    if (cell.fixed) throw new TypeError(`\`${name}\` is a \`const\`: it is given once`)
    cell.value = value
  }

  /** Whether the name is of this very block. */
  owns(name: string): boolean {
    return this.cells.has(name)
  }

  has(name: string): boolean {
    return this.cells.has(name) || this.around?.has(name) === true
  }

  /** Another block with the same names of its own, each holding what it holds now: a turn of a loop. */
  again(): Scope {
    const next = new Scope(this.around)
    for (const [name, cell] of this.cells) next.cells.set(name, { ...cell })
    return next
  }

  /** What was given here is `to`'s too, over what it had by those names; but for a name that whatever is around it gives, which is what it was again: a program may call something of
   *  its own `click` or `text`, and the next one means what it was told of. It is the same name for both, and not another that holds the same: a function that was
   *  written over it goes on changing it. */
  leave(to: Scope): void {
    for (const [name, cell] of this.cells) {
      if (!cell.isReady || to.around?.has(name) === true) continue
      cell.fixed = false
      to.cells.set(name, cell)
    }
  }

  get names(): readonly string[] {
    return [...this.cells.keys(), ...(this.around?.names ?? [])]
  }
}
