/**
 * The composer's field: a CSS-grid auto-growing textarea (sized purely by an invisible mirrored
 * sizer in the same grid cell so typing triggers zero JS layout reflows or IME interruptions) and
 * behind it the mirror that paints a leading `/command` as the editor's chat does
 * (`slash-mirror.tsx`). It names the focused row of the open list for assistive technology and
 * hands typing, keys, clicks, focus and pasted images to the composer's behaviour
 * (`use-composer.ts`).
 */
import type { CommandView } from '@localix-code/contracts'
import type { ClipboardEvent, RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { slashToken } from '../lib/composer-text.ts'
import { useNarrower } from '../lib/use-narrower.ts'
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

/** The field's placeholder: a new chat's (`short` on a phone and in a panel too narrow for the
 *  whole of it), one under way's, or while the agent works. */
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

/** Text placed in the invisible CSS-grid sizer so trailing newlines reserve their full line. */
export function sizerText(text: string): string {
  if (text === '') return ' '
  return text.endsWith('\n') ? `${text} ` : text
}

/** The field's width in root ems the whole invitation needs. */
const WHOLE_REM = 20

export interface ComposerFieldProps {
  readonly c: ReturnType<typeof useComposer>
  readonly commands: readonly CommandView[]
  readonly activeId: string | undefined
  /** The chat has a conversation already: the field asks for a reply. */
  readonly underWay: boolean
}

/** Max pending local keystroke snapshots remembered before clearing to stay bounded. */
const MAX_TYPED = 32

/** Keeps the textarea DOM value synced to external edits without clobbering active mobile IME composition. */
function useSyncedField(
  input: RefObject<HTMLTextAreaElement | null>,
  text: string,
  type: (next: string, at: number) => void,
) {
  const composing = useRef(false)
  const typed = useRef<Set<string>>(new Set([text]))
  useEffect(() => {
    const field = input.current
    if (!field) return undefined
    const onStart = () => {
      composing.current = true
    }
    const onEnd = () => {
      composing.current = false
    }
    field.addEventListener('compositionstart', onStart)
    field.addEventListener('compositionend', onEnd)
    return () => {
      field.removeEventListener('compositionstart', onStart)
      field.removeEventListener('compositionend', onEnd)
    }
  }, [input])
  useLayoutEffect(() => {
    const field = input.current
    if (!field) return
    if (typed.current.has(text)) {
      typed.current.delete(text)
      return
    }
    if (composing.current && text.length > 0 && field.value.startsWith(text)) return
    composing.current = false
    if (field.value !== text) field.value = text
  }, [input, text])
  return {
    composing,
    record: (next: string, at: number) => {
      if (typed.current.size >= MAX_TYPED) typed.current.clear()
      typed.current.add(next)
      type(next, at)
    },
  }
}

export function ComposerField({ c, commands, activeId, underWay }: ComposerFieldProps) {
  const phone = usePhoneWindow()
  const narrow = useNarrower(c.input, WHOLE_REM)
  const text = c.draft.text
  const painted = slashToken(text, commands) !== null
  const { composing, record } = useSyncedField(c.input, text, c.type)
  // The field's text is set once, as it mounts; after that `useSyncedField` writes an edit from
  // elsewhere. Were React handed every draft as its default, it would rewrite the field's text node
  // on each key, and the page would be restyled for it (TERM-152).
  const [initial] = useState(text)
  const paste = (event: ClipboardEvent) => {
    if (!hasImage(event.clipboardData)) return
    event.preventDefault()
    void imageParts(event.clipboardData).then(c.attach)
  }
  return (
    <div className="lx-composer-field">
      <div className="lx-composer-sizer" aria-hidden="true">
        {sizerText(text)}
      </div>
      <SlashMirror text={text} commands={commands} input={c.input} />
      <textarea
        ref={c.input}
        className="lx-composer-input"
        data-painted={painted ? '' : undefined}
        rows={1}
        enterKeyHint={phone ? 'enter' : 'send'}
        defaultValue={initial}
        placeholder={placeholderOf({ busy: c.busy, underWay, short: phone || narrow })}
        aria-label="Message"
        aria-autocomplete="list"
        aria-expanded={c.suggest.open !== null}
        aria-activedescendant={activeId}
        onChange={(event) => record(event.target.value, event.target.selectionStart)}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={(event) => {
          composing.current = false
          const value = event.currentTarget.value
          const at = event.currentTarget.selectionStart
          if (value !== text) record(value, at)
          else c.suggest.refresh(value, at)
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
