/**
 * What every host of the core shares, whatever it runs in: the loop that steps the core and carries
 * out its effects one at a time, the table of those effects over the host's ports, and the
 * connection to localixd over the SDK on any transport the host opens (a process's stdio in the
 * editor, the window's pipe in the app, a loopback WebSocket from a page), and the `@` list's rows and their order from what the host
 * gives. Nothing here knows an editor, a window or a file system.
 */
export type { ChangedFile, EffectPorts } from './handlers.ts'
export { effectHandlers } from './handlers.ts'
export type { LinkDeps } from './link.ts'
export { DaemonLink, watched } from './link.ts'
export type { Log } from './log.ts'
export { consoleLog } from './console-log.ts'
export type { PageClient, PageClientDeps, PageParts } from './loopback/client.ts'
export { createPageClient } from './loopback/client.ts'
export type { DaemonDeps, DaemonPort } from './loopback/port.ts'
export { daemonPort } from './loopback/port.ts'
export type { Parsed, Settings, Typed } from './loopback/settings.ts'
export { keptSettings, parseSettings } from './loopback/settings.ts'
export type { Loopback, Net, SocketEnd, SocketEvents, TicketProblem } from './loopback/socket.ts'
export {
  connectDaemon,
  pageNet,
  TICKET_PROBLEMS,
  TicketError,
  ticketFor,
} from './loopback/socket.ts'
export { describeError, logFailure } from './log.ts'
export type { HostIntents, HostOwn, HostParts, IntentHandlers } from './intent-router.ts'
export {
  HOST_HANDLED,
  HOST_REQUIRED,
  hostAbilities,
  intentHandlers,
  routeIntent,
} from './intent-router.ts'
export type { ParsedLink } from './parse-link.ts'
export { parseLink } from './parse-link.ts'
export type { ChainPorts, PromptChain } from './prompt-chain.ts'
export { promptChain } from './prompt-chain.ts'
export type { ContextReaders } from './resolve-draft.ts'
export type { ChromeAccess, ChromeBrowser, ChromeParts } from './chrome/chrome-browser.ts'
export { chromeBrowser } from './chrome/chrome-browser.ts'
export { givenFiles } from './chrome/given-files.ts'
export { CHROME_TAB_PREFIX } from './window/chrome.ts'
export { linesLabel, readableContext, resolveDraft } from './resolve-draft.ts'
export type { PageLive, PageStatus, ReadPage } from './resolve-page.ts'
export type { Loop, LoopOptions } from './loop.ts'
export { createLoop } from './loop.ts'
export type { EffectHandlers } from './registry.ts'
export { runEffect } from './registry.ts'
export type { ContextSnapshot } from './mentions/context-rows.ts'
export { contextRows, fileRow, folderRow, foldersOf, terminalRow } from './mentions/context-rows.ts'
export type { Request } from './daemon-files.ts'
export { HostNotes } from './host-notes.ts'
export type { HostNoteHandlers } from './host-notes.ts'
export { daemonFiles, OutsideFolders, placeIn, standIn } from './daemon-files.ts'
export type { FileBytes, Place } from './daemon-files.ts'
export type { MentionLevel } from './mentions/daemon-level.ts'
export { mentionLevel } from './mentions/daemon-level.ts'
export type { DirEntry } from './mentions/dir-level.ts'
export { dirCrumbs, dirRows, joinPath } from './mentions/dir-level.ts'
export type { MentionCard } from './mentions/board-rows.ts'
export { boardCrumb, boardRow, cardRow } from './mentions/board-rows.ts'
export { cardReader, cardText } from './mentions/board-level.ts'
export type { MentionCommit, MentionRepo } from './mentions/git-rows.ts'
export { commitRow, commitsRow, gitMenuRows, repoName, repoRows } from './mentions/git-rows.ts'
export { ago, plural } from './mentions/labels.ts'
export {
  IGNORED_NAMES,
  MENTION_EXCLUDE,
  fuzzyMatches,
  mentionGlob,
} from './mentions/mention-glob.ts'
export { basename, dirname } from './mentions/paths.ts'
export { filterLevel, matchRank, rankSuggestions } from './mentions/rank-suggestions.ts'
export type { Scope } from './mentions/scope.ts'
export { encodeScope, parseScope } from './mentions/scope.ts'
export type { Entry as WindowEntry } from './window/listing.ts'
export { Listings } from './window/listing.ts'
export { gitWords, workspaceEntries } from './window/state.ts'
export type {
  WindowAct,
  WindowAnswer,
  WindowHost,
  WindowImage,
  WindowTab,
  WindowTool,
} from './window/tool.ts'
export { windowTool } from './window/tool.ts'
export type { DaemonWindowParts, WindowDocs } from './window/daemon-window.ts'
export type { WindowHands } from './window/hands.ts'
export { daemonWindow } from './window/daemon-window.ts'
export { lineOf, MOST_INPUT, textOf, typed, waitOf } from './window/input.ts'
export type { McpReply, ToolImage, Toolbox, ToolOutput } from './mcp/protocol.ts'
export { answer, respond, withWindow } from './mcp/protocol.ts'
export type { ToolInfo } from './mcp/tool-info.ts'
export { UPFRONT } from './mcp/tool-info.ts'
export { folderOf, insideRoot, NO_GIT, shownOf, statusOf, workspaceOf } from './workspace.ts'
export type { Folder } from './folders.ts'
export { chatFolders, commonFolder, folderBrowser, folderName, parentFolder } from './folders.ts'
export type { BranchChanges, ResourceProblem, TaskRead, TaskReader } from './task-reader.ts'
export { taskReader } from './task-reader.ts'
export type { ShowsDeps, WorkspaceAnswers } from './loopback/workspace-shows.ts'
export { projectPath, workspaceAnswers, workspacePorts } from './loopback/workspace-shows.ts'
export { daemonTerminal } from './loopback/terminal-reader.ts'
export type {
  FileEntry,
  FolderState,
  GitFile,
  GitStatus,
  ProjectChange,
  Shown,
  Workspace,
} from './workspace.ts'
export { pageActions, pageIntents, pageReaders } from './loopback/intents.ts'
export type { AttachAnswerDeps, PickedFile } from './loopback/attach-answers.ts'
export { attachAnswers } from './loopback/attach-answers.ts'
export { ATTACH_FOLDER, ATTACH_ROOT, MAX_FILE_BYTES, MAX_IMAGE_BYTES } from './loopback/attach.ts'
export type { PageActions, PageIntentDeps } from './loopback/intents.ts'
export { connectionsIn, defaultName } from './loopback/connections.ts'
export type {
  Connection,
  Connections,
  ConnectionsPlace,
  ConnectionsShelf,
  NewConnection,
  Shelf,
} from './loopback/connections.ts'
export { ProjectWatch } from './project-watch.ts'
export type { Git } from './git/actions.ts'
export { branchName, gitOf } from './git/actions.ts'
export type { ProjectGit } from './git/repos.ts'
export { projectGit } from './git/repos.ts'
