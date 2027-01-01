/**
 * The card of a session at the shelf (`shelf-pane.tsx`): its name, how it stands and its last words, a question's answers under them, and the way to
 * end its work.
 */
import { IconButton } from '../controls/button.tsx'
import type { ShelfItem } from './shelf-item.ts'
import { WORDS } from './shelf-item.ts'

interface ToldProps {
  readonly item: ShelfItem
  readonly press: () => void
}

/** What it says. A press anywhere on the words leads to the chat; the buttons are their own. */
export const Told = ({ item, press }: ToldProps) => (
  <div className="lx-shelf-told">
    <div className="lx-shelf-top">
      <button type="button" className="lx-shelf-words" tabIndex={-1} onClick={press}>
        <span className="lx-shelf-name">{item.name}</span>
        {item.stop === undefined ? (
          <span className="lx-shelf-is" data-is={item.is}>
            {WORDS[item.is]}
          </span>
        ) : (
          <span className="lx-shelf-gap" />
        )}
        <span className="lx-shelf-says">{item.says}</span>
      </button>
      {item.stop === undefined ? null : (
        <span className="lx-shelf-stop">
          <IconButton icon="stop" size="sm" label={`Stop ${item.name}`} onClick={item.stop} />
        </span>
      )}
    </div>
    {item.answers === undefined ? null : (
      <div className="lx-shelf-answers">
        <button type="button" className="lx-shelf-answer" onClick={() => item.answers?.say(false)}>
          Don’t
        </button>
        <button
          type="button"
          className="lx-shelf-answer"
          data-yes=""
          onClick={() => item.answers?.say(true)}
        >
          {item.answers.yes}
        </button>
      </div>
    )}
  </div>
)
