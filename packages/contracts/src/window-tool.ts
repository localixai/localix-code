/**
 * The `window` tool every host's MCP server offers a chat's agent: one name, one vocabulary of
 * actions and kinds of tab, and the fields every host reads the same way, kept in
 * `window-tool.json` so the app's own server builds its schema from the same file. A host offers
 * the actions and kinds it can; what it cannot do is not in its schema, so the agent never sees
 * it, and a field of a kind it does not offer is left out with it.
 */
import contract from './window-tool.json' with { type: 'json' }

export const WINDOW_TOOL = contract.name
export const WINDOW_TITLE = contract.title

/** The words every host's listing shares: the heading of the window's state, and the note that
 * nothing is open. */
export const WINDOW_LISTING = contract.listing

/** What a host can do of the window's vocabulary, and the fields only it has. */
export interface WindowOffer {
  readonly actions: readonly string[]
  readonly kinds: readonly string[]
  readonly fields?: Readonly<Record<string, object>>
}

/** The names of `offer` outside the window's vocabulary: a host's mistake, caught by its test. */
export function strangers(offer: WindowOffer): readonly string[] {
  return [
    ...offer.actions.filter((action) => !contract.actions.includes(action)),
    ...offer.kinds.filter((kind) => !contract.kinds.includes(kind)),
  ]
}

/** The kind a field is of, by its description's lead (`terminal: …`); null for any kind. */
const kindOf = (description: string): string | null =>
  contract.kinds.find(
    (kind) => description.startsWith(`${kind}:`) || description.startsWith(`${kind},`),
  ) ?? null

/** The input schema of `offer`: the shared fields of its kinds, `action` and `kind` narrowed. */
export function windowSchema(offer: WindowOffer): object {
  const shared = Object.entries(contract.fields).filter(([, field]) => {
    const kind = kindOf(field.description)
    return kind === null || offer.kinds.includes(kind)
  })
  const properties: Record<string, object> = Object.fromEntries(shared)
  properties['action'] = { ...contract.fields.action, enum: [...offer.actions] }
  properties['kind'] = { ...contract.fields.kind, enum: [...offer.kinds] }
  return { type: 'object', required: ['action'], properties: { ...properties, ...offer.fields } }
}
