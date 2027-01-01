/** localixd's answers to what this page says for every device of it: the starred models and the
 *  window's tools. */
import type { Answers } from './answers.ts'
import { onFavourites, onFavouritesFailed, onStarFailed } from './favourites.ts'
import { onServeFailed } from './serve-tools.ts'

const nothing = () => undefined

export const SHARED_ANSWERS: Pick<Answers, 'favourites' | 'star' | 'serve'> = {
  favourites: {
    ok: (tx, _tag, result) => onFavourites(tx, result),
    fail: (tx, _tag, error) => onFavouritesFailed(tx, error),
  },
  star: {
    ok: (tx, _tag, result) => onFavourites(tx, result),
    fail: (tx, _tag, error) => onStarFailed(tx, error),
  },
  serve: { ok: nothing, fail: (tx, _tag, error) => onServeFailed(tx, error) },
}
