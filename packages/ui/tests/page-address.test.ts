/**
 * What a typed address goes to in a page's bar (TERM-136): a bare dev server over http, any other
 * host over https, an address with its scheme as written; words that are no address, and schemes a
 * page never loads, go nowhere.
 */
import { describe, expect, test } from 'bun:test'

import { hostOf, typedAddress, webAddress } from '../src/web/page-address.ts'

describe('a typed address', () => {
  test('a local host goes over http, any other over https', () => {
    expect(typedAddress('localhost:5173/login')).toBe('http://localhost:5173/login')
    expect(typedAddress('127.0.0.1:8080')).toBe('http://127.0.0.1:8080')
    expect(typedAddress('192.168.1.20:3000')).toBe('http://192.168.1.20:3000')
    expect(typedAddress('shop.localhost')).toBe('http://shop.localhost')
    expect(typedAddress('example.com/docs')).toBe('https://example.com/docs')
    expect(typedAddress('  example.com  ')).toBe('https://example.com')
  })

  test('an address with its scheme goes as written', () => {
    expect(typedAddress('http://example.com')).toBe('http://example.com')
    expect(typedAddress('https://localhost:3000')).toBe('https://localhost:3000')
    expect(typedAddress('about:blank')).toBe('about:blank')
  })

  test('words that are no address, and schemes a page never loads, go nowhere', () => {
    expect(typedAddress('')).toBeNull()
    expect(typedAddress('acme settings')).toBeNull()
    expect(typedAddress('settings')).toBeNull()
    expect(typedAddress('file:///etc/passwd')).toBeNull()
    expect(typedAddress('javascript:alert(1)')).toBeNull()
    expect(typedAddress('ftp://example.com')).toBeNull()
    expect(typedAddress('data:text/html,<b>x</b>')).toBeNull()
  })

  test('a page loads http, https, about and blob alone', () => {
    expect(webAddress('https://a.dev')).toBe(true)
    expect(webAddress('blob:https://a.dev/1')).toBe(true)
    expect(webAddress('mailto:a@b.c')).toBe(false)
    expect(webAddress('not an address')).toBe(false)
  })

  test('a tab names a page by its host until its title comes', () => {
    expect(hostOf('http://localhost:5173/settings')).toBe('localhost:5173')
    expect(hostOf('about:blank')).toBe('about:blank')
  })
})
