/**
 * The composer: one row of chips over the field (the focused editor offered as implicit context,
 * then what the person attached), the field that grows with the text, the `@` and `/` popup, and
 * the toolbar under it (`toolbar.tsx`). Sending while a turn runs queues the prompt (the core
 * holds it). Enter sends and Shift+Enter breaks a line, or Cmd/Ctrl+Enter sends, by the person's
 * setting. Pasted images attach; a drop anywhere on the screen attaches through the composer's
 * handle (`composer-handle.tsx`, `drop-zone.tsx`), as the new chat's start rows write through it.
 * The frame's top holds the strips about the session's live work (`head`), and a question to the
 * person takes the field's place (`instead`). The behaviour is `use-composer.ts`; this draws it.
 */
import type {
  DraftPart,
  HarnessView,
  Intent,
  SessionView,
  SettingsView,
} from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { entryId } from '../controls/option-list.tsx'
import { useHost } from '../host.tsx'
import type { FolderSlot } from './folder-button.tsx'
import type { DraftSlot } from './toolbar.tsx'
import { ChipRow } from './chip-row.tsx'
import { ComposerField } from './composer-field.tsx'
import { useComposerHandle } from './composer-handle.tsx'
import { attachedAlready } from './draft-parts.ts'
import { ImplicitChip, RefChip } from './ref-chip.tsx'
import { SuggestPopup } from './suggest-popup.tsx'
import { Toolbar } from './toolbar.tsx'
import { useComposer } from './use-composer.ts'
import type { Implicit } from './use-implicit.ts'
import { offerCaret } from '../lib/caret.ts'
import { useCoarse } from '../lib/screen.ts'
import { entersSend } from './composer-keys.ts'

export interface ComposerProps {
  readonly session: SessionView
  readonly settings: SettingsView
  readonly harnesses: readonly HarnessView[]
  /** A new chat: its options may still be loading. */
  readonly draft?: DraftSlot | undefined
  /** The new chat's folder, when the workspace has several. */
  readonly folder?: FolderSlot | undefined
  /** Strips in the frame's top: the plan, the agents, the work in the background. */
  readonly head?: ReactNode
  /**
   * What takes the field's place while it is there: a question waiting on the person. The field
   * and its toolbar step aside; the draft stays and comes back with them.
   */
  readonly instead?: ReactNode
}

interface ChipsProps {
  readonly implicit: Implicit
  readonly parts: readonly DraftPart[]
  readonly detach: (index: number) => void
  readonly post: (intent: Intent) => void
}

/**
 * The row of chips: the implicit editor first, then what was attached; none when empty. The
 * editor's chip steps aside when the same lines are attached already, so one thing is one chip.
 */
function Chips({ implicit, parts, detach, post }: ChipsProps) {
  const editor = attachedAlready(implicit.ref, parts) ? null : implicit.ref
  if (editor === null && parts.length === 0) return null
  return (
    <ChipRow>
      {editor ? (
        <ImplicitChip
          target={editor}
          included={implicit.included}
          toggle={implicit.toggle}
          post={post}
        />
      ) : null}
      {parts.map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key
        <RefChip key={index} part={part} post={post} remove={() => detach(index)} />
      ))}
    </ChipRow>
  )
}

export function Composer(props: ComposerProps) {
  const { session, settings, harnesses, draft, folder, head, instead } = props
  const host = useHost()
  const prefix = useId()
  const [modelOpen, setModelOpen] = useState(false)
  const touch = useCoarse()
  const c = useComposer(session, {
    enterSends: entersSend(settings.enterSends, touch),
    implicitContext: settings.implicitContext,
    openModel: () => setModelOpen(true),
  })
  const restore = useCallback(() => offerCaret(c.input.current), [c.input])
  useComposerHandle({
    mention: c.mention,
    command: c.command,
    attach: (parts) => {
      c.attach(parts)
      restore()
    },
    restore: c.restore,
    model: () => setModelOpen(true),
  })
  // The field comes back when what stood in its place goes: the caret goes back into it.
  const stood = useRef(instead !== null && instead !== undefined)
  useEffect(() => {
    const now = instead !== null && instead !== undefined
    if (stood.current && !now) offerCaret(c.input.current)
    stood.current = now
  }, [instead, c.input])
  const open = c.suggest.open
  const activeId = open && open.items.length > 0 ? entryId(prefix, c.suggest.active) : undefined
  if (instead) {
    return (
      <div className="lx-composer" data-instead="">
        {head}
        {instead}
      </div>
    )
  }
  return (
    <div className="lx-composer">
      {head}
      {open ? (
        <SuggestPopup
          open={open}
          active={c.suggest.active}
          setActive={c.suggest.setActive}
          pick={c.pick}
          jump={c.jump}
          idPrefix={prefix}
        />
      ) : null}
      <Chips implicit={c.implicit} parts={c.draft.parts} detach={c.detach} post={host.post} />
      <ComposerField
        c={c}
        commands={session.commands}
        activeId={activeId}
        underWay={session.items.length > 0}
      />
      <Toolbar
        session={session}
        harnesses={harnesses}
        settings={settings}
        mention={c.mention}
        command={c.command}
        model={{ open: modelOpen, setOpen: setModelOpen }}
        restore={restore}
        draft={draft}
        folder={folder}
        send={{
          stop: c.stops,
          queues: c.busy && c.ready,
          ready: c.ready,
          sent: c.sent,
          press: c.press,
        }}
      />
    </div>
  )
}
