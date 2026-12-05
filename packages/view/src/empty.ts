/**
 * The state before anything is known: the daemon is starting, no session is listed or open.
 * A page draws it until its first `snapshot`; the core starts from it.
 */
import type { ViewState } from '@localix-code/contracts'

export const EMPTY_STATE: ViewState = {
  host: { intents: [], context: [], bindings: {}, dropHint: null },
  connection: { phase: 'starting', daemon: null, problem: null, harnesses: [], denied: [] },
  draft: { harness: null, options: [], commands: [], loading: false },
  sessions: [],
  listing: 'loading',
  open: {},
  limits: [],
  workspace: { folders: [], problems: { errors: 0, warnings: 0 }, changes: 0, git: null },
  settings: {
    enterSends: true,
    showThoughts: false,
    implicitContext: true,
    favoriteModels: [],
    recentModels: [],
  },
  agents: {
    catalog: 'idle',
    available: [],
    catalogError: null,
    preparing: [],
    busy: null,
    notes: [],
    failed: null,
    signedIn: {},
    accounts: {},
    asking: null,
  },
}
