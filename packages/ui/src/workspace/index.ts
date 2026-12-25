/** A project's workspace for a page: the side, the work session's documents, the chat beside. */
export { Workspace } from './workspace.tsx'
export { WindowSkeleton } from './window-skeleton.tsx'
export type { KeptPlace } from './window-skeleton.tsx'
export { ProjectChoice } from './project-choice.tsx'
export { FolderPicker } from './folder-picker.tsx'
export type { FolderWay } from './crumbs-props.ts'
export { sessionOf } from './route.ts'
export { createDocsStore } from './docs-store.ts'
export type { DocsStore, Keeping } from './docs-store.ts'
export { docsWindow } from './docs-window.ts'
export { createLayoutStore } from './layout-store.ts'
export type { Layout, LayoutStore } from './layout-store.ts'
export { closed, docKey, NO_DOCS, opened, pageAt, pageOf } from './docs.ts'
export type { Doc, WorkDocs } from './docs.ts'
export { carryOf } from './tear-out.ts'
export type { Carry } from './tear-out.ts'
export type { ProjectChange } from '../files/project-moves.ts'
export type { WorkspaceReaders } from './readers.ts'
export { usePageSelector } from './snapshot.ts'
export { useWorkspaceKeys } from './use-workspace-keys.ts'
export type { SideView } from './side-views.ts'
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
