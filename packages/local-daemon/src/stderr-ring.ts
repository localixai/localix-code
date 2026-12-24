/**
 * The daemon's stderr, kept as its last lines in a bounded ring: each complete line is handed
 * back to be streamed to the log, and the tail is what `exited` carries for the problem shown.
 * Bounded in lines and in each line's length, so a chatty or broken daemon cannot grow memory.
 */
export interface RingLimits {
  readonly lines: number
  /** A longer line is cut to this many characters. */
  readonly width: number
}

const DEFAULT_LIMITS: RingLimits = { lines: 200, width: 2000 }

export class StderrRing {
  private readonly kept: string[] = []
  private partial = ''

  constructor(private readonly limits: RingLimits = DEFAULT_LIMITS) {}

  /** Takes a chunk cut anywhere; returns the lines it completed. */
  push(chunk: string): readonly string[] {
    const parts = (this.partial + chunk).split('\n')
    this.partial = this.cut(parts.pop() ?? '')
    const lines = parts.map((line) => this.cut(line.replace(/\r$/, '')))
    for (const line of lines) this.keep(line)
    return lines
  }

  /** The kept lines and any unfinished one, joined. */
  text(): string {
    const all = this.partial.length > 0 ? [...this.kept, this.partial] : this.kept
    return all.join('\n')
  }

  clear(): void {
    this.kept.length = 0
    this.partial = ''
  }

  private keep(line: string): void {
    this.kept.push(line)
    if (this.kept.length > this.limits.lines)
      this.kept.splice(0, this.kept.length - this.limits.lines)
  }

  private cut(line: string): string {
    return line.length > this.limits.width ? `${line.slice(0, this.limits.width)}…` : line
  }
}
