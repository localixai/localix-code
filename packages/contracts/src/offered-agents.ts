/**
 * The first agents a computer offers, for a start that asks which one a person wants before there is
 * a computer to ask (a phone that is about to make its own, TERM-182): localixd's own answer to
 * `harnesses/available`, taken as the app was made (`apps/web/scripts/first-agents.ts` writes the
 * file; nobody adds a name to it by hand). `added` is the one a new phone server carries.
 */
import { harnessId } from './brand.ts'
import told from './offered-agents.json' with { type: 'json' }
import type { RegistryAgentView } from './state.ts'

export const offeredAgents = (): readonly RegistryAgentView[] =>
  told.flatMap((entry) => {
    const id = harnessId(entry.id)
    return id === null ? [] : [{ ...entry, id }]
  })
