/**
 * What the page remembers of the films it plays (TERM-174), so that a jump back into what was just
 * played costs nothing: blocks of 32 KiB (what the players ask by), of every film together at most
 * `MOST` bytes, the longest unused let go first. It is in memory alone, and a film's go with it.
 */
export const BLOCK = 32 * 1024
/** The most held of all films, bytes. */
export const MOST = 64 * 1024 * 1024

export class Shelf {
  /** By film and place, the longest unused first. */
  private readonly blocks = new Map<string, Uint8Array>()
  private films = 0
  private size = 0

  constructor(private readonly most: number = MOST) {}

  /** How many bytes are held. */
  get held(): number {
    return this.size
  }

  /** A place for one film's blocks. */
  film(): FilmShelf {
    this.films += 1
    const film = `${String(this.films)}:`
    const own = new Set<number>()
    const drop = (index: number): void => {
      const key = film + String(index)
      this.size -= this.blocks.get(key)?.length ?? 0
      this.blocks.delete(key)
    }
    return {
      take: (index) => {
        const key = film + String(index)
        const block = this.blocks.get(key)
        if (block === undefined) return null
        this.blocks.delete(key)
        this.blocks.set(key, block)
        return block
      },
      put: (index, block) => {
        drop(index)
        own.add(index)
        this.blocks.set(film + String(index), block)
        this.size += block.length
        this.fit()
      },
      after: (index) => {
        let next: number | null = null
        for (const each of own) {
          if (!this.blocks.has(film + String(each))) own.delete(each)
          else if (each > index && (next === null || each < next)) next = each
        }
        return next
      },
      clear: () => {
        for (const index of own) drop(index)
        own.clear()
      },
    }
  }

  private fit(): void {
    for (const [key, block] of this.blocks) {
      if (this.size <= this.most) return
      this.blocks.delete(key)
      this.size -= block.length
    }
  }
}

export interface FilmShelf {
  /** The block at `index`, used now; null when it is not held. */
  readonly take: (index: number) => Uint8Array | null
  readonly put: (index: number, block: Uint8Array) => void
  /** The first held block past `index`; null for none. */
  readonly after: (index: number) => number | null
  readonly clear: () => void
}
