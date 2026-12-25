/**
 * What a sign-in program's screen asks of the person, read from its lines: the page to open (an
 * https address alone, whole across the rows it wrapped over), the code to type there where the
 * program names one, and whether the page comes back to the machine's own loopback.
 */
import { expect, test } from 'bun:test'

import { readSignIn } from '../src/home/sign-in-read.ts'

const LOOPBACK = [
  'Opening your browser to authenticate...',
  "If it doesn't open automatically, visit:",
  'https://github.com/login/oauth/authorize?client_id=Ov23&redirect_uri=http%3A%2F%2F127.0.0.1%3A61062%2Fcallback&scope=read%3Auser&state=r1fS&code_challenge=nK_-be&code_challenge_method=S256',
  'Waiting for authorization...',
]

test('a page that comes back to loopback is named by its site and marked', () => {
  const read = readSignIn(LOOPBACK)
  expect(read.page?.site).toBe('github.com')
  expect(read.page?.url.startsWith('https://github.com/login/oauth/authorize?')).toBe(true)
  expect(read.page?.loopback).toBe(true)
  expect(read.code).toBeNull()
})

test('a device code is read with its page, which comes back nowhere', () => {
  const read = readSignIn([
    'To authenticate, visit https://github.com/login/device and enter the code below.',
    'First copy your one-time code: 1A2B-3C4D',
    'Waiting for authorization...',
  ])
  expect(read.page).toEqual({
    url: 'https://github.com/login/device',
    site: 'github.com',
    loopback: false,
  })
  expect(read.code).toBe('1A2B-3C4D')
})

test('the address ends where its sentence does', () => {
  expect(readSignIn(['Open https://auth.openai.com/codex/device.']).page?.url).toBe(
    'https://auth.openai.com/codex/device',
  )
  expect(readSignIn(['(see https://example.com/a?b=1)']).page?.url).toBe(
    'https://example.com/a?b=1',
  )
})

test('only an https page is offered: a loopback address, a plain http one or a file is not', () => {
  expect(readSignIn(['http://127.0.0.1:61062/callback?code=abc']).page).toBeNull()
  expect(readSignIn(['http://example.com/login']).page).toBeNull()
  expect(readSignIn(['file:///etc/passwd javascript:alert(1)']).page).toBeNull()
})

test('the last page the program named is the one to open', () => {
  const read = readSignIn([
    'Docs: https://docs.example.com/auth',
    'Visit https://login.example.com/start?x=1',
  ])
  expect(read.page?.site).toBe('login.example.com')
})

test('a word that only looks like a code is not one, and a menu asks for nothing', () => {
  expect(readSignIn(['Reading config from ABCD-1234 folder']).code).toBeNull()
  const menu = readSignIn(['Provider', '> OpenAI', '  Anthropic'])
  expect(menu).toEqual({ page: null, code: null, browser: false })
})

test('detects callback URL, authorization code, and API key paste prompts', () => {
  expect(
    readSignIn([
      'Open https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=http%3A%2F%2Flocalhost%3A43110',
      'Paste the redirect URL here:',
    ]).paste,
  ).toBe('url')
  expect(
    readSignIn([
      'Visit https://claude.ai/oauth/authorize?client_id=abc',
      'Paste authorization code here:',
    ]).paste,
  ).toBe('code')
  expect(readSignIn(['Enter your API key:']).paste).toBe('secret')
})
