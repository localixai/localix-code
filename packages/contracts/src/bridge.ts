/**
 * The bridge between the host and a webview: what the host tells a page, and what a page asks
 * of the host (an intent). Both cross `postMessage`, so each side parses what it receives
 * (`decode-bridge.ts`, LS-TS-3) before acting on it.
 */
import type { AskId, HarnessId, ItemId, PromptKey, SessionId } from './brand.ts'
import type { ViewOp } from './ops.ts'
import type { CommandWords } from './own-agent.ts'
import type { SettingField } from './prefs.ts'
import type { Action, Route } from './state.ts'
import type { TerminalKey } from './terminal.ts'
import type {
  ActiveEditor,
  ContextRef,
  Crumb,
  DraftPart,
  FileIconTheme,
  Lines,
  LinkHit,
  Suggestion,
} from './context.ts'
import type { FieldValue } from './session.ts'
import type { PromptPart } from './transcript.ts'

export const HOST_MESSAGES = [
  'ops',
  'route',
  'mentions',
  'insert',
  'focus',
  'editor',
  'sight',
  'links',
  'icons',
  'launch',
  'picked',
  'show',
  'setup',
  'tips',
] as const
export type HostMessageType = (typeof HOST_MESSAGES)[number]

/**
 * A tip the host offers over the composer while it stands, said before the chat's own: its words
 * and the web page its one action opens (Localix Code for Chrome, when an agent's page found no
 * Chrome to open in).
 */
export interface HostTip {
  readonly id: string
  readonly text: string
  readonly label: string
  readonly url: string
}

export const SCREENS = ['history', 'agents', 'usage', 'daemon'] as const
/**
 * A layer a page opens over its chat when a host's action asks: the chat history, the agents,
 * the plan's usage (the phone's Settings opens the last two), and localixd itself, the one place
 * every host manages the daemon from.
 */
export type Screen = (typeof SCREENS)[number]

export type HostMessage =
  | { readonly type: 'ops'; readonly ops: readonly ViewOp[] }
  /** Open a layer over the chat (the view title's History action). */
  | { readonly type: 'show'; readonly screen: Screen }
  /** The host is installing or updating localixd: the step it is at; null when it is done. */
  | { readonly type: 'setup'; readonly step: string | null }
  /** Show this: a command opened a session here, or made a new one. */
  | { readonly type: 'route'; readonly route: Route }
  /**
   * The `@` rows for the query with this number, at the level `crumbs` leads to (the last crumb
   * is the level shown; empty at the top). `partial`: a slow source (the workspace's files, its
   * symbols, GitHub) did not answer in time, so the rows are what the fast ones gave.
   */
  | {
      readonly type: 'mentions'
      readonly query: number
      readonly results: readonly Suggestion[]
      readonly crumbs: readonly Crumb[]
      readonly partial: boolean
    }
  /** Put these into the composer: text where the caret is, refs and images as chips. */
  | { readonly type: 'insert'; readonly parts: readonly DraftPart[] }
  | { readonly type: 'focus' }
  /** The focused text editor changed, or its selection did; null when none is focused. */
  | { readonly type: 'editor'; readonly editor: ActiveEditor | null }
  /**
   * What the chat sits beside, other than a text editor, changed: the one thing the host offers as
   * implicit context when no editor is focused, as the chip it would attach. Each host fills it
   * with what it has: a browser's tab (`page`), the board's open card (`card`), the session's
   * terminal (`terminal`); null when there is nothing beside the chat.
   */
  | { readonly type: 'sight'; readonly sight: ContextRef | null }
  /** Which of the paths a page asked about (`links`) are files here, resolved against `base`. */
  | { readonly type: 'links'; readonly base: string | null; readonly hits: readonly LinkHit[] }
  /** The file icon theme, on `ready` and whenever the theme or the colour theme changes. */
  | { readonly type: 'icons'; readonly theme: FileIconTheme | null }
  /** The tips the host offers now, the whole list each time; none when it offers nothing. */
  | { readonly type: 'tips'; readonly tips: readonly HostTip[] }
  /**
   * How a new chat started by its first prompt went: `error` null when the session exists and
   * the prompt was sent (a `route` to it comes too), else why not; the page keeps the draft then.
   */
  | {
      readonly type: 'launch'
      readonly key: PromptKey
      readonly error: string | null
      /** The agent refused for want of a sign-in (ACP's `-32000`). */
      readonly signIn: boolean
    }
  /** The answer to a `pick` of a harness or a folder: what the person chose, null if nothing. */
  | { readonly type: 'picked'; readonly request: number; readonly value: string | null }

export const ANSWER_KINDS = ['option', 'form', 'accept', 'decline', 'cancel'] as const
export type AnswerKind = (typeof ANSWER_KINDS)[number]

/** The person's answer to an `Ask`: a permission option, a form's values, or a plain reply. */
export type Answer =
  | { readonly kind: 'option'; readonly option: string }
  | { readonly kind: 'form'; readonly values: Readonly<Record<string, FieldValue>> }
  | { readonly kind: 'accept' }
  | { readonly kind: 'decline' }
  | { readonly kind: 'cancel' }

export const PICK_WHATS = ['option', 'harness', 'folder', 'options'] as const
/** What a native pick chooses: one option, a new chat's harness or folder, or any option. */
export type PickWhat = (typeof PICK_WHATS)[number]

export const INTENTS = [
  'ready',
  'route',
  'session.new',
  'session.open',
  'session.delete',
  'session.rename',
  'session.pop',
  'chat.pop',
  'prompt',
  'cancel',
  'queue.remove',
  'queue.now',
  'queue.resume',
  'queue.merge',
  'prompt.retry',
  'answer',
  'option',
  'tool.cancel',
  'subagent.stop',
  'terminal.cancel',
  'diff.open',
  'changes.open',
  'change.undo',
  'file.open',
  'file.reveal',
  'ref.show',
  'image.open',
  'text.show',
  'history.older',
  'usage.refresh',
  'agents.catalog',
  'agents.status',
  'agent.add',
  'agent.define',
  'agent.remove',
  'agent.signin',
  'agent.signin.keys',
  'agent.signin.cancel',
  'agent.signout',
  'mentions',
  'links',
  'attach',
  'attach.file',
  'context.pick',
  'code.insert',
  'code.file',
  'code.terminal',
  'pick',
  'model.favorite',
  'project.pin',
  'project.forget',
  'setting',
  'flag',
  'daemon.restart',
  'daemon.log',
  'problems.fix',
  'changes.review',
  'branch.pick',
  'changes.show',
  'folder.open',
  'draft.option',
  'draft.folder',
  'daemon',
  'copy',
] as const
/**
 * A model of another harness picked in chat `from`, which can no longer move: the new chat starts
 * in that chat's folder with this value of the model option `option` alone.
 */
export interface StartModel {
  readonly from: SessionId
  readonly option: string
  readonly value: string
}

export type IntentType = (typeof INTENTS)[number]

export type Intent =
  /** The page is up: send it a snapshot and its route. */
  | { readonly type: 'ready' }
  /** The page now shows this; the host remembers it for the next time the page opens. */
  | { readonly type: 'route'; readonly route: Route }
  /**
   * Start a chat with the new chat's options (`ViewState.draft`), in `harness` when given, else the
   * draft's; with `prompt`, send it as the first one (answered by `launch`).
   */
  | {
      readonly type: 'session.new'
      readonly harness: HarnessId | null
      /** Absolute folder; null for the workspace's first. */
      readonly cwd: string | null
      readonly prompt: { readonly key: PromptKey; readonly parts: readonly DraftPart[] } | null
      /** A model of another harness picked in a started chat (`StartModel`); null: the draft's. */
      readonly model: StartModel | null
    }
  | { readonly type: 'session.open'; readonly id: SessionId }
  | { readonly type: 'session.delete'; readonly id: SessionId }
  | { readonly type: 'session.rename'; readonly id: SessionId; readonly title: string }
  /** Open this session in an editor tab of its own. */
  | { readonly type: 'session.pop'; readonly id: SessionId }
  /** Open the new chat (the home route) in an editor tab of its own. */
  | { readonly type: 'chat.pop' }
  /** Send this; the host turns the refs into content before the core sees it (`CoreIntent`). */
  | {
      readonly type: 'prompt'
      readonly session: SessionId
      readonly key: PromptKey
      readonly parts: readonly DraftPart[]
    }
  | { readonly type: 'cancel'; readonly session: SessionId }
  | { readonly type: 'queue.remove'; readonly session: SessionId; readonly key: PromptKey }
  /** Send this queued prompt next and now: the running turn is stopped for it. */
  | { readonly type: 'queue.now'; readonly session: SessionId; readonly key: PromptKey }
  /** Send the queue again after a stop held it. */
  | { readonly type: 'queue.resume'; readonly session: SessionId }
  /** Every queued prompt as one, in the first's place: the words in order, each part once. */
  | { readonly type: 'queue.merge'; readonly session: SessionId }
  /** The message the last notice holds, sent again under `key`, while no turn runs. */
  | { readonly type: 'prompt.retry'; readonly session: SessionId; readonly key: PromptKey }
  | {
      readonly type: 'answer'
      /** The chat the question is in; null for one a sign-in asks (`AgentsView.asking`). */
      readonly session: SessionId | null
      readonly ask: AskId
      readonly answer: Answer
    }
  | {
      readonly type: 'option'
      readonly session: SessionId
      readonly option: string
      readonly value: string | boolean
    }
  | { readonly type: 'tool.cancel'; readonly session: SessionId; readonly tool: ItemId }
  /** Stop a subagent that runs as its own session (`SubagentView.stop` is `session`). */
  | { readonly type: 'subagent.stop'; readonly session: SessionId; readonly subagent: string }
  /** Stop one background terminal alone (`terminal/cancel`); the turn and the rest go on. */
  | { readonly type: 'terminal.cancel'; readonly session: SessionId; readonly terminal: string }
  /**
   * Open one file's change in the editor's diff view: from before the first of these tool calls
   * to after the last (one call's change, or a whole turn's to that file).
   */
  | {
      readonly type: 'diff.open'
      readonly session: SessionId
      readonly tools: readonly ItemId[]
      readonly path: string
    }
  /** Open the changes of these tool calls (a turn's, or one) side by side in one diff editor. */
  | {
      readonly type: 'changes.open'
      readonly session: SessionId
      readonly tools: readonly ItemId[]
    }
  /**
   * Put one file back as it was before the first of these tool calls changed it (their patches
   * reversed, last first), as one edit the person can undo in the editor.
   */
  | {
      readonly type: 'change.undo'
      readonly session: SessionId
      readonly tools: readonly ItemId[]
      readonly path: string
    }
  /** Open a file, at these lines when given; `side`: beside the editor in focus. */
  | {
      readonly type: 'file.open'
      readonly path: string
      readonly lines: Lines | null
      readonly side: boolean
    }
  /** Show a file or folder in the explorer. */
  | { readonly type: 'file.reveal'; readonly path: string }
  /** Show what a chip points at where the editor keeps it: Problems, a terminal, Source Control. */
  | { readonly type: 'ref.show'; readonly ref: ContextRef }
  /** Open an image (base64, no `data:` prefix) in the editor's own preview. */
  | {
      readonly type: 'image.open'
      readonly mime: string
      readonly data: string
      readonly name: string | null
    }
  /** Open text read-only in a tab of its own: the context a sent message carried. */
  | { readonly type: 'text.show'; readonly title: string; readonly text: string }
  | { readonly type: 'history.older'; readonly session: SessionId }
  /** Read every harness's plan windows again now, not when the daemon next reads them. */
  | { readonly type: 'usage.refresh' }
  /** Fetch the ACP registry's list of agents for the agents panel (`ViewState.agents`). */
  | { readonly type: 'agents.catalog' }
  /** Ask each running agent whose sign-in is not known yet how it stands (`agents.signedIn`). */
  | { readonly type: 'agents.status' }
  /** Install one of the registry's agents as a harness; `force` installs it again. */
  | { readonly type: 'agent.add'; readonly id: HarnessId; readonly force: boolean }
  /** Add an agent the registry does not list by the command that starts it (`commandWords`). */
  | {
      readonly type: 'agent.define'
      readonly id: HarnessId
      readonly name: string
      readonly argv: CommandWords
    }
  /** Take away a harness added from the registry or by its command. */
  | { readonly type: 'agent.remove'; readonly id: HarnessId }
  /**
   * Sign a harness in by one of its ways (`HarnessView.signIn`): one the agent does itself is
   * asked of it; its own program (a `terminal` way) the daemon runs on a terminal of its own,
   * whose screen the view keeps (`AgentsView.terminal`).
   */
  | { readonly type: 'agent.signin'; readonly id: HarnessId; readonly method: string }
  /** What the person typed into the agent's sign-in program, in order. */
  | {
      readonly type: 'agent.signin.keys'
      readonly id: HarnessId
      readonly keys: readonly TerminalKey[]
    }
  /**
   * Stop a harness's sign-in that has not ended (a browser page closed, a key not given): its
   * `auth/login` is cancelled at the daemon and its questions answered as cancelled. The person
   * stopping it is no failure, so nothing is said.
   */
  | { readonly type: 'agent.signin.cancel'; readonly id: HarnessId }
  | { readonly type: 'agent.signout'; readonly id: HarnessId }
  /** The `@` rows for `text` at `scope` (null: the top); answered by `mentions`, same number. */
  | {
      readonly type: 'mentions'
      readonly query: number
      readonly text: string
      readonly scope: string | null
    }
  /** Which of these paths written in the transcript are files; `base` is the session's folder. */
  | {
      readonly type: 'links'
      readonly base: string | null
      readonly candidates: readonly string[]
    }
  /** Pick files or images from disk; they come back as `insert`. */
  | { readonly type: 'attach' }
  /**
   * A file dropped from the system, which brings no path into a webview: its bytes (base64) and
   * name, kept by the host as a file the agent can read and attached as a chip.
   */
  | { readonly type: 'attach.file'; readonly name: string; readonly data: string }
  /** The editor's own picker of context (files, symbols, problems, terminals, changes). */
  | { readonly type: 'context.pick' }
  /** A code block's text: at the caret of the editor in focus, into a new file, into a terminal. */
  | { readonly type: 'code.insert'; readonly text: string }
  | { readonly type: 'code.file'; readonly text: string; readonly language: string | null }
  | { readonly type: 'code.terminal'; readonly text: string }
  /**
   * Choose with the editor's own picker: an option of a session, or of the new chat when
   * `session` is null (the host sets it), or the harness or folder of a new chat (answered by
   * `picked` with the same request number).
   */
  | {
      readonly type: 'pick'
      readonly request: number
      readonly what: PickWhat
      readonly session: SessionId | null
      readonly option: string | null
    }
  /** Add the workspace's problems to the message with "Fix these problems." (host). */
  | { readonly type: 'problems.fix' }
  /** Add the workspace's changes to the message with "Review these changes." (host). */
  | { readonly type: 'changes.review' }
  /**
   * Switch the workspace's branch or start one, in the host's own picker (host); `at` is the
   * page's point the picker opens above (the branch chip's top left), where a host draws there.
   */
  | { readonly type: 'branch.pick'; readonly at: { readonly x: number; readonly y: number } }
  /** Show the workspace's changes in the host's own Git view (host). */
  | { readonly type: 'changes.show' }
  /** Open a folder in this window: a new chat needs one to start in (host). */
  | { readonly type: 'folder.open' }
  /** Star or unstar a model value; the host keeps the list in `localix.favoriteModels`. */
  | { readonly type: 'model.favorite'; readonly value: string; readonly on: boolean }
  /** Pin a project to the top of the list, or put it back among the rest (localixd keeps it). */
  | { readonly type: 'project.pin'; readonly path: string; readonly pinned: boolean }
  /** Take a project off the list (its folder stays as it is). */
  | { readonly type: 'project.forget'; readonly path: string }
  /** A setting changed in a page: kept by localixd for every client (`prefs.ts`). */
  | { readonly type: 'setting'; readonly field: SettingField; readonly value: unknown }
  /** A page flag set or cleared: kept by localixd for every client, as `page.<name>` (`prefs.ts`). */
  | { readonly type: 'flag'; readonly name: string; readonly on: boolean }
  /** localixd restarts itself (`_ai.localix/daemon/restart`); every client links again. */
  | { readonly type: 'daemon.restart' }
  /** The localixd screen starts or stops following the daemon's own log. */
  | { readonly type: 'daemon.log'; readonly on: boolean }
  /**
   * Choose an option of the new chat before it exists; a model of another harness makes that the
   * chat's harness (the daemon is asked for its options again).
   */
  | { readonly type: 'draft.option'; readonly option: string; readonly value: string | boolean }
  /** The page drafts a new chat in this folder of the workspace: its options are that folder's. */
  | { readonly type: 'draft.folder'; readonly cwd: string }
  | { readonly type: 'daemon'; readonly action: Action }
  | { readonly type: 'copy'; readonly text: string }

/** An intent as the core takes it: a prompt's refs already turned into content by the host. */
export type CoreIntent =
  | Exclude<Intent, { readonly type: 'prompt' | 'session.new' }>
  | {
      readonly type: 'prompt'
      readonly session: SessionId
      readonly key: PromptKey
      readonly parts: readonly PromptPart[]
    }
  | {
      readonly type: 'session.new'
      readonly harness: HarnessId | null
      readonly cwd: string | null
      readonly prompt: { readonly key: PromptKey; readonly parts: readonly PromptPart[] } | null
      readonly model: StartModel | null
    }
