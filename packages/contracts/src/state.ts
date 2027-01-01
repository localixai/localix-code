/**
 * The whole view state, the same in every webview: the connection to the daemon, the session
 * list, the open sessions, plan usage, the workspace's folders and the settings the ui reads.
 * Which session a webview shows is its route (`Route`), its own.
 */
import type { SignInAsked, SignInTerminal } from './terminal.ts'
import type { TerminalsView } from './terminals.ts'
import type { TasksView } from './tasks.ts'
import type { HarnessId, SessionId } from './brand.ts'
import type { ContextKind } from './context.ts'
import type { Ask, CommandView, OptionView, SessionRow, SessionView } from './session.ts'
import type { DevicesView, LogView, MachineView, SystemView } from './machine.ts'
import type { LocalixAccountView } from './localix-account.ts'
import type { VoiceView } from './voice.ts'

export const PHASES = ['starting', 'ready', 'missing', 'failed', 'stopped'] as const
/**
 * `starting`: the daemon is being started and greeted; `missing`: no `localixd` to start;
 * `failed`: it would not start or answer, or speaks another protocol; `stopped`: it ended.
 */
export type Phase = (typeof PHASES)[number]

export const END_KINDS = [
  'transient',
  'busy',
  'broken',
  'offline',
  'authentication',
  'replaced',
  'trust',
  'protocol',
  'storage',
  'unkept',
  'closed',
] as const
/**
 * Why a connection to a machine that is not the host's child ended (one through the relay):
 * `transient` (the network), `busy` (the relay restarting, full or failing for a while, or a page of
 * the network's own in its place) and `offline` (the machine is not there) are tried again after a
 * wait; `broken` (a stream that served, then a record of it did not open) and `storage` (the page's
 * own store failed for now) a few times; `authentication` once a fresh token comes; `replaced`
 * (another connection took its place), `trust` (removed, untrusted, a conflict of logs), `protocol`
 * (a key or a handshake that does not hold), `unkept` (the page can keep no keys, or what it kept
 * does not verify) and `closed` (closed on this side's word) are not tried again by themselves.
 */
export type EndKind = (typeof END_KINDS)[number]

export const ACTIONS = [
  'install',
  'install-terminal',
  'retry',
  'settings',
  'logs',
  'update-extension',
  'show-extension',
] as const
/** What the person can do about a problem. */
export type Action = (typeof ACTIONS)[number]

/** A page to read about a problem, opened in the browser. */
export interface ProblemLink {
  readonly label: string
  readonly url: string
}

export interface Problem {
  readonly title: string
  readonly detail: string
  readonly actions: readonly Action[]
  readonly link?: ProblemLink
  /**
   * A fact about this machine rather than a failure (localixd is not published for its system):
   * told as a status, not an alert, with no install command and no Retry, since neither changes it.
   */
  readonly settled?: boolean
  /**
   * A drop the client mends by itself (connecting again after a wait, or once the network is
   * back): what was shown stays as it was, told in one quiet line, never a page over it.
   */
  readonly passing?: boolean
}

export const HARNESS_SOURCES = ['installed', 'config', 'detected'] as const
/** Where a harness comes from: added from the registry, `harnesses.toml`, or found on PATH. */
export type HarnessSource = (typeof HARNESS_SOURCES)[number]

export const SIGN_IN_KINDS = ['agent', 'terminal', 'other'] as const
/**
 * `agent`: the harness signs the person in itself when asked; `terminal`: the person runs its
 * command in a terminal; `other`: a way this client does not know.
 */
export type SignInKind = (typeof SIGN_IN_KINDS)[number]

/** One way a harness signs in, as its own `initialize` said. */
export interface SignInMethod {
  readonly id: string
  readonly name: string
  readonly description: string | null
  readonly kind: SignInKind
}

export interface HarnessView {
  readonly id: HarnessId
  readonly name: string
  /** `ready`, `missing`, `unsupported`…, as the daemon says. */
  readonly state: string
  /** A standalone SVG (inert by the daemon's S5), drawn as an image; null for none. */
  readonly icon: string | null
  /** Null when the daemon does not say. */
  readonly source: HarnessSource | null
  /** Whether `harnesses/remove` takes it away: added from the registry or by its command. */
  readonly removable: boolean
  /** Its ways to sign in, known once the daemon has started it; empty before. */
  readonly signIn: readonly SignInMethod[]
  /** The program it needs on the machine, as the daemon names it (`harnesses/list`). */
  readonly command?: string
  /** A line that installs that program, for the person to copy; the daemon never runs it. */
  readonly install?: string
  /** The agent's own page that says more (how to install its program), an `https:` address. */
  readonly url?: string
}

/** One agent the ACP registry lists (`_ai.localix/harnesses/available`). */
export interface RegistryAgentView {
  readonly id: HarnessId
  readonly name: string
  readonly version: string
  readonly description: string | null
  readonly icon: string | null
  /** How it would be installed here; null when it cannot be (`unavailable` says why). */
  readonly install: string | null
  readonly unavailable: string | null
  readonly added: boolean
}

export const CATALOG_PHASES = ['idle', 'loading', 'ready', 'failed'] as const
/** The registry's list: not asked yet, being fetched, here, or it could not be fetched. */
export type CatalogPhase = (typeof CATALOG_PHASES)[number]

export const PREP_STATES = ['waiting', 'running', 'done', 'failed'] as const
export type PrepState = (typeof PREP_STATES)[number]

/** One step of making harnesses ready, as `_ai.localix/harnesses/preparing` last told it. */
export interface PrepStep {
  /** `registry`, `runtime`, `adapter` or `install`, as the daemon says. */
  readonly kind: string
  readonly harness: HarnessId | null
  readonly name: string | null
  readonly version: string | null
  readonly state: PrepState
  readonly error: string | null
  /** The bytes it has downloaded so far; null when the daemon counts none. */
  readonly received: number | null
  /** The bytes it downloads in all; null until known, and from an older daemon. */
  readonly size: number | null
}

export const AGENT_ACTIONS = ['add', 'remove', 'signin', 'signout'] as const
/** What the person asked of one agent that is not answered yet. */
export type AgentAction = (typeof AGENT_ACTIONS)[number]

/** Whether a harness is signed in, by ACP's `auth/status` (an agent may say other words). */
export type SignInState = 'authenticated' | 'unauthenticated' | 'not_required' | 'unknown'

/**
 * An account a harness says it uses (ACP's `auth/status`): what it is called (its plan, as
 * "Claude Max"), whose it is and in which organization. For display only, never a credential.
 */
export interface AccountView {
  readonly label: string
  /** Whether the harness uses it now; several may be, one per provider. */
  readonly active: boolean
  readonly email: string | null
  readonly name: string | null
  readonly organization: string | null
}

/** The agents panel: the registry's list, what is being done and what came of it. */
export interface AgentsView {
  readonly catalog: CatalogPhase
  readonly available: readonly RegistryAgentView[]
  /** Why the list could not be fetched; null when it was. */
  readonly catalogError: string | null
  readonly preparing: readonly PrepStep[]
  /**
   * What is being done to each agent, by its id; an agent not here is idle. The daemon installs
   * and removes one agent at a time, and the core runs one sign-in at a time (a question tied to a
   * request names no agent, `asks.ts`), but a sign-in runs beside an install.
   */
  readonly busy: Readonly<Partial<Record<HarnessId, AgentAction>>>
  /** What the last change said the person should know, or why it failed. */
  readonly notes: readonly string[]
  readonly failed: {
    readonly id: HarnessId
    /** What was asked of it: a sign-in's refusal is said under its row, the rest as a toast. */
    readonly action: AgentAction
    readonly message: string
  } | null
  /** Each harness's sign-in as it last said it; a harness not here was not asked. */
  readonly signedIn: Readonly<Record<HarnessId, SignInState>>
  /** The accounts each harness last said it uses; none once it is signed out. */
  readonly accounts: Readonly<Record<HarnessId, readonly AccountView[]>>
  /** The agents that answered no `auth/status`: they cannot say whether they are signed in. */
  readonly cannotSay: readonly HarnessId[]
  /**
   * An agent's own sign-in (a way it does itself) it answered without an error, and what it says
   * of how it stands after (`SignInAsked`): its row says so until put away. Null when none.
   */
  readonly signInEnded: {
    readonly id: HarnessId
    readonly method: string
    readonly agent: SignInAsked
  } | null
  /**
   * What an agent signing in asks the person (ACP's elicitation tied to its `auth/login`): a link
   * to open or a form (a key, a code); null when none waits. Answered with `answer`, no session.
   */
  readonly asking: { readonly id: HarnessId; readonly ask: Ask } | null
  /**
   * The sign-in page the person opened, while its agent waits for the browser to come back: shown
   * as waiting, and opened again from there, with what the agent said of it (the code to type
   * there is among its words). Null when no sign-in waits on a page.
   */
  readonly waiting: {
    readonly id: HarnessId
    readonly url: string
    readonly message: string
  } | null
  /**
   * The agent's own sign-in program (a `terminal` way) the daemon runs on a terminal of its own,
   * its screen as it stands; null when none runs or is shown.
   */
  readonly terminal: SignInTerminal | null
}

/** How idle a kept older `serve` said it was: `no` while a turn or a terminal's program runs. */
export const OUTDATED_IDLES = ['yes', 'no', 'unknown'] as const

/**
 * A `serve` older than the `acp` that reached it, kept because ending it would end its work
 * (`ai.localix/outdated`, TERM-133): its version (null when it said none), the `acp`'s, and
 * whether it was idle. The person may restart it to run the newer one.
 */
export interface OutdatedView {
  readonly serve: string | null
  readonly acp: string
  readonly idle: (typeof OUTDATED_IDLES)[number]
}

export interface ConnectionView {
  /** Down since it stood, and made again by itself: true through every try, whatever the phase and
   *  the problem say of each, until it stands or is given up. */
  readonly mending?: boolean
  readonly phase: Phase
  readonly daemon: { readonly version: string; readonly protocol: number } | null
  readonly problem: Problem | null
  readonly harnesses: readonly HarnessView[]
  /** The device's decisions that the ui hides things by (`sessions.delete` → `deny`…). */
  readonly denied: readonly string[]
  /** What the machine's owner is asked for each time this device wants it (`terminals.shell` for
   *  a device of the account, until they allow it for good); absent: nothing. */
  readonly asked?: readonly string[]
  /** The machine gave this device no role: it is connected and may do nothing here yet. */
  readonly noRole?: true
  /** This device's id at the machine (`access.device`: `local`, `web-…`), once it said. */
  readonly device?: string
  /**
   * Connected again and still catching up what changed while away (the list from its cursor):
   * what is shown may be behind until it clears. The window is usable meanwhile. Absent: not.
   */
  readonly recovering?: boolean
  /**
   * The drop lasted past what keeps a connection for a page out of sight (a phone's notice of the
   * agents at work): what stands for it outside the page goes. In the page nothing changes.
   */
  readonly lost?: boolean
  /** The daemon answering is an older `serve` that was kept; absent when it is current. */
  readonly outdated?: OutdatedView
}

export const LISTINGS = ['loading', 'partial', 'complete'] as const
export type Listing = (typeof LISTINGS)[number]

export const USAGE_STATES = ['ok', 'stale', 'unavailable'] as const
/**
 * How far a harness's plan figures can be trusted: `ok`; `stale` when a window reset since the
 * harness last said (the figures are from before); `unavailable` when it says none (`reason`).
 */
export type UsageState = (typeof USAGE_STATES)[number]

/** One plan window of a harness (five hours, a week), as the harness last said it. */
export interface PlanWindow {
  readonly id: string
  readonly label: string
  /** 0 to 100. */
  readonly percent: number
  /** Ms since the epoch; null when not said. */
  readonly resetsAt: number | null
  /** When the harness said it, ms since the epoch; null when not said. */
  readonly seenAt: number | null
}

/** A harness's plan usage as localixd holds it (`_ai.localix/usage/*`), one per harness. */
export interface PlanUsage {
  readonly harness: HarnessId
  readonly state: UsageState
  /** Why it is `unavailable` (`not-supported`…); null otherwise. */
  readonly reason: string | null
  readonly windows: readonly PlanWindow[]
  /** When localixd last checked, ms since the epoch; null when never. */
  readonly checkedAt: number | null
}

/**
 * The workspace as the start page offers it: its folders, the problems VS Code reports in it
 * (errors and warnings), the files git sees changed in its repositories, and the editor in focus.
 */
export interface WorkspaceView {
  readonly folders: readonly { readonly name: string; readonly path: string }[]
  readonly problems: { readonly errors: number; readonly warnings: number }
  readonly changes: number
  /** The workspace's Git as its host reads it; null where it is no repository or none is read. */
  readonly git: GitView | null
  /** Whether the host has read the workspace's Git: until then `git` being null says nothing,
   *  and a place kept for it (the chips over the composer) stays. */
  readonly gitKnown: boolean
}

/** A repository's state, as the chips over the composer say it. */
export interface GitView {
  /** The branch checked out; null when HEAD is detached. */
  readonly branch: string | null
  /** HEAD's commit, short; empty before the first. */
  readonly head: string
  /** Commits to push and to pull; 0 with no upstream. */
  readonly ahead: number
  readonly behind: number
  /** The lines the uncommitted changes add and take away; null when the host did not count. */
  readonly added: number | null
  readonly removed: number | null
}

/** The page flags that are on, by name; a flag absent is off. */
export type PageFlags = Readonly<Record<string, true>>

/** The person's settings, kept by localixd for every client of it (`prefs.ts`). */
/** Values picked, by harness and the option's id. */
export type RecentOptions = Readonly<Record<string, Readonly<Record<string, string | boolean>>>>

export interface SettingsView {
  /** Enter sends and Shift+Enter breaks a line; otherwise Cmd/Ctrl+Enter sends. */
  readonly enterSends: boolean
  /** Thoughts open while they stream. */
  readonly showThoughts: boolean
  /** The focused editor (its selection, else the file) is offered as context with each prompt. */
  readonly implicitContext: boolean
  /** Model values picked most recently first, at most 8. */
  readonly recentModels: readonly string[]
  /** Mode values picked per harness (e.g. `auto`, `plan`), kept across new chats and reconnects. */
  readonly recentModes: Readonly<Record<string, string>>
  /**
   * The other options picked, by harness and the option's id (the thought level and the like): what
   * the next chat with that harness starts with.
   */
  readonly recentOptions: RecentOptions
  /** The person's or the team's own rules for a generated commit message; empty for none. */
  readonly commitInstructions: string
  /**
   * How long a command typed in a terminal the person was not looking at runs before its end is
   * news for them (Settings › Terminal › Finished commands); `off`: never.
   */
  readonly commandNotice: CommandNotice
  /** Which events trigger native system notifications when away from the chat. */
  readonly notifications: NotificationMode
}

/** The choices of when a finished command is told, as every copy of Localix Code keeps them. */
export const COMMAND_NOTICES = ['10s', '30s', '1m', '5m', 'off'] as const
export type CommandNotice = (typeof COMMAND_NOTICES)[number]

/** Which events send native system notifications: everything, waiting/asks only, or none. */
export const NOTIFICATION_MODES = ['all', 'waiting', 'off'] as const
export type NotificationMode = (typeof NOTIFICATION_MODES)[number]

/**
 * The new chat before it exists: the options it would start with, as the daemon offers them
 * without making a session (`session/options`), with the person's choices applied. The model
 * select spans every harness (each group is one); choosing a model of another harness makes that
 * the chat's harness. `loading` while the daemon is asked.
 */
export interface DraftView {
  readonly harness: HarnessId | null
  readonly options: readonly OptionView[]
  /** The commands a new chat would offer, as `session/options` said them; empty when it did not. */
  readonly commands: readonly CommandView[]
  readonly loading: boolean
}

/**
 * The intents a host may answer or leave out: the chat works without them. A control that posts
 * one is drawn only when the host answers it, so a host shows what it does and nothing it does
 * not; no shared code asks which host it runs in.
 */
export const OPTIONAL_HOST_INTENTS = [
  'attach',
  'attach.file',
  'attach.cancel',
  'context.pick',
  'image.open',
  'chat.pop',
  'daemon',
  'problems.fix',
  'folder.open',
  'changes.review',
  'branch.pick',
  'changes.show',
  'code.insert',
  'code.file',
  'code.terminal',
] as const
export type OptionalHostIntent = (typeof OPTIONAL_HOST_INTENTS)[number]

/**
 * The intents the core answers whose result only the host can show (a diff editor): a control
 * that posts one is drawn only when the host has the port that shows it.
 */
export const HOST_SHOWN_INTENTS = ['diff.open', 'changes.open'] as const
export type HostShownIntent = (typeof HOST_SHOWN_INTENTS)[number]

/** What a control may need the host for: an optional intent, or a result only it shows. */
export type HostAbility = OptionalHostIntent | HostShownIntent

/**
 * What the host does beyond the chat itself, as it said when it started: the optional intents it
 * answers and the results it can show, the kinds of context it can read into a prompt (read from
 * its own handlers, ports and readers, `@localix-code/runtime`, never written by hand beside
 * them), its commands' keys and what it asks of a drag.
 */
export interface HostView {
  readonly intents: readonly HostAbility[]
  readonly context: readonly ContextKind[]
  /** The keys of the host's own commands, by command, as it binds them; none when it has none. */
  readonly bindings: Readonly<Record<string, KeyBinding>>
  /** What to do for a drag the page cannot take (the editor wants Shift held); null for none. */
  readonly dropHint: string | null
  /** What it does about a problem with localixd: a button only for these is drawn. */
  readonly daemon: readonly Action[]
}

/** A command's keys, as the host binds them: elsewhere and on a Mac (`ctrl+cmd+k`). */
export interface KeyBinding {
  readonly key: string
  readonly mac: string
}

/** A project localixd keeps: a folder by its root (a repository's, or the folder opened). */
export interface ProjectRow {
  /** The root's absolute path. */
  readonly path: string
  /** The root's last segment. */
  readonly name: string
  readonly pinned: boolean
  /** When it was last opened, in milliseconds. */
  readonly openedAt: number
  /** Whether its root held `.git` when it was opened. */
  readonly repo: boolean
}

export interface ViewState {
  readonly host: HostView
  readonly connection: ConnectionView
  readonly draft: DraftView
  readonly sessions: readonly SessionRow[]
  readonly listing: Listing
  readonly open: Readonly<Record<SessionId, SessionView>>
  readonly limits: readonly PlanUsage[]
  readonly workspace: WorkspaceView
  readonly settings: SettingsView
  /**
   * The page's own marks (the welcome seen, every folder listed), kept by localixd like the
   * settings (`page.<flag>`, `prefs.ts`) so every client shows the same; null until the daemon
   * has answered, so nothing that waits on one shows before its answer.
   */
  readonly flags: PageFlags | null
  /**
   * Model values the person starred, in the order starred: localixd keeps them, so every client
   * of it shows one list (`_ai.localix/models/favorites`).
   */
  readonly favourites: readonly string[]
  /**
   * The projects the person opened on this machine, as localixd keeps them for every client
   * (`_ai.localix/projects/list`): the pinned first, then the last opened first.
   */
  readonly projects: readonly ProjectRow[]
  readonly agents: AgentsView
  /** The person's terminals on the daemon, and the one shown in place of the chat. */
  readonly terminals: TerminalsView
  /** What localixd says of itself (`_ai.localix/daemon/info`); null until it answered. */
  readonly machine: MachineView | null
  /** What the machine says of its system to any device (`_ai.localix/machine/info`). */
  readonly system: SystemView | null
  /** The machine's devices, read while a screen shows them (`_ai.localix/devices/list`). */
  readonly devices: DevicesView
  /** Its own log, while the localixd screen follows it. */
  readonly log: LogView
  /** The Localix Account signed in to localixd and its devices. */
  readonly account: LocalixAccountView
  /** The tasks of the projects a page follows, kept by localixd for every client (`tasks.ts`). */
  readonly tasks: TasksView
  /** The languages the computer can hear (`voice.ts`); null until it says, and on one that hears
   *  none. */
  readonly voice: VoiceView | null
}

/** What a webview shows: the list and a new chat, or one session. */
export type Route =
  | { readonly kind: 'home' }
  | { readonly kind: 'session'; readonly session: SessionId }
