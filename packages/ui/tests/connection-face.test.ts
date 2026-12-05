/** What the chat shows for the daemon's phase: the chat, the connection page, or the chat kept under it. */
import { expect, test } from 'bun:test'

import { faceOf } from '../src/home/connection-face.ts'

test('a daemon never reached shows the connection page alone', () => {
  expect(faceOf('missing', false)).toBe('connection')
  expect(faceOf('failed', false)).toBe('connection')
  expect(faceOf('stopped', false)).toBe('connection')
})

test('a daemon that answers shows the chat', () => {
  expect(faceOf('ready', false)).toBe('chat')
  expect(faceOf('ready', true)).toBe('chat')
  expect(faceOf('starting', true)).toBe('chat')
})

test('a daemon that went away after it answered keeps the chat under its words, so nothing reloads', () => {
  expect(faceOf('stopped', true)).toBe('kept')
  expect(faceOf('failed', true)).toBe('kept')
  expect(faceOf('missing', true)).toBe('kept')
})
