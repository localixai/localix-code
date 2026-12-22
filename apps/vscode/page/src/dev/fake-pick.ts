/** The editor's own folder picker, faked for the dev page: it answers with the first folder. */
import type { FakeContext, Handlers } from './fake-context.ts'

export function pickHandlers(context: FakeContext): Handlers {
  return {
    pick: ({ request }) => {
      const value = context.read().workspace.folders[0]?.path ?? null
      context.later(200, () => context.send({ type: 'picked', request, value }))
    },
  }
}
