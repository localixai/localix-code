/** A menu of the Git view's branch row: the repositories, the branches, More. */
import type { ReactNode } from 'react'

import type { MenuAsk } from '../controls/menu.tsx'
import { Menu } from '../controls/menu.tsx'

export type Choice =
  | { label: string; marked?: boolean; off?: boolean; detail?: string; run: () => void }
  | { line: true }
  | null

interface PickerProps {
  readonly entries: readonly Choice[]
  readonly label: string
  readonly children: ReactNode
  readonly css: string
  readonly off?: boolean
  readonly title?: string
  /** An ask to open the menu from outside it (`Menu`'s `openAsk`). */
  readonly openAsk?: MenuAsk | null | undefined
}

export function Picker({ entries, css, children, off, label, title, openAsk }: PickerProps) {
  let divider = false
  const items = entries.flatMap((entry, i) => {
    if (!entry) return []
    if ('line' in entry) {
      divider = true
      return []
    }
    const divided = divider
    divider = false
    return [
      {
        id: String(i),
        label: entry.label,
        divided,
        disabled: entry.off ?? false,
        ...(entry.marked === undefined ? {} : { checked: entry.marked }),
        ...(entry.detail ? { detail: entry.detail } : {}),
      },
    ]
  })
  return (
    <Menu
      label={label}
      fixed
      openAsk={openAsk}
      side="bottom"
      align={css.includes('git-more') ? 'end' : 'start'}
      entries={items}
      pick={({ id }) => {
        const entry = entries[Number(id)]
        if (entry && 'run' in entry) entry.run()
      }}
      trigger={(trigger) => (
        <button
          {...trigger}
          className={css}
          type="button"
          disabled={off}
          aria-label={label}
          title={title ?? label}
        >
          {children}
        </button>
      )}
    />
  )
}
