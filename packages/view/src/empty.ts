/**
 * The state before anything is known: the daemon is starting, no session is listed or open.
 * A page draws it until its first `snapshot`; the core starts from it.
 */
import type { ViewState } from '@localix-code/contracts'
import {
  DEFAULT_SETTINGS,
  EMPTY_TASKS,
  NO_ACCOUNT,
  NO_DEVICES,
  NO_LOG,
  NO_TERMINALS,
} from '@localix-code/contracts'

export const EMPTY_STATE: ViewState = {
  host: { intents: [], context: [], bindings: {}, dropHint: null, daemon: [] },
  connection: { phase: 'starting', daemon: null, problem: null, harnesses: [], denied: [] },
  draft: { harness: null, options: [], commands: [], loading: false },
  sessions: [],
  listing: 'loading',
  open: {},
  limits: [],
  workspace: {
    folders: [],
    problems: { errors: 0, warnings: 0 },
    changes: 0,
    git: null,
    gitKnown: false,
  },
  settings: DEFAULT_SETTINGS,
  flags: null,
  favourites: [],
  projects: [],
  machine: null,
  system: null,
  devices: NO_DEVICES,
  log: NO_LOG,
  account: NO_ACCOUNT,
  voice: null,
  tasks: EMPTY_TASKS,
  terminals: NO_TERMINALS,
  agents: {
    catalog: 'idle',
    available: [],
    catalogError: null,
    preparing: [],
    busy: {},
    notes: [],
    failed: null,
    signedIn: {},
    accounts: {},
    cannotSay: [],
    signInEnded: null,
    asking: null,
    waiting: null,
    terminal: null,
  },
}
