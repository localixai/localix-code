/**
 * A place that starts a drag (`useDragSource`) and a place that takes one (`useDropTarget`),
 * the one way every row, tab and pane of the ui drags and drops. A target says what it would do
 * with what is coming (`move`, `copy`, `link`, or nothing) from the drag's kind, the drag under
 * way and ⌥; the pointer shows it (`dropEffect`) and the place marks itself (`over`). Lingering
 * over a place runs its `linger` once (a closed folder opens), by one timer for that moment.
 * Escape, a drop elsewhere, or leaving ends it. Nothing is taken while a dialog is up over the
 * place: what is under an overlay is out of reach. A finger drags the same way (`touch-drag.ts`).
 */
import type { DragEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { setDragChip } from './drag-chip.ts'
import { fingerPressing } from './touch-drag.ts'
import type { DragPayload } from './payload.ts'
import { dragEnded, dragKind, dragUnderWay, readDrag, writeDrag } from './payload.ts'

/** How long a drag lingers over a place before its `linger` runs. */
const LINGER_MS = 600

/** What a drop does, as the pointer shows it. */
export type DropEffect = 'move' | 'copy' | 'link'

/** What a target is told of a drag over it. */
export interface Coming {
  readonly kind: ReturnType<typeof dragKind>
  /** The drag under way when it started in this page; null from elsewhere. */
  readonly payload: DragPayload | null
  /** Files from the computer. */
  readonly files: boolean
  /** ⌥ is held: a copy is asked for. */
  readonly copy: boolean
}

export interface DropRule {
  readonly takes: (coming: Coming) => DropEffect | null
  readonly drop: (got: {
    readonly payload: DragPayload | null
    readonly files: readonly File[]
    /** It came from the computer: a folder alone brings the page no file, only this mark. */
    readonly computer: boolean
    readonly effect: DropEffect
    readonly at: { readonly x: number; readonly y: number }
  }) => void
  readonly linger?: () => void
}

/** What a drag starts with: its payload, and the chip's names (the first shown, the rest counted). */
export interface Started {
  readonly payload: DragPayload
  readonly names: readonly string[]
  readonly folder: boolean
}

/** A start of a drag with what `make` gives for the element it began on (none: no drag). */
export function useDragSource(make: (from: Element) => Started | null) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      // The web view's own drag from a finger's long press: the page's hold drags instead.
      if (event.nativeEvent.isTrusted && fingerPressing()) return event.preventDefault()
      const made = event.target instanceof Element ? make(event.target) : null
      if (made === null) return event.preventDefault()
      event.stopPropagation()
      writeDrag(event.dataTransfer, made.payload)
      event.dataTransfer.effectAllowed = 'all'
      setDragChip(event.dataTransfer, made.names, made.folder)
    },
    onDragEnd: () => dragEnded(),
  }
}

/**
 * Whether a dialog or a sheet is up over `place`: one open (not `inert`) that does not hold it.
 * The phone's drawer is such a layer while open, and its own folders still take a drop.
 */
const dialogOver = (place: Element): boolean =>
  typeof document !== 'undefined' &&
  [...document.querySelectorAll('[aria-modal="true"]:not([inert])')].some(
    (layer) => !layer.contains(place),
  )

function comingOf(event: DragEvent): Coming {
  const types = [...event.dataTransfer.types]
  return {
    kind: dragKind(types),
    payload: dragUnderWay(),
    files: types.includes('Files') && dragKind(types) === null,
    copy: event.altKey,
  }
}

export function useDropTarget(rule: DropRule) {
  const [over, setOver] = useState<DropEffect | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopLinger = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stopLinger, [])
  const leave = () => {
    stopLinger()
    setOver(null)
  }
  const judged = (event: DragEvent): DropEffect | null =>
    dialogOver(event.currentTarget) ? null : rule.takes(comingOf(event))
  return {
    over,
    props: {
      onDragEnter: (event: DragEvent) => {
        const effect = judged(event)
        if (effect === null) return
        event.preventDefault()
        event.stopPropagation()
        setOver(effect)
        if (rule.linger && timer.current === null) {
          timer.current = setTimeout(() => ((timer.current = null), rule.linger?.()), LINGER_MS)
        }
      },
      onDragOver: (event: DragEvent) => {
        const effect = judged(event)
        if (effect === null) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = effect
        if (over !== effect) setOver(effect)
      },
      onDragLeave: (event: DragEvent) => {
        if (over === null) return
        const into = event.relatedTarget
        if (into instanceof Node && event.currentTarget.contains(into)) return
        leave()
      },
      onDrop: (event: DragEvent) => {
        const effect = judged(event)
        leave()
        if (effect === null) return
        event.preventDefault()
        event.stopPropagation()
        const data = event.dataTransfer
        const payload = readDrag({ types: [...data.types], getData: (t) => data.getData(t) })
        dragEnded()
        rule.drop({
          payload,
          files: [...data.files],
          computer: [...data.types].includes('Files'),
          effect,
          at: { x: event.clientX, y: event.clientY },
        })
      },
    },
  }
}

/** Scrolls `list` while a drag nears its top or bottom edge, a step for each move over it. */
export function edgeScroll(event: DragEvent<HTMLElement>): void {
  const list = event.currentTarget
  const box = list.getBoundingClientRect()
  const edge = Math.min(32, box.height / 4)
  if (event.clientY < box.top + edge) list.scrollBy({ top: -12 })
  else if (event.clientY > box.bottom - edge) list.scrollBy({ top: 12 })
}
