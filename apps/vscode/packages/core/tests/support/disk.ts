/**
 * Scripted files for the core's reads and writes: every `read` the core asked for is answered
 * from the texts (null for a file that is not there), and every `write` is applied only while
 * the file still reads what the core expected, as the host's edit does.
 */
import type { Effect } from '../../src/api.ts'
import type { Driver } from './driver.ts'

export class Disk {
  private readonly answered = new Set<number>()
  private readonly files: Record<string, string | null>

  constructor(
    private readonly driver: Driver,
    files: Readonly<Record<string, string | null>>,
  ) {
    this.files = { ...files }
  }

  text(path: string): string | null {
    return this.files[path] ?? null
  }

  /** Change a file behind the core's back, as the agent or the person might. */
  edit(path: string, text: string | null): void {
    this.files[path] = text
  }

  /** Answers every read and write not answered yet, until the core asks for no more. */
  serve(): Effect[] {
    const given: Effect[] = []
    for (;;) {
      const next = this.driver.effects.find(
        (effect) => 'request' in effect && !this.answered.has(effect.request),
      )
      if (!next || !('request' in next)) return given
      this.answered.add(next.request)
      given.push(...this.answer(next))
    }
  }

  private answer(effect: Extract<Effect, { request: number }>): readonly Effect[] {
    const request = effect.request
    if (!('expected' in effect)) {
      return this.driver.event({ kind: 'file', request, text: this.text(effect.path) })
    }
    const ok = this.text(effect.path) === effect.expected
    if (ok) this.files[effect.path] = effect.text
    return this.driver.event({ kind: 'written', request, ok })
  }
}
