/**
 * The composer's field on the screen: the message field (`field/message-field.ts`) in its place,
 * what stands in it drawn (`field/field-chips.tsx`), and its face: what it says while empty, by
 * where the chat is, and what it tells assistive tools of the open list. What the person does in
 * it goes to the composer's behaviour (`use-composer.ts`).
 */
import type { EditorState } from '@codemirror/state'
import type { CommandView } from '@localix-code/contracts'
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'

import { useHost } from '../host.tsx'
import { useSlots } from '../slots.tsx'
import { offerCaret } from '../lib/caret.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { useNarrower } from '../lib/use-narrower.ts'
import type { Dictation } from '../voice/dictation.ts'
import { useHeardNow } from '../voice/stop-ear.ts'
import type { Chip } from './field/chips.ts'
import { chipsOf, placeOf } from './field/chips.ts'
import type { SpokenWords } from './field/field-chips.tsx'
import { FieldChips, NOTHING } from './field/field-chips.tsx'
import type { FieldEars, FieldFace } from './field/message-field.ts'
import { openField } from './field/message-field.ts'
import { spokenIn } from './field/spoken.ts'
import { awaitedIn } from './field/way.ts'
import { imageParts } from './read-input.ts'
import type { useComposer } from './use-composer.ts'

/** What the field says it takes, by where the chat is: one table for every host. A phone's new
 *  chat says only what to do, as a phone's chat apps do: its @ and / are in the + menu. */
const PLACEHOLDERS = {
  new: 'Ask anything — / for commands, @ to attach',
  short: 'Ask anything',
  reply: 'Reply…',
  queue: 'Type to queue…',
  stop: 'Type to queue, or just speak',
  hush: 'Reply, or just speak',
} as const

/** The field's placeholder: a new chat's (`short` on a phone and in a panel too narrow for the
 *  whole of it), one under way's, or while the agent works. */
export function placeholderOf(at: {
  readonly busy: boolean
  readonly underWay: boolean
  readonly short?: boolean
  /** What is heard of the person meanwhile (`voice/stop-ear.ts`); null, nobody listens. */
  readonly heard?: string | null
}): string {
  // Its answer is being read aloud where it is not at work.
  if (typeof at.heard === 'string')
    return at.heard !== '' ? at.heard : at.busy ? PLACEHOLDERS.stop : PLACEHOLDERS.hush
  if (at.busy) return PLACEHOLDERS.queue
  if (at.underWay) return PLACEHOLDERS.reply
  return at.short === true ? PLACEHOLDERS.short : PLACEHOLDERS.new
}

const hasImage = (data: DataTransfer): boolean =>
  [...data.files].some((file) => file.type.startsWith('image/'))

/** The field's width in root ems the whole invitation needs. */
const WHOLE_REM = 20

/** A voice's place in the field, and whether its words need a space before them. */
function spokenWords(state: EditorState): SpokenWords | null {
  const spoken = spokenIn(state)
  if (spoken === null) return null
  const after = /\S$/.test(state.sliceDoc(0, spoken.at))
  return { key: spoken.key, after, first: state.doc.length === 0 }
}

export interface ComposerFieldProps {
  readonly c: ReturnType<typeof useComposer>
  readonly commands: readonly CommandView[]
  readonly activeId: string | undefined
  /** The chat has a conversation already: the field asks for a reply. */
  readonly underWay: boolean
}

/** An empty field asks for nothing while a voice is heard: what may be said stands there (`live-words.tsx`). */
const useVoiceAsks = (dictation: Dictation): string | undefined =>
  useSyncExternalStore(dictation.subscribe, () =>
    dictation.now().phase === 'idle' ? undefined : '',
  )

/** How the field shows itself now; the same object while nothing of it changed. */
function useFace(props: ComposerFieldProps, short: boolean, phone: boolean): FieldFace {
  const { c, commands, activeId, underWay } = props
  const asks = useSlots().small?.asks
  const listed = c.suggest.open !== null
  const { busy } = c
  const asking = useVoiceAsks(c.voice.dictation)
  const heard = useHeardNow(c.id)
  return useMemo(
    () => ({
      placeholder:
        asking ?? (heard ? undefined : asks) ?? placeholderOf({ busy, underWay, short, heard }),
      commands,
      attributes: {
        class: 'lx-composer-input',
        enterkeyhint: phone ? 'enter' : 'send',
        spellcheck: 'true',
        autocorrect: 'on',
        autocapitalize: 'sentences',
        writingsuggestions: 'true',
        'aria-label': 'Message',
        'aria-autocomplete': 'list',
        'aria-expanded': String(listed),
        ...(activeId === undefined ? {} : { 'aria-activedescendant': activeId }),
      },
    }),
    [asking, heard, busy, underWay, asks, short, phone, commands, listed, activeId],
  )
}

/** What the field hears goes to the composer as it was last drawn. */
function useEars(c: ComposerFieldProps['c'], standing: () => void): () => FieldEars {
  const latest = useRef(c)
  latest.current = c
  const ears = useMemo<FieldEars>(
    () => ({
      typed: (message, caret) => latest.current.type(message, caret),
      moved: (text, caret) => latest.current.suggest.refresh(text, caret),
      standing,
      key: (event) => latest.current.onKeyDown(event),
      focus: (on) => latest.current.suggest.focus(on),
      paste: ({ clipboardData }) => {
        if (clipboardData === null || !hasImage(clipboardData)) return false
        void imageParts(clipboardData).then((parts) => latest.current.attach(parts))
        return true
      },
    }),
    [standing],
  )
  return useCallback(() => ears, [ears])
}

export function ComposerField(props: ComposerFieldProps) {
  const { c } = props
  const { field, way } = c
  const { post } = useHost()
  const place = useRef<HTMLDivElement>(null)
  const [standing, setStanding] = useState(NOTHING)
  const phone = usePhoneWindow()
  const face = useFace(props, useNarrower(place, WHOLE_REM) || phone, phone)
  const read = useCallback(() => {
    const state = field.current?.view.state
    if (state)
      setStanding({
        chips: chipsOf(state),
        awaited: awaitedIn(state),
        spoken: spokenWords(state),
      })
  }, [field])
  const ears = useEars(c, read)
  const first = useRef({ message: c.draft, face })
  useLayoutEffect(() => {
    const parent = place.current
    if (parent === null) return undefined
    const { message, face: worn } = first.current
    const made = openField({ parent, first: message, face: worn, ears })
    field.current = made
    read()
    return () => {
      field.current = null
      made.close()
    }
  }, [field, ears, read])
  useLayoutEffect(() => field.current?.present(face), [field, face])
  const { files } = way
  useLayoutEffect(() => field.current?.expect(files.map((file) => file.id)), [field, files])
  // A chip drawn in its node takes its width only now: the lines are measured again with it.
  useLayoutEffect(() => field.current?.view.requestMeasure(), [field, standing])
  const remove = useCallback(
    (chip: Chip) => {
      const view = field.current?.view
      const at = view ? placeOf(view.state, chip) : null
      if (!view || at === null) return
      // The space it was given goes with it, where another is left between the words.
      const spaced = view.state.sliceDoc(Math.max(0, at - 1), at).trim() === ''
      const to = spaced && view.state.sliceDoc(at + 1, at + 2) === ' ' ? at + 2 : at + 1
      view.dispatch({ changes: { from: at, to }, userEvent: 'delete' })
      offerCaret(view.contentDOM)
    },
    [field],
  )
  return (
    <div className="lx-composer-field">
      <div ref={place} className="lx-composer-editor" />
      <FieldChips
        standing={standing}
        way={way}
        dictation={c.voice.dictation}
        lit={c.lit}
        remove={remove}
        post={post}
      />
    </div>
  )
}
