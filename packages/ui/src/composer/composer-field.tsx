/**
 * The composer's field: the textarea that grows with the text, and behind it the mirror that
 * paints a leading `/command` as the editor's chat does (`slash-mirror.tsx`). It names the
 * focused row of the open list for assistive technology and hands typing, keys, clicks, focus and
 * pasted images to the composer's behaviour (`use-composer.ts`).
 */
import type { CommandView } from '@localix-code/contracts'
import type { ClipboardEvent } from 'react'

import { slashToken } from '../lib/composer-text.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { imageParts } from './read-input.ts'
import { SlashMirror } from './slash-mirror.tsx'
import type { useComposer } from './use-composer.ts'

/** What the field says it takes, by where the chat is: one table for every host. A phone's new
 *  chat says only what to do, as a phone's chat apps do: its @ and / are in the + menu. */
const PLACEHOLDERS = {
  new: 'Ask anything — / for commands, @ for files',
  short: 'Ask anything',
  reply: 'Reply…',
  queue: 'Type to queue…',
} as const

/** The field's placeholder: a new chat's (`short` on a phone), one under way's, or while the agent
 *  works. */
export function placeholderOf(at: {
  readonly busy: boolean
  readonly underWay: boolean
  readonly short?: boolean
}): string {
  if (at.busy) return PLACEHOLDERS.queue
  if (at.underWay) return PLACEHOLDERS.reply
  return at.short === true ? PLACEHOLDERS.short : PLACEHOLDERS.new
}

const hasImage = (data: DataTransfer): boolean =>
  [...data.files].some((file) => file.type.startsWith('image/'))

export interface ComposerFieldProps {
  readonly c: ReturnType<typeof useComposer>
  readonly commands: readonly CommandView[]
  readonly activeId: string | undefined
  /** The chat has a conversation already: the field asks for a reply. */
  readonly underWay: boolean
}

export function ComposerField({ c, commands, activeId, underWay }: ComposerFieldProps) {
  const phone = usePhoneWindow()
  const text = c.draft.text
  const painted = slashToken(text, commands) !== null
  const paste = (event: ClipboardEvent) => {
    if (!hasImage(event.clipboardData)) return
    event.preventDefault()
    void imageParts(event.clipboardData).then(c.attach)
  }
  return (
    <div className="lx-composer-field">
      <SlashMirror text={text} commands={commands} input={c.input} />
      <textarea
        ref={c.input}
        className="lx-composer-input"
        data-painted={painted ? '' : undefined}
        rows={1}
        enterKeyHint={phone ? 'enter' : 'send'}
        value={text}
        placeholder={placeholderOf({ busy: c.busy, underWay, short: phone })}
        aria-label="Message"
        aria-autocomplete="list"
        aria-expanded={c.suggest.open !== null}
        aria-activedescendant={activeId}
        onChange={(event) => {
          const composing = (event.nativeEvent as InputEvent).isComposing
          c.type(event.target.value, event.target.selectionStart, composing)
        }}
        onKeyDown={c.onKeyDown}
        onClick={(event) =>
          c.suggest.refresh(event.currentTarget.value, event.currentTarget.selectionStart)
        }
        onBlur={() => c.suggest.focus(false)}
        onFocus={() => c.suggest.focus(true)}
        onPaste={paste}
      />
    </div>
  )
}
