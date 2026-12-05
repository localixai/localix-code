/**
 * The open layers (sheets, drawers, dialogs) in the order they opened; Back closes the top one.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/layer-store.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { useEffect, useEffectEvent, useId } from 'react'
import { readInput } from '../layout/index.ts'
import { defineStore } from '../lib/store/index.ts'

/**
 * One open layer: a sheet, a drawer, a dialog, a full-screen preview, or a question waiting for
 * an answer. The stack is the order they opened in; the last is on top (docs/UI_PRIMITIVES.md,
 * "Layers").
 */
interface Layer {
  readonly id: string
  /** Closes the layer the way its own close button would. */
  readonly close: () => void
  /**
   * Whether a step to another place closes it. A sheet does; a question card does not, since
   * leaving a session must never answer for the person.
   */
  readonly closesOnStep: boolean
  /** Closed, its surface still leaving: it keeps its depth and nothing closes it again. */
  readonly leaving: boolean
}

interface LayerState {
  readonly layers: readonly Layer[]
}

const layerStore = defineStore<LayerState>({
  name: 'layers',
  scope: 'app',
  state: () => ({ layers: [] }),
})

/** A layer opens on top; layers that already left make room (their motion is over by now). */
function addLayer(layer: Layer): void {
  layerStore.setState(({ layers }) => ({
    layers: [...layers.filter((other) => !other.leaving && other.id !== layer.id), layer],
  }))
}

function leaveLayer(id: string): void {
  layerStore.setState(({ layers }) => ({
    layers: layers.map((layer) => (layer.id === id ? { ...layer, leaving: true } : layer)),
  }))
}

function removeLayer(id: string): void {
  layerStore.setState(({ layers }) => ({ layers: layers.filter((layer) => layer.id !== id) }))
}

/**
 * Closes the newest open layer as its own close would; false when none is open. The phone's
 * Back key reaches the page through the app's window rather than the browser's close request.
 */
export function closeTopLayer(): boolean {
  const open = layerStore.getState().layers.filter((layer) => !layer.leaving)
  const top = open.at(-1)
  if (!top) return false
  top.close()
  return true
}

/** The browser's close request (`CloseWatcher`): Android's Back gesture and button reach it. */
interface CloseWatcherLike {
  addEventListener(type: 'close', listener: () => void): void
  destroy(): void
}

/**
 * A close watcher for a layer, on a finger's device where the browser has one (Chromium). Each
 * open layer holds its own, so Back closes the newest first and one layer at a time, and no
 * history entry is made (S-U2). Elsewhere: none (iOS has no Back button, and on a desktop the
 * watcher would also take Escape from a menu open inside the layer, which Radix already closes).
 */
function watchBack(close: () => void): CloseWatcherLike | null {
  const Watcher = (globalThis as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher
  if (!Watcher || !readInput().coarse) return null
  const watcher = new Watcher()
  watcher.addEventListener('close', close)
  return watcher
}

/** Where a layer's parts stand within its depth: the scrim one step below the surface. */
const PART_STEP = { scrim: 0, surface: 1 } as const

/**
 * The z-index of a layer's part at `depth`: one above the modal step per layer opened before it,
 * so a sheet opened from a sheet covers its parent whatever their order in the document.
 */
export function layerZ(depth: number, part: keyof typeof PART_STEP): string {
  return `calc(var(--z-modal) + ${depth * 2 + PART_STEP[part]})`
}

/**
 * Keeps a layer on the stack while `open`, and returns its depth (0 for the first one open). A
 * closed layer keeps its depth until it unmounts or the next layer opens, so its closing motion
 * keeps its place. Back
 * (Android) closes the top layer through `close`; a step to another place closes it unless
 * `closesOnStep` is false (the shell, `use-shell-controller.ts`).
 */
export function useLayer({
  open,
  close,
  closesOnStep = true,
}: {
  open: boolean
  close: () => void
  closesOnStep?: boolean
}): number {
  const id = useId()
  const onClose = useEffectEvent(close)
  const index = layerStore((state) => state.layers.findIndex((layer) => layer.id === id))
  useEffect(() => () => removeLayer(id), [id])
  useEffect(() => {
    if (!open) return undefined
    const request = (): void => onClose()
    addLayer({ id, close: request, closesOnStep, leaving: false })
    const watcher = watchBack(request)
    return () => {
      watcher?.destroy()
      leaveLayer(id)
    }
  }, [open, id, closesOnStep])
  return Math.max(index, 0)
}
