/**
 * One property of a value nobody vouches for (a probe's reply, a debugger's event), read without
 * trusting its shape: `undefined` where the value is no object or has no such property.
 */
import { isRecord } from '@localix-code/contracts'

export const field = (value: unknown, key: string): unknown =>
  isRecord(value) ? value[key] : undefined
