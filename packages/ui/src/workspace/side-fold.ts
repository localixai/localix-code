/**
 * Where the side stands and the ways to move it: beside the panes, folded away (its button, its
 * edge pulled past its least) or, where it does not fit beside them, over them as the host's rail
 * asks. Folded, the shut rail's edge pulls it out again in one hold (`edge-hold.ts`), and a layer
 * pushed on the side (Settings) unfolds it, since the layer lives in it; on a phone the same push
 * shuts the drawer, whose page is under it.
 */
import { useState } from 'react'

import { holdEdge } from '../controls/edge-hold.ts'
import { SIDE_MIN } from './panes.ts'
import type { SidePlace } from './side-frame.tsx'
import { useLayerPushed, useSideTop } from './side-stack.tsx'

export function useSideFold(props: {
  /** Whether the side fits beside the panes now. */
  readonly fits: boolean
  /** A phone: the side is the drawer over the whole screen. */
  readonly phone: boolean
  /** The side over the panes, where it does not fit beside them. */
  readonly over: { readonly open: boolean; readonly set: (open: boolean) => void }
  /** The side's width as the person sets it, and the most it may be now. */
  readonly resize: { readonly most: number; readonly set: (width: number) => void }
}) {
  const { fits, over, resize } = props
  const [folded, fold] = useState(false)
  const place: SidePlace = fits ? (folded ? 'hidden' : 'beside') : over.open ? 'over' : 'hidden'
  const top = useSideTop()
  useLayerPushed(top, fits, () => fold(false))
  useLayerPushed(top, props.phone, () => over.set(false))
  return {
    place,
    /** The layer on top of the side, or null for its own views. */
    top,
    /** Its button: folds or unfolds it beside the panes, opens or shuts it over them. */
    toggle: () => (fits ? fold((was) => !was) : over.set(!over.open)),
    /** Puts it away (`true`) or back (`false`) beside the panes, as its edge is held. */
    put: fold,
    /** Pulls it out by the shut rail's edge: the pointer's place across, the rail's width. */
    pull: (at: number, from: number) =>
      holdEdge(
        { at, width: from, min: SIDE_MIN, max: resize.most, grows: 'right', set: resize.set },
        { put: fold, now: true },
      ),
  }
}
