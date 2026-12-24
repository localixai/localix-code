/**
 * Every layer a phone's Back takes off, from the top (TERM-150): the workspace's own layers (the
 * drawer, a page of places over it) and, over them, each sheet or dialog of the ui as it opens
 * (`Slots.useLayer`: the account's menu, a document's sheet, a question). Each is one step of the
 * tab's history (`phone-back.ts`), so Back shuts the topmost first, as Escape does. A sheet never
 * outlives the layer it was opened over: the drawer shut any other way takes the sheets opened
 * over it with it, so nothing of the drawer (its Sign Out) is left standing over the chat.
 * Elsewhere than a phone the ui's layers are not steps of the history and nothing is kept here.
 */
import type { RefObject } from 'react'
import { useEffect, useId, useRef, useState } from 'react'

import { useBackLayer } from '../lib/back-steps.ts'
import type { BackLayer } from './phone-back.ts'
import { usePhoneBack } from './phone-back.ts'

/** A sheet of the ui open on a phone: how it shuts, and how many of the workspace's layers were
 *  open under it when it opened. */
interface Sheet {
  readonly id: string
  readonly close: () => void
  readonly over: number
}

/** The hook a sheet calls on every render (`Slots.useLayer`). */
type UseLayer = (open: boolean, close: () => void) => void

type Keep = (change: (sheets: readonly Sheet[]) => readonly Sheet[]) => void

/** The hook the sheets of one window call: each open one kept while it is open, on a phone. */
function layerHook(keep: Keep, under: RefObject<number>, phone: RefObject<boolean>): UseLayer {
  return function useLayer(open, close) {
    const id = useId()
    const latest = useRef(close)
    latest.current = close
    useEffect(() => {
      if (!open || !phone.current) return undefined
      const sheet = { id, close: () => latest.current(), over: under.current }
      keep((now) => [...now, sheet])
      return () => keep((now) => now.filter((one) => one.id !== id))
    }, [open, id])
  }
}

/** Keeps the tab's history as deep as the open layers, the sheets over `under`; gives the hook
 *  the window's sheets and dialogs report themselves through. */
export function usePhoneLayers(phone: boolean, under: readonly BackLayer[]): UseLayer {
  const [sheets, keep] = useState<readonly Sheet[]>([])
  const open = under.filter((layer) => layer.open).length
  const depth = useRef(open)
  depth.current = open
  const onPhone = useRef(phone)
  onPhone.current = phone
  const [useLayer] = useState(() => layerHook(keep, depth, onPhone))
  // A layer under a sheet shut by other means than Back: the sheets over it go with it, their
  // steps given back with its own in one go.
  const outlived = sheets.filter((sheet) => sheet.over > open)
  const kept = sheets.filter((sheet) => sheet.over <= open)
  useBackLayer(sheets.length > 0)
  usePhoneBack(phone, [...under, ...kept.map((sheet) => ({ open: true, close: sheet.close }))])
  useEffect(() => {
    for (const sheet of outlived) sheet.close()
  })
  return useLayer
}
