/** What a host supplies to the Git band. The menu entries belong to the band. */
import type { ReactNode, ComponentType } from 'react'

import type { MenuAsk } from '../controls/menu.tsx'
export type Choice =
  | { label: string; marked?: boolean; off?: boolean; detail?: string; run: () => void }
  | { line: true }
  | null
export interface PickerProps {
  readonly entries: readonly Choice[]
  readonly label: string
  readonly children: ReactNode
  readonly css: string
  readonly off?: boolean
  readonly title?: string
  /** An ask to open the menu from outside it (`Menu`'s `openAsk`). */
  readonly openAsk?: MenuAsk | null | undefined
}
export interface BandPort {
  readonly Picker: ComponentType<PickerProps>
  readonly across?: (node: HTMLElement) => () => void
  readonly newBranch?: () => void
  readonly folder?: string
  readonly pickRepo?: (folder: string) => void
  /** An ask to open the branch menu: the composer's branch chip, through the workspace. */
  readonly branchMenu?: MenuAsk | null | undefined
}
