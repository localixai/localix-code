/** A project's workspace for a page: the side, the work session's documents, the chat beside. */
export { Workspace } from './workspace.tsx'
export { sessionOf } from './route.ts'
export type { WorkspaceProps } from './workspace.tsx'
export { createDocsStore, useWorkDocs } from './docs-store.ts'
export type { DocsStore, Keeping } from './docs-store.ts'
export { createLayoutStore } from './layout-store.ts'
export type { Layout, LayoutStore } from './layout-store.ts'
export {
  closed,
  docKey,
  frontOf,
  fronted,
  NO_DOCS,
  opened,
  sessionsOf,
  withTerminals,
} from './docs.ts'
export type { Doc, WorkDocs } from './docs.ts'
export { NO_REPOSITORY, useGitStatus, useProjectTick } from './readers.ts'
export type { GitStatusView, ProjectChange, WorkspaceReaders } from './readers.ts'
export { SIDE_VIEWS } from './side.tsx'
export type { SideView } from './side.tsx'
export { createWorkspaceAsks } from './asks.ts'
export type { WorkspaceAsks } from './asks.ts'
