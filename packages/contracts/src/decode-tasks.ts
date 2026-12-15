/**
 * The pages' acts on the tasks, decoded as they come from a page: spread into the page's intent
 * decoders, as the terminals' and the account's are. An operation id the daemon would refuse is
 * refused here, so a page's mistake never reaches the machine.
 */
import { sessionId } from './brand.ts'
import type { Decoder } from './decode.ts'
import {
  array,
  boolean,
  branded,
  fields,
  literal,
  number,
  oneOf,
  orNull,
  string,
  tagged,
} from './decode.ts'
import { cells } from './decode-terminal.ts'
import type { TaskIntent, TaskLink } from './tasks.ts'
import { DOING_LIMIT_MOST, OPERATION_ID, TASK_COLUMNS, TASK_SHELVES } from './tasks.ts'

const operation: Decoder<string> = (input) => {
  const id = string(input)
  return id !== null && OPERATION_ID.test(id) ? id : null
}

const chat = orNull(branded(sessionId))
const shelf = oneOf(TASK_SHELVES)
const column = oneOf(TASK_COLUMNS)

/** What a person writes on a card: a note, a comment, a reason; at most 20 000 characters. */
const words =
  (most: number): Decoder<string> =>
  (input) => {
    const text = string(input)
    return text !== null && Array.from(text).length <= most ? text : null
  }

const doing: Decoder<number> = (input) => {
  const limit = number(input)
  return limit !== null && Number.isInteger(limit) && limit >= 1 && limit <= DOING_LIMIT_MOST
    ? limit
    : null
}

/** Said to the agent: 1 to 2000 characters, not only blanks. */
const said: Decoder<string> = (input) => {
  const text = words(2000)(input)
  return text !== null && text.trim() !== '' ? text : null
}

const taskLink: Decoder<TaskLink> = tagged<'kind', TaskLink>('kind', {
  file: fields({ kind: literal('file'), path: string }),
  gitBranch: fields({ kind: literal('gitBranch'), repo: orNull(string), branch: string }),
  terminal: fields({ kind: literal('terminal'), terminal: string }),
})

export const TASK_INTENTS: {
  readonly [T in TaskIntent['type']]: Decoder<Extract<TaskIntent, { type: T }>>
} = {
  'tasks.follow': fields({ type: literal('tasks.follow'), root: string, shelf }),
  'tasks.unfollow': fields({ type: literal('tasks.unfollow'), root: string, shelf }),
  'task.create': fields({
    type: literal('task.create'),
    operation,
    root: string,
    title: string,
    chat,
    column: orNull(column),
  }),
  'task.move': fields({
    type: literal('task.move'),
    operation,
    task: string,
    column,
    before: orNull(string),
  }),
  'task.note': fields({ type: literal('task.note'), operation, task: string, note: words(20_000) }),
  'task.comment': fields({ type: literal('task.comment'), operation, task: string, text: said }),
  'task.sendBack': fields({ type: literal('task.sendBack'), operation, task: string, text: said }),
  'task.unblock': fields({ type: literal('task.unblock'), operation, task: string }),
  'task.limit': fields({ type: literal('task.limit'), operation, root: string, doing }),
  'task.rename': fields({ type: literal('task.rename'), operation, task: string, title: string }),
  'task.archive': fields({
    type: literal('task.archive'),
    operation,
    task: string,
    archived: boolean,
  }),
  'task.chat': fields({ type: literal('task.chat'), operation, task: string, chat }),
  'task.link': fields({
    type: literal('task.link'),
    operation,
    task: string,
    add: array(taskLink),
    remove: array(taskLink),
  }),
  'task.delete': fields({ type: literal('task.delete'), operation, task: string }),
  'task.retry': fields({ type: literal('task.retry'), operation }),
  'task.dismiss': fields({ type: literal('task.dismiss'), operation }),
  'task.open': fields({ type: literal('task.open'), task: string }),
  'task.close': fields({ type: literal('task.close') }),
  'task.openChat': fields({ type: literal('task.openChat'), task: string }),
  'task.openResource': fields({
    type: literal('task.openResource'),
    task: string,
    link: taskLink,
    size: orNull(fields({ cols: cells, rows: cells })),
  }),
}
