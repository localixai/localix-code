/**
 * A program does here what it does in the language itself: each of these is run both ways, by the runner and by the engine the tests
 * run in, and comes to the same.
 */
import { expect, test } from 'bun:test'

import { Session } from '../src/index.ts'

const ports = { now: () => performance.now(), date: Date.now, rest: () => Promise.resolve() }
/** The same text as an async function's body; its last line is what it comes to. */
const itself = async (source: string): Promise<unknown> => {
  const Async = Object.getPrototypeOf(async () => undefined).constructor as FunctionConstructor
  return (Async(source) as () => Promise<unknown>)()
}

const PROGRAMS: Readonly<Record<string, string>> = {
  sums: 'return [1 + 2 * 3, 7 % 4, 2 ** 10, 7 / 2, -5 % 3, 5 & 3, 5 | 3, 5 ^ 3, 1 << 4, -16 >> 2, -1 >>> 28, ~5]',
  'texts and numbers together':
    "return ['a' + 1, 1 + '2', '3' * '4', '10' - 1, +'7', -'3', 1 + null, 'x' + undefined, `${1}${null}${[1, 2]}`]",
  comparisons:
    "return [1 < 2, 'b' > 'a', '10' < 9, null == undefined, null === undefined, 0 == '', '1' == 1, NaN === NaN, 2 >= 2]",
  'and, or, else': "return [0 || 'a', 0 ?? 'a', null ?? 'b', '' && 'c', 1 && 2, !0, !!'x']",
  names:
    'let a = 1; const b = 2; var c = 3; a += b; a -= 1; a *= c; a **= 2; let d; d ??= a; d ||= 9; d &&= 4; return [a, b, c, d]',
  'up and down':
    'let i = 5; const all = [i++, ++i, i--, --i]; const o = { n: 1 }; o.n++; o.n += 4; return [all, i, o]',
  'a place is found once, and before what is put there':
    'const a = [1, 2, 3, 4]; let i = 0; a[i++] += 10; a[i++]++; --a[i++]; a[i++] = i; let k = 0; a[k] = k = 2; let asked = 0; const at = () => { asked += 1; return a }; at()[1] *= 2; at()[9] ??= 7; at()[0]--; return [a, i, k, asked]',
  'today, and the time there is now':
    'const now = Date.now(); const today = new Date(); return [today.getFullYear(), Math.abs(today - now) < 5, new Date(now).getDate()]',
  lists:
    'const a = [3, 1, 2]; a.push(9); a[5] = 7; const [x, , y = 8, ...rest] = a; return [a.length, x, y, rest, a.slice(1, 3), [...a, ...[1]].length, a.at(-1)]',
  things:
    "const k = 'z'; const o = { a: 1, 'b c': 2, [k]: 3, k, f: (x) => x * 2 }; const { a, 'b c': bc, q = 5, ...more } = o; delete o.a; return [a, bc, q, Object.keys(more), o.f(4), 'a' in o, 'z' in o, { ...o, z: 0 }.z]",
  'lists gone through':
    "const a = [1, 2, 3, 4]; return [a.map((x) => x * 2), a.filter((x) => x % 2), a.reduce((s, x) => s + x), a.reduce((s, x) => s + x, 10), a.reduceRight((s, x) => s + '-' + x), a.find((x) => x > 2), a.findIndex((x) => x > 2), a.findLast((x) => x < 4), a.findLastIndex((x) => x > 9), a.some((x) => x > 3), a.every((x) => x > 0), a.flatMap((x) => [x, [x]])]",
  'lists put in order':
    "const a = [{ n: 'b', v: 2 }, { n: 'a', v: 2 }, { n: 'c', v: 1 }]; const by = a.toSorted((x, y) => x.v - y.v).map((x) => x.n); const s = [10, 9, 1]; return [by, s.sort(), s, [3, 1, 2].sort((x, y) => y - x), a[0].n]",
  'lists changed':
    "const a = [1, 2, 3, 4, 5]; const cut = a.splice(1, 2, 'x'); a.unshift(0); a.pop(); a.shift(); return [a, cut, a.reverse(), a.indexOf(4), a.includes('x'), a.join('+'), [[1, [2]], 3].flat(), Array(2).fill(7), a.concat([1], 2)]",
  texts:
    "const s = ' Hello, World '; return [s.trim(), s.toUpperCase(), s.split(','), s.indexOf('W'), s.slice(2, 5), s.replace('l', 'L'), s.replaceAll('l', 'L'), s.includes('World'), 'a-b'.split('-'), 'ab'.repeat(2), '7'.padStart(3, '0'), s.length, s[2], 'abc'.at(-1), 'x,y'.split(',').length]",
  patterns:
    "const s = 'Order 12, order 345'; return [s.match(/\\d+/)[0], s.match(/\\d+/g), [...s.matchAll(/order (\\d+)/gi)].map((m) => m[1]), /(?<n>\\d+)/.exec(s).groups.n, s.replace(/\\d+/g, (d) => d * 2), /x/.test(s), s.search(/\\d/), s.split(/\\s*,\\s*/)]",
  functions:
    'function f(a, b = a + 1, ...c) { return [a, b, c] } const g = (x) => ({ x }); const h = function (n) { return n < 2 ? n : h(n - 1) + h(n - 2) }; const o = { m(x) { return x + 1 } }; return [f(1), f(1, 2, 3, 4), g(5), h(12), o.m(1), ((a) => a)(3)]',
  'a function known before it is said':
    'return [twice(4), typeof later]; function twice(x) { return x * 2 } var later = 1',
  'names kept by each turn':
    'const all = []; for (let i = 0; i < 3; i++) all.push(() => i); const more = []; for (const x of [5, 6]) more.push(() => x); return [all.map((f) => f()), more.map((f) => f())]',
  loops:
    "let out = []; for (let i = 0; i < 10; i++) { if (i === 2) continue; if (i > 5) break; out.push(i) } let n = 0; while (true) { if (++n > 4) break } do { n-- } while (n > 2); for (const k in { a: 1, b: 2 }) out.push(k); for (const c of 'hi') out.push(c); for (const [i, x] of ['p', 'q'].entries()) out.push(i + x); return [out, n]",
  'a loop in a function left':
    'const f = (all) => { for (const row of all) for (const x of row) if (x > 3) return x; return null }; return [f([[1, 2], [3, 4]]), f([[1]])]',
  'what fails and is caught':
    "const log = []; const f = () => { try { log.push('try'); throw new Error('no') } catch (e) { log.push(e.message, e instanceof Error, e.name); return 'caught' } finally { log.push('last') } }; log.push(f()); try { throw 'text' } catch (e) { log.push(e) } try { null.x } catch { log.push('null') } return log",
  'choices by a value':
    "const f = (x) => { switch (x) { case 1: return 'one'; case 2: case 3: { return 'few' } default: return 'many' } }; let out = ''; switch ('b') { case 'a': out += 'a'; case 'b': out += 'b'; case 'c': out += 'c'; break; case 'd': out += 'd' } return [f(1), f(2), f(3), f(4), out]",
  'maps and sets':
    "const m = new Map([['a', 1]]); m.set('b', 2); const s = new Set([1, 1, 2]); s.add(3); const seen = []; m.forEach((v, k) => seen.push(k + v)); return [m.get('a'), m.size, m.has('z'), [...m.keys()], [...s], s.size, [...m].length, seen, [...new Set('aab')].join('')]",
  'where there may be nothing':
    'const o = { a: { b: [1] } }; return [o?.a?.b?.[0], o.x?.y.z, o.f?.(1), o.a.b?.at(0), null ?? 1, o.x?.y?.()]',
  'the language’s own':
    "return [Math.max(1, 5, 3), Math.round(2.5), Object.entries({ a: 1 }), Object.fromEntries([['b', 2]]), JSON.parse('{\"a\":[1]}').a, JSON.stringify({ a: [1, 'x'], b: undefined }), Array.from({ length: 3 }, (_, i) => i * i), Array.from('abc'), Array.isArray([]), Number('12.5'), Number.isInteger(4), parseInt('42px'), parseFloat('1.5e3'), String(12), Boolean(''), isNaN('x'), [1, 2, 3].at(-1), (1234.5).toFixed(2), encodeURIComponent('a b')]",
  dates:
    "const d = new Date('2026-12-31T10:00:00Z'); return [d.getTime(), d.toISOString(), new Date(d.getTime() + 1000) > d, new Date(d) - d, d instanceof Date, typeof d]",
  'what things are':
    "return [typeof 1, typeof 'a', typeof undefined, typeof null, typeof {}, typeof (() => 1), typeof nobody, typeof Math, [] instanceof Array, void 0]",
  'several names at once':
    'let a = 1, b = 2; [a, b] = [b, a]; const o = {}; ({ x: o.p, y: [o.q] } = { x: 1, y: [2] }); let c, d; c = d = 5; return [a, b, o, c, d, (1, 2, 3)]',
  'things waited for':
    'const f = async (x) => { await null; return x * 2 }; const all = await Promise.all([1, 2].map(f)); return [await f(2), all, await 5]',
  'a list of names without ends to its lines':
    'const a = [1, 2]\nconst b = a.map((x) => x)\nlet t = `one\ntwo`\nreturn [b, t]',
  grouped: "return Object.groupBy([1, 2, 3], (x) => (x % 2 ? 'odd' : 'even'))",
  'a var in a block': 'if (true) { var x = 1 } for (var i = 0; i < 3; i++) {} return [x, i]',
  'its own name under a like one':
    'const x = 1; { const x = 2; { let x = 3 } } const f = (x) => { x = 9; return x }; return [x, f(1), x]',
}

for (const [what, source] of Object.entries(PROGRAMS)) {
  test(what, async () => {
    const { value, fault } = await new Session({}, ports).run(source)
    expect(fault).toBeNull()
    expect(value).toEqual(await itself(source))
  })
}
