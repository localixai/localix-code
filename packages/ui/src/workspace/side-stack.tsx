/**
 * The side's stack (TERM-121): the side is one frame, the same width, edge and place, whose
 * content is a stack of layers. At its root the project's own views (Sessions, Files, Git, in
 * `side.tsx`); a part of the app pushes a layer of its own over them, which draws its head in the
 * side's head (Back, with its title), its list in the side, and its page in the window's main
 * place, where the panes were. Back or Escape takes it off and the side and the panes are as they
 * were: the panes are never taken away under it (only hidden), so a chat, a terminal and their
 * scroll stay. The title bar and the foot never move. Settings is the first layer; another part
 * (a chat's own) is one more entry of `LAYERS`. Where the side does not stand beside the panes
 * (a phone, a narrow window), the layer's main place holds its list too.
 */
import type { ReactNode, RefObject } from 'react'
import { motion } from 'motion/react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { IconButton } from '../controls/button.tsx'
import { askSettingsFor } from '../home/settings-at.ts'
import { chatOf } from './route.ts'
import { followRoute, goUp, routeHeld, routeNow } from './window-router.ts'
import { SettingsNav, SettingsPage, SettingsSectionPage } from '../home/settings-page.tsx'
import { Icon } from '../icons/icon.tsx'
import { offerCaret } from '../lib/caret.ts'
import { MOTION } from '../motion/transitions.ts'
import type { PageStore } from '../page/store.ts'
import type { AppPage } from '../slots.tsx'
import { usePageSnapshot } from './snapshot.ts'
import { SideHead } from './window.tsx'

const SIDE_LAYERS = ['settings'] as const
export type SideLayer = (typeof SIDE_LAYERS)[number]

/** The layer on top, as the window's route says: Settings where it names Settings. */
const topOf = (): SideLayer | null => (routeNow().settings === null ? null : 'settings')
let shownLayer = topOf()
/** The stack's last change: a layer put on, or taken off (the side's own views then come back in
 *  from the left, as a page of a stack does). */
let moved: 'on' | 'off' | null = null
/** How many times a layer was asked for, the one on top again included: each ask makes room. */
let asks = 0
const listeners = new Set<() => void>()

function tell(): void {
  for (const listener of listeners) listener()
}

followRoute(() => {
  const next = topOf()
  if (next === shownLayer) return
  moved = next === null ? 'off' : 'on'
  shownLayer = next
  tell()
})

/** Puts `layer` on top of the side, where its own way in leaves it; one on top makes room again. */
export function pushSide(layer: SideLayer): void {
  asks += 1
  if (shownLayer !== layer) askSettingsFor('settings')
  tell()
}

/** Takes the top layer off: the one under it, or the side's own views, show again. */
export function popSide(): void {
  const now = routeNow()
  if (now.settings !== null) goUp({ ...now, settings: null })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The layer on top of the side, or null for the side's own views. */
export function useSideTop(): SideLayer | null {
  return useSyncExternalStore(
    subscribe,
    () => shownLayer,
    () => null,
  )
}

/** Whether the stack's last change took a layer off: what shows now comes back in. */
export function useSideMovedOff(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => moved === 'off',
    () => false,
  )
}

/** How a layer's side comes in (from the right, over the views it stands on) and how the views
 *  come back as it goes (from the left); both fade, and under Reduce Motion only fade. */
export const SIDE_IN = {
  layer: { opacity: 0, x: 12 },
  views: { opacity: 0, x: -12 },
  shown: { opacity: 1, x: 0 },
} as const

/** Settings as the side's layer, on the section a way in (`page`) leads to. */
export function openSettings(page: AppPage): void {
  asks += 1
  askSettingsFor(page)
  tell()
}

/** What a layer draws: its title (Back's word), its list in the side, its page in the main place. */
interface LayerParts {
  readonly title: string
  readonly Side: () => ReactNode
  readonly Main: (props: { readonly store: PageStore; readonly nav: boolean }) => ReactNode
}

function SettingsMain(props: { readonly store: PageStore; readonly nav: boolean }) {
  const { view } = usePageSnapshot(props.store)
  return props.nav ? (
    <SettingsPage state={view} close={popSide} />
  ) : (
    <SettingsSectionPage state={view} />
  )
}

const LAYERS: { readonly [L in SideLayer]: LayerParts } = {
  settings: { title: 'Settings', Side: () => <SettingsNav />, Main: SettingsMain },
}

/** The side while a layer is on top: Back with the layer's title where the views were, its list. */
export function LayerSide(props: { readonly layer: SideLayer; readonly fold: () => void }) {
  const { title, Side } = LAYERS[props.layer]
  return (
    <motion.aside
      className="lx-work-side"
      aria-label={title}
      initial={SIDE_IN.layer}
      animate={SIDE_IN.shown}
      transition={MOTION.item}
    >
      <SideHead
        views={
          <button type="button" className="lx-side-back" onClick={popSide}>
            <Icon name="back" />
            <span>{title}</span>
          </button>
        }
        fold={<IconButton icon="sidebar" label="Hide the sidebar" onClick={props.fold} />}
      />
      <div className="lx-side-content">
        <Side />
      </div>
    </motion.aside>
  )
}

/** A chat the window is told to show (⌘P, a link) takes the layer off. */
function useLeaving(top: SideLayer | null, store: PageStore) {
  const { route } = usePageSnapshot(store)
  const was = useRef(route)
  useEffect(() => {
    // A chat the address itself named (Back, Forward) comes with the place it stands in.
    const named = routeHeld() && chatOf(route) === routeNow().chat
    if (was.current !== route && top !== null && !named) popSide()
    was.current = route
  }, [route, top])
}

/** Whether nothing on the page has the keys. */
const keysFree = (): boolean =>
  document.activeElement === null || document.activeElement === document.body

/** The keys go back to what opened the layer, and to the chat's field where that is gone (a card
 *  that shut behind it) or is itself out of sight; what took them meanwhile keeps them. */
function giveKeysBack(opener: Element | null): void {
  if (!keysFree()) return
  if (opener instanceof HTMLElement) opener.focus({ preventScroll: true })
  if (keysFree()) offerCaret(document.querySelector<HTMLElement>('.lx-composer-input'))
}

/** The keys are the layer's while it stands. Escape takes it off, but a field's own (its text
 *  cleared first) or a dialog's. */
function useLayerKeys(box: RefObject<HTMLDivElement | null>) {
  // Read as it is drawn, before what opened it may leave the page.
  const [opener] = useState(() => document.activeElement)
  useEffect(() => {
    box.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const field = event.target instanceof HTMLInputElement ? event.target : null
      if (!field?.value) popSide()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      giveKeysBack(opener)
    }
  }, [box, opener])
}

function LayerPage(props: { readonly children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useLayerKeys(box)
  return (
    <div ref={box} className="lx-layer-main" tabIndex={-1}>
      {props.children}
    </div>
  )
}

/** The main place while a layer is on top (the panes hidden beside it); `nav`: the side is not
 *  beside it, so the page holds the layer's list too. */
export function LayerMain(props: {
  readonly layer: SideLayer | null
  readonly store: PageStore
  readonly nav: boolean
}) {
  useLeaving(props.layer, props.store)
  if (props.layer === null) return null
  const { Main } = LAYERS[props.layer]
  return (
    <LayerPage key={props.layer}>
      <Main store={props.store} nav={props.nav} />
    </LayerPage>
  )
}

/**
 * What a layer pushed while `when` holds makes room for: beside the panes the folded side unfolds,
 * since the layer's list lives in it; on a phone the drawer shuts, since the layer's page is in
 * the main place under it.
 */
export function useLayerPushed(top: SideLayer | null, when: boolean, act: () => void) {
  const latest = useRef(act)
  latest.current = act
  // Asked again while on top (Settings behind the drawer, its gear tapped), it makes room again.
  const asked = useSyncExternalStore(
    subscribe,
    () => asks,
    () => 0,
  )
  useEffect(() => {
    if (top !== null && when) latest.current()
  }, [top, when, asked])
}
