//! The window's search in the bar (strip.template.html): the page tells it what the strip was told
//! (`tell`), opens it on its shortcut (`open`) and closes it when the window closed its menu
//! (`shown(false)`, from `SR`); it tells the window as it opens (`search`) and closes (`unmenu`),
//! so the window lies under it while it is up, as under any of the strip's menus.
import React, { useCallback, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import type { Told } from './entries'
import { type Host, Search } from './palette'
import { searchStyle } from './style'

interface State {
  told: Told
  open: boolean
}

export function mountSearch(node: HTMLElement, host: Host & { commands: Told['commands'] }) {
  const style = document.createElement('style')
  style.textContent = searchStyle
  document.head.append(style)
  let state: State = {
    open: false,
    told: { tabs: [], shown: null, project: '', places: [], commands: host.commands, keys: {} },
  }
  const listeners = new Set<() => void>()
  const set = (next: Partial<State>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  function open(want: boolean) {
    if (want === state.open) return
    set({ open: want })
    host.post(want ? 'search' : 'unmenu')
  }
  function Mounted() {
    const now = useSyncExternalStore(subscribe, () => state)
    const setOpen = useCallback((want: boolean) => open(want), [])
    return (
      <MotionConfig reducedMotion="user">
        <LazyMotion features={domAnimation} strict>
          <Search told={now.told} open={now.open} host={host} setOpen={setOpen} />
        </LazyMotion>
      </MotionConfig>
    )
  }
  createRoot(node).render(<Mounted />)
  return {
    /** What the strip was told, in part: the tabs and projects, the keys. */
    tell(told: Partial<Told>) {
      const next = { ...state.told, ...told }
      if (JSON.stringify(next) !== JSON.stringify(state.told)) set({ told: next })
    },
    open: () => open(true),
    /** The window says whether its menu is the search; closed there, it closes here, untold. */
    shown(up: boolean) {
      if (!up && state.open) set({ open: false })
    },
  }
}
