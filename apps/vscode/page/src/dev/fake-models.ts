/**
 * The new chat's options and the model lists, faked for the dev page: choosing a model of another
 * harness moves the new chat there (its options become that harness's), any other option takes
 * the value, and a star adds the model to the favourites or takes it off. A model picked comes
 * first in the recent models.
 */
import type { OptionView, SettingsView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import type { FakeContext, Handlers } from './fake-context.ts'
import { harnessOf } from '@localix-code/fixtures'
import { optionsFor } from '@localix-code/fixtures'

const MOST_RECENT = 8

/** `option` with `value`, when it is the option `id` and takes such a value. */
export function withValue(option: OptionView, id: string, value: string | boolean): OptionView {
  if (option.id !== id) return option
  if (typeof value === 'boolean') return 'choices' in option ? option : { ...option, value }
  return 'choices' in option ? { ...option, value } : option
}

function settingsWith(settings: SettingsView, model: string): SettingsView {
  const recent = [model, ...settings.recentModels.filter((each) => each !== model)]
  return { ...settings, recentModels: recent.slice(0, MOST_RECENT) }
}

export function modelHandlers(context: FakeContext): Handlers {
  return {
    'draft.option': (intent) => {
      const state = context.read()
      const draft = state.draft
      const model = draft.options.find((option) => option.category === 'model')
      if (model?.id !== intent.option || typeof intent.value !== 'string') {
        const options = draft.options.map((o) => withValue(o, intent.option, intent.value))
        context.ops([{ op: 'draft', draft: { ...draft, options } }])
        return
      }
      const harness = harnessId(harnessOf(intent.value) ?? '') ?? draft.harness
      const options = optionsFor(intent.value, true)
      context.ops([
        { op: 'draft', draft: { harness, options, commands: [], loading: false } },
        { op: 'settings', settings: settingsWith(state.settings, intent.value) },
      ])
    },
    'model.favorite': (intent) => {
      const rest = context.read().favourites.filter((value) => value !== intent.value)
      const favourites = intent.on ? [...rest, intent.value] : rest
      context.ops([{ op: 'favourites', favourites }])
    },
  }
}
