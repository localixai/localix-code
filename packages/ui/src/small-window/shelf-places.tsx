/** Where the shelf of the small window stands, chosen by pictures of the screen: in Settings and in the first steps. */
import { PictureChoice } from '../controls/picture-choice.tsx'
import { setPreference, usePreferences } from '../lib/preferences.ts'
import type { ShelfPlace } from '../lib/screen-edge.ts'
import { SHELF_PLACES } from '../lib/screen-edge.ts'
import { ShelfTile } from '../shelf/shelf-picture.tsx'

const WORDS: { readonly [P in ShelfPlace]: string } = {
  right: 'Right',
  left: 'Left',
  top: 'Top',
  notch: 'Notch',
  bottom: 'Bottom',
}

/** What the one that is chosen comes to, in a sentence. */
export const PLACE_SAYS: { readonly [P in ShelfPlace]: string } = {
  right: 'On the right. Drag it along that side, or to another one.',
  left: 'On the left. Drag it along that side, or to another one.',
  top: 'Under the menu bar. Drag it along, or to another side.',
  notch: 'Round the notch. A screen with none has it at the top.',
  bottom: 'At the bottom. Drag it along, or to another side.',
}

export function ShelfPlaces() {
  const { smallEdge } = usePreferences()
  return (
    <PictureChoice
      label="Where the shelf is"
      value={smallEdge}
      choices={SHELF_PLACES.map((id) => ({
        id,
        name: WORDS[id],
        draws: <ShelfTile place={id} isChosen={id === smallEdge} />,
      }))}
      set={(place) => setPreference('smallEdge', place)}
    />
  )
}
