/** What a chat with these options starts another with: the same model and effort. Pure. */
import type { OptionView } from '@localix-code/contracts'

import { effortOption } from './model-catalog.ts'

type Starts = readonly { readonly option: string; readonly value: string }[]

/** A select's value as a session starts with it; none where it is not chosen. */
const startOf = (option: OptionView | null | undefined): Starts =>
  option && 'choices' in option && option.value !== ''
    ? [{ option: option.id, value: option.value }]
    : []

/** What a chat with these options starts another with. */
export const startsOf = (options: readonly OptionView[]): Starts => [
  ...startOf(options.find((option) => option.category === 'model')),
  ...startOf(effortOption(options)),
]
