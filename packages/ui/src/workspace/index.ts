/** A project's workspace for a page: the side, the work session's documents, the chat beside. */
export { Workspace } from './workspace.tsx'
export { WindowSkeleton } from './window-skeleton.tsx'
export type { KeptPlace } from './window-skeleton.tsx'
export { FolderPicker } from './folder-picker.tsx'
export type { FolderWalkProps } from './folder-picker.tsx'
export type { WalkFolder } from './folder-steps.tsx'
export type { FolderWay } from './crumbs-props.ts'
export { sessionOf } from './route.ts'
export type { WorkspaceProps } from './workspace.tsx'
export { createDocsStore, useWorkDocs } from './docs-store.ts'
export type { DocsStore, Keeping } from './docs-store.ts'
export { docsWindow } from './docs-window.ts'
export { createLayoutStore } from './layout-store.ts'
export type { Layout, LayoutStore } from './layout-store.ts'
export {
  closed,
  docKey,
  frontOf,
  fronted,
  NO_DOCS,
  opened,
  pageOf,
  sessionsOf,
  withTerminals,
} from './docs.ts'
export type { Doc, WorkDocs } from './docs.ts'
export { carryOf } from './tear-out.ts'
export type { Carry } from './tear-out.ts'
export { NO_REPOSITORY, useGitStatus, useProjectTick } from './readers.ts'
export type { GitStatusView, ProjectChange, WorkspaceReaders } from './readers.ts'
export { SIDE_VIEWS } from './side.tsx'
export { usePageSelector } from './snapshot.ts'
export type { SideView } from './side.tsx'
export { createWorkspaceAsks } from './asks.ts'
export type { WorkspaceAsks } from './asks.ts'
export {
  followRoute,
  goAcross,
  goTo,
  PAGE_ROUTE_PORT,
  routeNow,
  routeStart,
  startRoute,
  stopRoute,
} from './window-router.ts'
export type { RoutePort } from './window-router.ts'
