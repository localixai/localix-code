/**
 * Bounded LRU pool of warm `MachineWindow` instances (cap 3 machines, 6 project contexts per
 * machine) enabling instant, zero-reload switching across machines and projects while keeping
 * memory and socket counts strictly bounded.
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

import { keepPlace, keptChat } from './kept-place.ts'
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
  activeFolder: string | null
  stopBinding: () => void
}

/** A browser RoutePort that invokes `onCrossSwitch` in-place instead of reloading the page. */
export const inPlaceRoutePort = (onCrossSwitch: () => void): RoutePort => ({
  ...PAGE_ROUTE_PORT,
  reload: onCrossSwitch,
})

export class WarmWindowPool {
  private readonly machines = new Map<string, WarmEntry>()
  private activeId: string | null = null

  /**
   * Acquires a warm `MachineWindow` for `at.id` and switches it in-place to `at.folder` (reusing
   * cached project docs/layout/readers when available). Creates once on cold miss and evicts the
   * oldest inactive machine when the pool exceeds `MAX_WARM_MACHINES`.
   */
  acquire(args: {
    readonly at: WindowAt
    readonly route: { readonly first: WindowRoute; readonly named: boolean }
    readonly port: RoutePort
    readonly windowName: string | null
    readonly create: () => MachineWindow
  }): MachineWindow {
    const { at, route, port, windowName, create } = args
    if (this.activeId !== null && this.activeId !== at.id) {
      this.machines.get(this.activeId)?.stopBinding()
    }
    const existing = this.machines.get(at.id)
    if (!existing) return this.mountCold(at, create)
    this.machines.delete(at.id)
    this.machines.set(at.id, existing)
    this.activeId = at.id
    existing.stopBinding()
    return this.switchWarm(existing, { at, route, port, windowName })
  }

  private mountCold(at: WindowAt, create: () => MachineWindow): MachineWindow {
    const base = create()
    const projectKey = at.closed ? '' : at.folder
    const projects = new Map<string, ProjectContext>([
      [projectKey, { docs: base.docs, layout: base.layout, readers: base.readers }],
    ])
    this.machines.set(at.id, {
      base,
      projects,
      activeFolder: at.closed ? null : at.folder,
      stopBinding: () => base.pause?.(),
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
    if (existing.activeFolder !== targetFolder) {
      existing.base.host.setFolder(targetFolder)
      existing.activeFolder = targetFolder
    }
    const project = this.projectOf(existing, at, targetFolder ?? '', windowName)
    const side = project.layout.get().side
    keepPlace(localStorage, {
      machine: at.name,
      project: at.closed ? null : (at.folder.split(/[\\/]/).findLast(Boolean) ?? at.folder),
      ...(side === undefined ? {} : { side }),
    })
    const chatKey = keyed(`${at.kept}.route.${at.folder}`, windowName)
    const kept = keptChat(localStorage, chatKey)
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
    return {
      ...existing.base,
      docs: project.docs,
      layout: project.layout,
      readers: project.readers,
    }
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
    const docsKey = at.closed ? `${at.kept}.docs` : `${at.kept}.docs.${at.folder}`
    const made: ProjectContext = {
      docs: createDocsStore(localStorage, keyed(docsKey, windowName), warn),
      layout: createLayoutStore(localStorage, keyed(`${at.kept}.layout.${at.folder}`, windowName)),
      readers: workspaceOf(existing.base.host.request, at.folder, existing.base.host.project),
    }
    existing.projects.set(projectKey, made)
    while (existing.projects.size > MAX_WARM_PROJECTS) {
      const oldest = existing.projects.keys().next().value
      if (oldest === undefined || oldest === projectKey) break
      existing.projects.delete(oldest)
    }
    return made
  }

  private evictOverflow(keepId: string): void {
    while (this.machines.size > MAX_WARM_MACHINES) {
      const oldestKey = this.machines.keys().next().value
      if (oldestKey === undefined || oldestKey === keepId) break
      const evicted = this.machines.get(oldestKey)
      this.machines.delete(oldestKey)
      if (evicted) {
        evicted.stopBinding()
        evicted.base.dispose()
        void evicted.base.host.close().catch(() => undefined)
      }
    }
  }
}
