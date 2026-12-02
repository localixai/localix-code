/**
 * The composer's field: the textarea that grows with the text, and behind it the mirror that
 * paints a leading `/command` as the editor's chat does (`slash-mirror.tsx`). It names the
 * focused row of the open list for assistive technology and hands typing, keys, clicks, focus and
 * pasted images to the composer's behaviour (`use-composer.ts`).
 */
import type { CommandView } from '@localix-code/contracts'
import type { ClipboardEvent } from 'react'

import { slashToken } from '../lib/composer-text.ts'
import { imageParts } from './read-input.ts'
import { SlashMirror } from './slash-mirror.tsx'
import type { useComposer } from './use-composer.ts'

const PLACEHOLDER = 'Ask anything. @ for context, / for commands'

const hasImage = (data: DataTransfer): boolean =>
  [...data.files].some((file) => file.type.startsWith('image/'))

export interface ComposerFieldProps {
  readonly c: ReturnType<typeof useComposer>
  readonly commands: readonly CommandView[]
  readonly activeId: string | undefined
}

export function ComposerField({ c, commands, activeId }: ComposerFieldProps) {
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
        value={text}
        placeholder={c.busy ? 'Queue a follow-up…' : PLACEHOLDER}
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
