/**
 * Bounded LRU pool of warm `MachineWindow` instances (cap 3 machines, 6 project contexts per
 * machine) enabling instant, zero-reload switching across machines and projects while keeping
 * memory and socket counts strictly bounded. What the person typed in a file and did not save is
 * no part of what is let go: each project's files port, which its drafts live by, is kept apart
 * (`kept-files.ts`).
 */
import type { WindowRoute } from '@localix-code/contracts'
import { consoleLog, workspaceOf } from '@localix-code/runtime'
import type { DocsStore, LayoutStore, RoutePort } from '@localix-code/ui'
import {
  createDocsStore,
  createLayoutStore,
  followWindowTitle,
  PAGE_ROUTE_PORT,
} from '@localix-code/ui'

import { KeptFiles } from './kept-files.ts'
import { keepChat, keepDrafts, keepPlace, keptChat, keptDrafts } from './kept-place.ts'
import type { Hub } from './machines.ts'
import type { MachineWindow, WindowAt } from './machine-window.ts'
import { keyed } from './window-place.ts'
import { openWindowRoute } from './window-route.ts'

const MAX_WARM_MACHINES = 3
const MAX_WARM_PROJECTS = 6

const warn = (text: string) => consoleLog.warn(text)

interface ProjectContext {
  readonly docs: DocsStore
  readonly layout: LayoutStore
  readonly readers: ReturnType<typeof workspaceOf>
}

interface WarmEntry {
  readonly base: MachineWindow
  readonly projects: Map<string, ProjectContext>
  current: MachineWindow
  activeFolder: string | null
  bound: boolean
  stopBinding: () => void
  hub?: Hub | undefined
}

/** A browser RoutePort that invokes `onCrossSwitch` in-place instead of reloading the page. */
export const inPlaceRoutePort = (onCrossSwitch: () => void): RoutePort => ({
  ...PAGE_ROUTE_PORT,
  reload: onCrossSwitch,
})

export class WarmWindowPool {
  private readonly machines = new Map<string, WarmEntry>()
  private readonly files = new KeptFiles()
  private activeId: string | null = null

  /**
   * Acquires a warm `MachineWindow` for `at.id` and switches it in-place to `at.folder` (reusing
   * cached project docs/layout/readers when available). Idempotent across React re-renders while
   * `(at.id, at.folder)` is unchanged so active session navigation is never clobbered.
   */
  acquire(args: {
    readonly at: WindowAt
    readonly route: { readonly first: WindowRoute; readonly named: boolean }
    readonly port: RoutePort
    readonly windowName: string | null
    readonly hub?: Hub | undefined
    readonly create: () => MachineWindow
  }): MachineWindow {
    const { at, route, port, windowName, hub, create } = args
    const targetFolder = at.closed ? null : at.folder
    if (this.activeId !== null && this.activeId !== at.id) {
      const previous = this.machines.get(this.activeId)
      if (previous) {
        previous.stopBinding()
        previous.bound = false
      }
    }
    const existing = this.machines.get(at.id)
    if (!existing) return this.mountCold(at, hub, create)
    existing.hub = hub
    hub?.machines.touch(hub.scope, at.id)
    if (this.activeId === at.id && existing.activeFolder === targetFolder && existing.bound) {
      return existing.current
    }
    this.machines.delete(at.id)
    this.machines.set(at.id, existing)
    this.activeId = at.id
    existing.stopBinding()
    existing.bound = false
    return this.switchWarm(existing, { at, route, port, windowName })
  }

  /**
   * A window of `id` to read without turning the page to it (another computer's projects in the
   * sheet of where the person works): the one held, or one `create` makes (a quiet window,
   * `MachineWindowDeps.quiet`), held unbound until `acquire` turns to it. The window in use is
   * never let go for it.
   */
  peek(id: string, hub: Hub | undefined, create: () => MachineWindow): MachineWindow {
    const existing = this.machines.get(id)
    if (existing) return existing.current
    const base = this.made(id, '', create)
    this.machines.set(id, {
      base,
      projects: new Map([['', { docs: base.docs, layout: base.layout, readers: base.readers }]]),
      current: base,
      activeFolder: null,
      bound: false,
      stopBinding: () => base.pause(),
      hub,
    })
    this.evictOverflow(this.activeId ?? id, id)
    return base
  }

  /** A new window of `id`, its `project`'s files the port kept for them. */
  private made(id: string, project: string, create: () => MachineWindow): MachineWindow {
    const base = create()
    const made = { ...base, readers: this.files.of(id, project, base.readers) }
    base.setProject(made)
    return made
  }

  private mountCold(
    at: WindowAt,
    hub: Hub | undefined,
    create: () => MachineWindow,
  ): MachineWindow {
    const projectKey = at.closed ? '' : at.folder
    const base = this.made(at.id, projectKey, create)
    const projects = new Map<string, ProjectContext>([
      [projectKey, { docs: base.docs, layout: base.layout, readers: base.readers }],
    ])
    this.machines.set(at.id, {
      base,
      projects,
      current: base,
      activeFolder: at.closed ? null : at.folder,
      bound: true,
      stopBinding: () => base.pause(),
      hub,
    })
    this.activeId = at.id
    this.evictOverflow(at.id)
    return base
  }

  private switchWarm(
    existing: WarmEntry,
    args: {
      readonly at: WindowAt
      readonly route: { readonly first: WindowRoute; readonly named: boolean }
      readonly port: RoutePort
      readonly windowName: string | null
    },
  ): MachineWindow {
    const { at, route, port, windowName } = args
    const targetFolder = at.closed ? null : at.folder
    const folderChanged = existing.activeFolder !== targetFolder
    if (folderChanged) {
      existing.base.host.setFolder(targetFolder)
      existing.activeFolder = targetFolder
    }
    const project = this.projectOf(existing, at, targetFolder ?? '', windowName)
    existing.base.setProject(project)
    const side = project.layout.get().side
    keepPlace(localStorage, {
      machine: at.name,
      project: at.closed ? null : (at.folder.split(/[\\/]/).findLast(Boolean) ?? at.folder),
      ...(side === undefined ? {} : { side }),
    })
    const chatKey = keyed(`${at.kept}.route.${at.folder}`, windowName)
    const draftsKey = keyed(`${at.kept}.drafts.${at.folder}`, windowName)
    const kept = keptChat(localStorage, chatKey)
    if (folderChanged) {
      existing.base.store.rebindSaved?.({
        drafts: keptDrafts(localStorage, draftsKey),
        save: (saved) => {
          keepChat(localStorage, chatKey, saved.route)
          keepDrafts(localStorage, draftsKey, saved.drafts)
        },
      })
    }
    const stopTitle = followWindowTitle(existing.base.store, targetFolder, at.name)
    const stopRoute = openWindowRoute({
      first: route.first,
      named: route.named,
      port,
      store: existing.base.store,
      carried: null,
      kept,
    })
    existing.stopBinding = () => {
      stopTitle()
      stopRoute()
    }
    existing.bound = true
    existing.current = {
      ...existing.base,
      docs: project.docs,
      layout: project.layout,
      readers: project.readers,
    }
    return existing.current
  }

  private projectOf(
    existing: WarmEntry,
    at: WindowAt,
    projectKey: string,
    windowName: string | null,
  ): ProjectContext {
    const warm = existing.projects.get(projectKey)
    if (warm) {
      existing.projects.delete(projectKey)
      existing.projects.set(projectKey, warm)
      return warm
    }
    const { host } = existing.base
    const docsKey = at.closed ? `${at.kept}.docs` : `${at.kept}.docs.${at.folder}`
    const made: ProjectContext = {
      docs: createDocsStore(localStorage, keyed(docsKey, windowName), warn),
      layout: createLayoutStore(localStorage, keyed(`${at.kept}.layout.${at.folder}`, windowName)),
      readers: this.files.of(
        at.id,
        projectKey,
        workspaceOf(host.request, at.folder, host.project, host.reads),
      ),
    }
    existing.projects.set(projectKey, made)
    while (existing.projects.size > MAX_WARM_PROJECTS) {
      const oldest = existing.projects.keys().next().value
      if (oldest === undefined || oldest === projectKey) break
      existing.projects.delete(oldest)
    }
    return made
  }

  /** Releases every pooled window and its host when the mounting React tree unmounts. */
  dispose(): void {
    for (const [id, entry] of this.machines) this.letGo(id, entry)
    this.machines.clear()
    this.files.clear()
    this.activeId = null
  }

  private evictOverflow(...keep: readonly string[]): void {
    while (this.machines.size > MAX_WARM_MACHINES) {
      const oldestKey = [...this.machines.keys()].find((key) => !keep.includes(key))
      if (oldestKey === undefined) break
      const evicted = this.machines.get(oldestKey)
      this.machines.delete(oldestKey)
      this.files.away(oldestKey)
      if (evicted) this.letGo(oldestKey, evicted)
    }
  }

  /** Ends the window of `id` and its connection. */
  private letGo(id: string, entry: WarmEntry): void {
    entry.stopBinding()
    entry.bound = false
    entry.base.dispose()
    if (entry.hub) entry.hub.machines.evict(entry.hub.scope, id)
    else void entry.base.host.close().catch(() => undefined)
  }
}
