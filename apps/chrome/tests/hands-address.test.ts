/**
 * Where an agent's `url` opens in Chrome, as the desktop's pages say it (`web_address`): web
 * addresses only, https unless the address is this machine's, where a dev server serves plain
 * http; anything else is refused with why.
 */
import { describe, expect, test } from 'bun:test'

import { webAddress } from '../src/hands/address.ts'

describe('webAddress', () => {
  test('an address with no scheme is https, this machine is http', () => {
    expect(webAddress('example.com/a?b')).toBe('https://example.com/a?b')
    expect(webAddress('localhost:3000')).toBe('http://localhost:3000')
    expect(webAddress('127.0.0.1:8080/x')).toBe('http://127.0.0.1:8080/x')
    expect(webAddress('0.0.0.0:5173')).toBe('http://0.0.0.0:5173')
    expect(webAddress('[::1]:4000/')).toBe('http://[::1]:4000/')
  })

  test('http and https stay as written', () => {
    expect(webAddress('http://example.com')).toBe('http://example.com')
    expect(webAddress('HTTPS://example.com/')).toBe('HTTPS://example.com/')
  })

  test('another scheme is refused by its name', () => {
    expect(() => webAddress('file:///etc/passwd')).toThrow(
      'only http and https addresses open in the browser, not file:',
    )
    expect(() => webAddress('javascript://alert(1)')).toThrow('not javascript:')
  })

  test('what is no address says so', () => {
    expect(() => webAddress('https://')).toThrow('is not an address')
    expect(() => webAddress('exa mple.com')).toThrow('give it whole, with no spaces')
  })
})
