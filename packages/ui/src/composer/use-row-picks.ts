/**
 * What accepting a row of the composer's list does to the draft: a command is written at the
 * start; a mention's ref becomes a chip and its typed `@query` goes; a row that leads somewhere
 * opens its level (`mention-levels.ts`), the token bare `@` again so the level lists everything.
 */
import type { Draft } from '../host.tsx'
import type { Edit } from '../lib/composer-text.ts'
import { bareToken, dropToken, pickCommand } from '../lib/composer-text.ts'
import { addParts } from './draft-parts.ts'
import type { LevelMove, RowAction, RowKey } from './mention-levels.ts'
import { rowAction } from './mention-levels.ts'
import { shownItems } from './suggest-popup.tsx'
import type { Suggest } from './use-suggest.ts'

type DraftEdit = Draft & { readonly caret: number }

/** The draft after a command was picked, or a mention's ref attached; null without a row. */
function accepted(
  suggest: Suggest,
  draft: Draft,
  index: number,
): (Draft & { caret: number }) | null {
  const open = suggest.open
  const row = open ? shownItems(open)[index] : undefined
  if (!open || !row) return null
  if ('ref' in row) {
    if (!row.ref) return null
    const edit: Edit = dropToken(draft.text, open.trigger)
    const parts = addParts(draft.parts, [{ kind: 'ref', ref: row.ref }])
    return { text: edit.text, caret: edit.caret, parts }
  }
  const edit = pickCommand(draft.text, open.trigger, row)
  return { text: edit.text, caret: edit.caret, parts: draft.parts }
}

/** What a key does to row `index`: attach, open its level, or nothing (a command accepts). */
function actionAt(suggest: Suggest, index: number, key: RowKey): RowAction {
  const open = suggest.open
  const row = open ? shownItems(open)[index] : undefined
  if (!row) return null
  return 'ref' in row ? rowAction(row, key) : key === 'accept' ? 'attach' : null
}

export function useRowPicks(suggest: Suggest, draft: Draft, edit: (next: DraftEdit) => void) {
  /** The `@` token bare again at a new level: the level's rows are asked for with no text. */
  const toLevel = (move: LevelMove) => {
    const trigger = suggest.open?.trigger
    if (!trigger) return
    suggest.move(move, '')
    edit({ ...bareToken(draft.text, trigger), parts: draft.parts })
  }
  const drill = (index: number) => {
    const row = suggest.open ? shownItems(suggest.open)[index] : undefined
    if (row && 'scope' in row && row.scope !== null) {
      toLevel({ type: 'drill', crumb: { scope: row.scope, label: row.label } })
    }
  }
  const pick = (index: number, key: RowKey = 'accept') => {
    const action = actionAt(suggest, index, key)
    if (action === 'drill') return drill(index)
    const next = action === 'attach' ? accepted(suggest, draft, index) : null
    if (next) edit(next)
    return undefined
  }
  return { pick, toLevel }
}
