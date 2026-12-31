/** A control as the hands know one, and what it is named for. */

/** What an act does once its control is found, as the probe's `act` names it. */
export type ActOp = 'type' | 'select' | 'upload' | 'hover' | 'click' | 'double' | 'context' | 'drag'

/** What a control is named for: an act, or to look in it. */
export type Purpose = ActOp | 'in'

/** A control of the probe's snapshot, as far as finding one by name needs. */
export interface Control {
  readonly ref: string
  readonly role: string
  readonly name: string
  /** What one with no name holds: a file in a list is a field with its name in it. */
  readonly says?: string
  readonly dialog?: boolean
  /** That dialog says it keeps nobody from the rest. */
  readonly loose?: boolean
  /** It is a whole line that leads on to what it names, and does nothing by itself. */
  readonly leads?: boolean
  /** Further off than the screen below this one. */
  readonly away?: boolean
  /** What its name is made of, where that is several words that stand apart: a chat's person, and the last thing they said. */
  readonly parts?: readonly string[]
  /** It is no control, and other things stand in it: a list, a pane, a dialog. */
  readonly holds?: boolean
  /** Where several have the name: the words of its row, and where a link leads. */
  readonly of?: string
  readonly to?: string
}
