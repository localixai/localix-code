/**
 * What a program's output leaves on a terminal, as text. A program draws: it colours, goes back
 * to the start of a line to write over it, moves up to draw several lines again. Read as a plain
 * stream that is every state of a progress bar one after another; here it is what the person sees
 * in the end. Rows are as long as they are written, with no width to wrap at, and the oldest are
 * let go to stay within the bytes.
 */

/** A place on the screen, counted from the first row there ever was. */
export interface Mark {
  readonly row: number
  readonly column: number
}

const MOST_BYTES = 64 * 1024

/** An escape whose end has not come after this much is no escape. */
const MOST_HELD = 4096

/** The mark zsh draws where an output ends, in reverse, then blanks to the end of the row and
 *  back: it tells the person that the output had no line break at its end. */
const END_MARK =
  // oxlint-disable-next-line no-control-regex -- terminal escape sequences are control characters
  /\u001B\[1m\u001B\[7m[%#]\u001B\[27m\u001B\[1m\u001B\[0m *\r \r/g

/** A title or a link, a string for the terminal, a control with its numbers and its letter, a
 *  character set, a short escape; a move within the row or to the next; text. */
const TOKEN =
  // oxlint-disable-next-line no-control-regex -- terminal escape sequences are control characters
  /\u001B(?:\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[PX^_][^\u001B]*\u001B\\|\[([0-?]*)[ -/]*([@-~])|[ -/]+[0-~]|([0-OQ-WYZ\\`-~]))|([\r\n\b])|([^\u001B\r\n\b]+)/g

/** The start of an escape at the end of a chunk. */
const UNFINISHED =
  // oxlint-disable-next-line no-control-regex -- terminal escape sequences are control characters
  /\u001B(?:[\]PX^_][^\u0007\u001B]*\u001B?|\[[0-?]*[ -/]*|[ -/]*)$/

/** Marks with no look of their own: a bell and the like. */
// oxlint-disable-next-line no-control-regex -- terminal escape sequences are control characters
const SILENT = /[\u0000-\u0007\u000B-\u001A\u007F]/g

export class TerminalScreen {
  private rows: string[] = ['']
  private row = 0
  private column = 0
  /** How many rows were let go from the top. */
  private gone = 0
  private held = ''

  constructor(private readonly mostBytes: number = MOST_BYTES) {}

  /** How much text it holds. */
  get size(): number {
    return this.rows.reduce((sum, row) => sum + row.length + 1, -1)
  }

  write(chunk: string): void {
    const whole = (this.held + chunk).replaceAll(END_MARK, '')
    const cut = UNFINISHED.exec(whole)
    this.held = cut !== null && cut[0].length <= MOST_HELD ? cut[0] : ''
    for (const [, numbers, control, short, move, text] of whole
      .slice(0, cut?.index ?? whole.length)
      .matchAll(TOKEN)) {
      if (text !== undefined) this.put(text.replaceAll(SILENT, ''))
      else if (move !== undefined) this.moves[move]?.()
      else if (control !== undefined) this.controls[control]?.(numberOf(numbers), numbers ?? '')
      else if (short === 'c') this.clear()
    }
    this.fit(this.mostBytes)
  }

  /** Where the next text goes. */
  mark(): Mark {
    return { row: this.gone + this.row, column: this.column }
  }

  /** What is on the screen, from `since` on; all of it when that has been let go or cleared. */
  text(since?: Mark): string {
    const first = since === undefined ? -1 : since.row - this.gone
    const row = this.rows[first]
    if (since === undefined || row === undefined) return this.rows.join('\n')
    return [row.slice(since.column), ...this.rows.slice(first + 1)].join('\n')
  }

  /** Lets go of the oldest until it holds `most` at most: whole rows, then the last one's start. */
  fit(most: number): void {
    let over = this.size - most
    if (over <= 0) return
    let rows = 0
    while (over > 0 && rows < this.rows.length - 1) {
      over -= (this.rows[rows]?.length ?? 0) + 1
      rows += 1
    }
    this.rows.splice(0, rows)
    this.gone += rows
    this.row = Math.max(0, this.row - rows)
    if (over > 0) {
      this.rows = this.rows.map((row) => row.slice(over))
      this.column = Math.max(0, this.column - over)
    }
  }

  private readonly moves: Readonly<Record<string, () => void>> = {
    '\r': () => {
      this.column = 0
    },
    '\n': () => {
      this.row += 1
      this.column = 0
      if (this.row === this.rows.length) this.rows.push('')
    },
    '\b': () => this.along(-1),
  }

  /** What a control does, by its letter, with its number (1 when it gave none). */
  private readonly controls: Readonly<Record<string, (count: number, numbers: string) => void>> = {
    A: (count) => this.down(-count),
    B: (count) => this.down(count),
    C: (count) => this.along(count),
    D: (count) => this.along(-count),
    E: (count) => {
      this.down(count)
      this.column = 0
    },
    F: (count) => {
      this.down(-count)
      this.column = 0
    },
    G: (count) => {
      this.column = count - 1
    },
    J: (_, numbers) => {
      if (numbers === '2' || numbers === '3') this.clear()
      else if (numbers === '' || numbers === '0') {
        this.rows.splice(this.row + 1)
        this.erase('0')
      }
    },
    K: (_, numbers) => this.erase(numbers),
  }

  private get line(): string {
    return this.rows[this.row] ?? ''
  }

  private put(text: string): void {
    const line = this.line.padEnd(this.column)
    const after = this.column + text.length
    this.rows[this.row] = line.slice(0, this.column) + text + line.slice(after)
    this.column = after
  }

  private down(count: number): void {
    this.row = Math.min(this.rows.length - 1, Math.max(0, this.row + count))
  }

  private along(count: number): void {
    this.column = Math.max(0, this.column + count)
  }

  /** Erases of the row: `0` from here on, `1` up to here, `2` all of it. */
  private erase(what: string): void {
    const { line, column } = this
    if (what === '2') this.rows[this.row] = ''
    else if (what === '1') this.rows[this.row] = ' '.repeat(column) + line.slice(column)
    else this.rows[this.row] = line.slice(0, column)
  }

  /** Starts again: every row is let go. */
  private clear(): void {
    this.gone += this.rows.length
    this.rows = ['']
    this.row = 0
    this.column = 0
  }
}

/** The first of a control's numbers, 1 when it has none. */
const numberOf = (numbers: string | undefined): number =>
  Math.max(1, Number.parseInt(numbers ?? '', 10) || 1)
