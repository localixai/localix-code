/**
 * The one way out of the window over other apps: it folds into its corner, and its agent works on. The
 * last button of the window's first line whatever it shows, so it is always found in one place.
 */
import { IconButton } from '../../controls/button.tsx'
import type { SpotTalk } from './spot-talk.ts'

export const SpotFold = ({ talk }: { readonly talk: SpotTalk }) => (
  <IconButton icon="minus" size="sm" label="Fold" title="Fold (Esc)" onClick={talk.leave} />
)
