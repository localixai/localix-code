/**
 * The files a call of the app's agent gives to a page in the person's Chrome (`upload`). The agent
 * names them by their paths, and the extension reads no file of this computer outside its own
 * chats' folder, so the app reads each and sends it with the call, beside the chat's scope
 * (`params._meta`, which localixd relays untouched): only what the call names, and only then.
 */

/** The key of the files in `params._meta` of a relayed `tools/call`. */
const CHROME_FILES_KEY = 'ai.localix.code/files'

/** The most one call gives, in files and in bytes of each: what the daemon reads of one whole. */
export const CHROME_FILES_MAX = 8
export const CHROME_FILE_BYTES = 4 * 1024 * 1024

/** A file given to a page: the path it was named by, its own name, and its bytes in base64. */
export interface GivenFile {
  readonly path: string
  readonly name: string
  readonly data: string
}

/** The `_meta` the files of a call travel in; none for a call that gives none. */
export const filesMeta = (files: readonly GivenFile[]): Readonly<Record<string, unknown>> =>
  files.length === 0 ? {} : { [CHROME_FILES_KEY]: files }

const fields = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFile = (value: unknown): value is GivenFile =>
  fields(value) && ['path', 'name', 'data'].every((key) => typeof value[key] === 'string')

/** The files a relayed request's `params` carry; anything that is no file is left out. */
export function readFiles(params: unknown): readonly GivenFile[] {
  const meta = fields(params) ? params['_meta'] : undefined
  const files = fields(meta) ? meta[CHROME_FILES_KEY] : undefined
  return Array.isArray(files) ? files.filter(isFile).slice(0, CHROME_FILES_MAX) : []
}

/** The paths an `upload` names, one or several for each control; in a call's steps too. */
export function uploadPaths(input: Readonly<Record<string, unknown>>): readonly string[] {
  const named = fields(input['upload']) ? Object.values(input['upload']).flat() : []
  const steps = Array.isArray(input['steps']) ? input['steps'].filter(fields) : []
  const paths = named.filter((path): path is string => typeof path === 'string' && path !== '')
  return [...new Set([...paths, ...steps.flatMap(uploadPaths)])]
}
