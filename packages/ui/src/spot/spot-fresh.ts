/**
 * The words of a new chat in the window over other apps. A chat that nothing was asked in is made ahead, and made
 * again as another project or agent is meant, so its words are not its own: they are kept as Localix Code keeps
 * those of its new chat (`NEW_CHAT_DRAFT`), and stand in whichever new one the window has.
 */
import type { SessionId } from '@localix-code/contracts'

import type { Draft, UiHost } from '../host.tsx'
import { EMPTY_DRAFT } from '../host.tsx'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'

const isBlank = ({ text, parts }: Draft): boolean => text === '' && parts.length === 0

/** Whether something is written in that chat and not sent. */
export const isWritten = (host: Pick<UiHost, 'readDraft'>, id: SessionId): boolean => {
  const { text, parts } = host.readDraft(id)
  return text.trim() !== '' || parts.length > 0
}

/** Words that went nowhere stand in their chat's field again, before what was written there since. */
export function givesBack(
  host: Pick<UiHost, 'readDraft' | 'writeDraft'>,
  id: SessionId,
  words: string,
): void {
  const draft = host.readDraft(id)
  const text = [words.trim(), draft.text].filter((one) => one !== '').join('\n')
  host.writeDraft(id, { ...draft, text })
}

export class SpotFresh {
  private at: SessionId | null = null
  /** The words as both last had them. */
  private both: Draft = EMPTY_DRAFT
  readonly stop: () => void

  constructor(private readonly host: Pick<UiHost, 'readDraft' | 'writeDraft' | 'followDrafts'>) {
    this.stop = host.followDrafts?.(() => this.changed()) ?? (() => undefined)
  }

  /** That new chat stands in the window; null, none does. */
  stands(id: SessionId | null): void {
    if (id === this.at) return
    this.at = id
    if (id === null) return
    this.both = this.host.readDraft(NEW_CHAT_DRAFT)
    this.put(id, this.both)
  }

  /** They went as a message, and that chat is new no more. */
  sent(): void {
    this.at = null
    this.put(NEW_CHAT_DRAFT, EMPTY_DRAFT)
  }

  private put(key: string, draft: Draft): void {
    const is = this.host.readDraft(key)
    if (is !== draft && !(isBlank(is) && isBlank(draft))) this.host.writeDraft(key, draft)
  }

  /** What was changed in the one is so in the other. */
  private changed(): void {
    if (this.at === null) return
    const typed = this.host.readDraft(this.at)
    const kept = this.host.readDraft(NEW_CHAT_DRAFT)
    const next = typed === this.both ? kept : typed
    if (next === this.both) return
    this.both = next
    this.put(this.at, next)
    this.put(NEW_CHAT_DRAFT, next)
  }
}
