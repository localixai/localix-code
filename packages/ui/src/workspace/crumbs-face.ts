/**
 * How the crumbs are drawn where they stand: the head's one line of steps, or the phone drawer's
 * switcher (the machine a small line over the project as its title, each its menu as a sheet; the
 * chat being the screen itself). The drawer says it around its host's places (`phone-drawer.tsx`); the host draws the
 * crumbs once for both.
 */
import { createContext, useContext } from 'react'

export const CrumbsInRows = createContext(false)

/** Whether the crumbs here are the drawer's switcher. */
export const useCrumbRows = (): boolean => useContext(CrumbsInRows)

/** Closes the phone drawer when switching to another computer from inside its places view. */
export const CloseDrawer = createContext<(() => void) | null>(null)

export const useCloseDrawer = (): (() => void) | null => useContext(CloseDrawer)
