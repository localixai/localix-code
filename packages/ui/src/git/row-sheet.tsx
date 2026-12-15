/**
 * A change's actions under a finger, which has no hover to show them at the row's end: ⋯ on the
 * row, or a long press on it, opens a bottom sheet of what the row does (`row-actions.ts`: Open
 * File, Stage, Unstage), the dangerous one (Discard) apart under a line and asked first in the
 * ui's one dialog. A tap on the row still opens its diff. The sheet is the shared menu's, which a
 * finger gets as the ui's one bottom sheet (`Menu`, `Drawer`).
 */
import type { ReactNode } from 'react'
import { useState } from 'react'
import { basename, byKind, spoken, type Row } from '@localix-code/view/git'

import { Dialog } from '../controls/dialog.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { useHold } from '../lib/use-hold.ts'
import type { Action, Ask } from './row-actions.ts'
import { actions } from './row-actions.ts'

/** The sheet's rows for `row`: its safe actions first, the dangerous ones apart under a line. */
export function sheetEntries(row: Row, busy: boolean): ListEntry[] {
  const own = actions(row)
  const safe = own.filter((one) => one.danger !== true)
  const danger = own.filter((one) => one.danger === true)
  const entry = (one: Action, divided: boolean): ListEntry => ({
    id: one.ask,
    label: one.name,
    disabled: busy && one.ask !== 'open',
    ...(one.danger === true ? { danger: true } : {}),
    ...(divided ? { divided: true } : {}),
  })
  return [
    ...safe.map((one) => entry(one, false)),
    ...danger.map((one, at) => entry(one, at === 0 && safe.length > 0)),
  ]
}

/** What a row's discard throws away, said in the question before it. */
const whatOf = (row: Row): string =>
  byKind(row, {
    file: (file) => `The changes to ${basename(file.entry.path)}`,
    folder: (folder) => `The changes in ${folder.label}`,
    group: () => 'Every change not staged',
  })

/** The finger's sheet for the tree's rows: opened by ⋯ or a long press, its discard asked first. */
export function useRowSheet(
  rows: readonly Row[],
  ask: (what: Ask, row: Row) => void,
  busy: boolean,
): {
  readonly open: (key: string) => void
  readonly press: ReturnType<typeof useHold>['pointer']
  readonly element: ReactNode
} {
  const [shown, setShown] = useState<{ readonly key: string; readonly ask: MenuAsk } | null>(null)
  const [asking, setAsking] = useState<{ readonly what: Ask; readonly row: Row } | null>(null)
  const open = (key: string) => setShown({ key, ask: { asked: () => undefined } })
  // The tree's one long press: a file's row lifts and drags, any row's sheet opens (`useHold`).
  const hold = useHold((from) => {
    const key = from.closest<HTMLElement>('.gr')?.dataset['key']
    if (key !== undefined) open(key)
  })
  const press = hold.pointer
  const row = rows.find((one) => one.key === shown?.key)
  const pick = (entry: ListEntry) => {
    if (row === undefined) return
    const what = entry.id as Ask
    if (entry.danger === true) setAsking({ what, row })
    else ask(what, row)
  }
  const element = (
    <>
      {row === undefined ? null : (
        <Menu
          label={`Actions for ${spoken(row)}`}
          entries={sheetEntries(row, busy)}
          pick={pick}
          openAsk={shown?.ask}
          trigger={() => null}
        />
      )}
      <Dialog
        open={asking !== null}
        tone="danger"
        icon="trash"
        title="Discard Changes?"
        detail={`${asking === null ? '' : whatOf(asking.row)} go to the Trash.`}
        yes="Discard"
        onYes={() => {
          if (asking !== null) ask(asking.what, asking.row)
          setAsking(null)
        }}
        onClose={() => setAsking(null)}
      />
    </>
  )
  return { open, press, element }
}
