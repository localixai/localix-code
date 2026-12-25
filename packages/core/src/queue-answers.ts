/** localixd's answers to what was asked of a chat's queue, by each call's tag. */
import type { Answers } from './answers.ts'
import { refused } from './errors.ts'
import { onBack, onBackFailed, onPut, onPutFailed } from './outgoing.ts'
import { answered } from './queue-ask.ts'
import {
  onMerged,
  onMergeFailed,
  onTaken,
  onTakeFailed,
  onWholeFailed,
  onWholePrompt,
} from './queue-edit.ts'

/** What a refused change of the queue was, for the person. */
const WHAT = {
  remove: 'The message was not taken out',
  now: 'The message was not sent now',
  resume: 'The queue did not go on',
} as const

export const QUEUE_ANSWERS: Pick<Answers, 'put' | 'back' | 'queue' | 'whole' | 'take' | 'merge'> = {
  put: {
    ok: (tx, tag, result) => onPut(tx, tag.session, tag.key, result),
    fail: (tx, tag, error) => onPutFailed(tx, tag.session, tag.key, error),
  },
  back: {
    ok: (tx, tag, result) => onBack(tx, tag.session, tag.key, result),
    fail: (tx, tag, error) => onBackFailed(tx, tag.session, tag.key, error),
  },
  // What came of it is told as the queue's change (`_ai.localix/queue/changed`).
  queue: {
    ok: (tx, tag) => answered(tx, tag.session, tag.ask),
    fail: (tx, tag, error) => {
      answered(tx, tag.session, tag.ask)
      refused(tx, WHAT[tag.ask.what], tag.session, error)
    },
  },
  whole: {
    ok: (tx, tag, result) => onWholePrompt(tx, tag.session, tag.key, result),
    fail: (tx, tag, error) => onWholeFailed(tx, tag.session, tag.key, error),
  },
  take: {
    ok: (tx, tag, result) => onTaken(tx, tag.session, tag.key, result),
    fail: (tx, tag, error) => onTakeFailed(tx, tag.session, tag.key, error),
  },
  merge: {
    ok: (tx, tag) => onMerged(tx, tag.session),
    fail: (tx, tag, error) => onMergeFailed(tx, tag.session, error),
  },
}
