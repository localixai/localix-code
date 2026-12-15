/**
 * Which files a tab draws rather than reads, by their extension as a browser reads them: pictures,
 * films and sounds, each with its type; an svg is a picture written as text, drawn first with its
 * text a second way; anything else is the editor's.
 */
import { expect, test } from 'bun:test'

import { hasTextWay, mediaOf, played } from '../src/files/media.ts'

test('pictures, films and sounds by their extension, whatever its case', () => {
  expect(mediaOf('art/logo.PNG')).toEqual({ kind: 'picture', type: 'image/png' })
  expect(mediaOf('a/b.jpeg')).toEqual({ kind: 'picture', type: 'image/jpeg' })
  expect(mediaOf('clip.mov')).toEqual({ kind: 'video', type: 'video/quicktime' })
  expect(mediaOf('clip.webm')).toEqual({ kind: 'video', type: 'video/webm' })
  expect(mediaOf('voice.m4a')).toEqual({ kind: 'sound', type: 'audio/mp4' })
  expect(mediaOf('song.mp3')).toEqual({ kind: 'sound', type: 'audio/mpeg' })
})

test('an svg is a picture with its text a second way; text and dotfiles are the editor’s', () => {
  expect(mediaOf('icon.svg')).toEqual({ kind: 'picture', type: 'image/svg+xml' })
  expect(hasTextWay('icon.svg')).toBe(true)
  expect(hasTextWay('logo.png')).toBe(false)
  expect(mediaOf('src/main.ts')).toBeNull()
  expect(mediaOf('.png')).toBeNull()
  expect(mediaOf('README')).toBeNull()
})

test('a file is played in a tab of its own unless it is text the editor shows', () => {
  expect(played('logo.png')).toBe(true)
  expect(played('clip.mp4')).toBe(true)
  // An svg opens in the editor's tab, drawn, with its text a press away.
  expect(played('icon.svg')).toBe(false)
  expect(played('a.ts')).toBe(false)
})
