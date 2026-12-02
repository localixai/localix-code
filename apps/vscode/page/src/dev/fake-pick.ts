/**
 * The editor's own picker, faked for the dev page: picking an option moves it to its next value
 * (as if the person chose that one), a new chat's option too (`session` null), and picking a
 * harness or a folder answers with the first.
 */
import type { OptionView } from '@localix-code/contracts'

import type { FakeContext, Handlers } from './fake-context.ts'

function nextValue(option: OptionView): OptionView {
  if (!('choices' in option)) return { ...option, value: !option.value }
  const values = option.choices.groups.flatMap((group) => group.values.map((v) => v.value))
  const at = values.indexOf(option.value)
  return { ...option, value: values[(at + 1) % values.length] ?? option.value }
}

export function pickHandlers(context: FakeContext): Handlers {
  return {
    pick: (intent) => {
      const state = context.read()
      const session = intent.session ? state.open[intent.session] : undefined
      if (session && intent.option !== null) {
        const options = session.options.map((o) => (o.id === intent.option ? nextValue(o) : o))
        context.later(200, () =>
          context.ops([{ op: 'session.meta', id: session.id, meta: { options } }]),
        )
        return
      }
      if (!intent.session && intent.option !== null) {
        const draft = state.draft
        const options = draft.options.map((o) => (o.id === intent.option ? nextValue(o) : o))
        context.later(200, () => context.ops([{ op: 'draft', draft: { ...draft, options } }]))
        return
      }
      const first =
        intent.what === 'folder'
          ? (state.workspace.folders[0]?.path ?? null)
          : (state.connection.harnesses[0]?.id ?? null)
      context.later(200, () =>
        context.send({ type: 'picked', request: intent.request, value: first }),
      )
    },
  }
}
