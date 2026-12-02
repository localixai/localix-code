//! What the board hands its lanes, cards and inspector to act with: the app's actions, the
//! columns' folds, the inspector's card and the system's menus a card opens.
import type { Action, Card, Column } from './model'

export interface Controls {
  /** Sends an action to the app. */
  act(action: Action): void
  /** Folds a column into its rail, or opens it. */
  fold(column: Column, folded: boolean): void
  /** Moves a card to a column, before the card named, or to its end. */
  move(card: string, to: Column, before?: string | null): void
  /** Opens a card in the inspector, with its Send Back writer when `sendBack`. */
  open(id: string, sendBack?: boolean): void
  /** Shuts the inspector and gives the keyboard back to its card. */
  close(): void
  /** Arms the inspector's Delete for a card; it disarms itself after a while. */
  arm(id: string): void
  /** Ends sending back, once it is sent. */
  finishReturn(): void
  /** The menu of agents to run a card with, under its button. */
  run(card: Card, anchor: Element): void
  /** The menu of columns to move a card to, under its button. */
  moveMenu(card: Card, anchor: Element): void
  /** A card's context menu, where it was asked for. */
  menu(card: Card, x: number, y: number): void
}
