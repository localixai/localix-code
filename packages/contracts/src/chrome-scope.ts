/**
 * The scope of one chat's work in the person's Chrome. Several chats share one connection to
 * localixd, and the daemon names only the connection (`ai.localix/caller`), so the app adds the
 * chat's own scope to the MCP request it sends (`params._meta`, which localixd relays untouched
 * as part of the params) and the extension keeps its tabs apart by caller and scope. A scope is
 * an opaque non-empty string the app makes; a call with none is its caller's own, as before.
 */

/** The key of the scope in `params._meta` of a relayed `tools/call`. */
export const CHROME_SCOPE_KEY = 'ai.localix.code/scope'

/** The longest a scope is. */
export const CHROME_SCOPE_MAX = 200

/** What `params` say of their scope: one (null for none), or that it is no scope, to be refused. */
export type ScopeRead =
  | { readonly ok: true; readonly scope: string | null }
  | { readonly ok: false }

/** The `_meta` a chat's scope travels in. */
export const scopeMeta = (scope: string): Readonly<Record<string, string>> => ({
  [CHROME_SCOPE_KEY]: scope,
})

const fields = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads the scope of a relayed request's `params`. */
export function readScope(params: unknown): ScopeRead {
  if (!fields(params) || !fields(params['_meta'])) return { ok: true, scope: null }
  const meta = params['_meta']
  if (!(CHROME_SCOPE_KEY in meta)) return { ok: true, scope: null }
  const scope = meta[CHROME_SCOPE_KEY]
  if (typeof scope !== 'string' || scope.length === 0 || scope.length > CHROME_SCOPE_MAX) {
    return { ok: false }
  }
  return { ok: true, scope }
}
