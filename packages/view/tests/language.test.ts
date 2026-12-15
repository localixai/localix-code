/**
 * The language a file is written in (the cases ported from the former Mac app's tests, branch
 * `archive/old-apps`, `apps/desktop/src/editor/language.rs`): by the file's name, else by the
 * program its first line names; which files wrap their long lines; which are drawn as a document.
 */
import { describe, expect, test } from 'bun:test'

import { indentOf, languageName, languageOf, reads, wraps } from '../src/language.ts'

describe('a file’s language', () => {
  test('is told from its name', () => {
    expect(languageOf('main.rs', '')).toBe('rust')
    expect(languageOf('App.TSX', '')).toBe('tsx')
    expect(languageOf('Cargo.lock', '')).toBe('toml')
    expect(languageOf('Dockerfile', '')).toBe('dockerfile')
    expect(languageOf('Dockerfile.dev', '')).toBe('dockerfile')
    expect(languageOf('.env.local', '')).toBe('properties')
    expect(languageOf('build.gradle.kts', '')).toBe('kotlin')
    expect(languageOf('LICENSE', '')).toBeNull()
    expect(languageOf('photo.png', '')).toBeNull()
    expect(wraps('README.md') && wraps('notes.TXT') && !wraps('main.rs')).toBe(true)
  })

  test('of a script with no ending, from the program its first line names', () => {
    expect(languageOf('cf', '#!/bin/sh\nexec true\n')).toBe('shell')
    expect(languageOf('bootstrap', '#!/usr/bin/env bash\n')).toBe('shell')
    expect(languageOf('lab-ci', '#! /bin/zsh -f\n')).toBe('shell')
    expect(languageOf('serve', '#!/usr/bin/env python3\n')).toBe('python')
    expect(languageOf('serve', '#!/usr/local/bin/python3.12\n')).toBe('python')
    expect(languageOf('run', '#!/usr/bin/env -S NODE_ENV=1 node --flag\n')).toBe('javascript')
    expect(languageOf('rake-it', '#!/usr/bin/ruby\r\nputs 1\r\n')).toBe('ruby')
  })

  test('the first line decides only where the name says nothing', () => {
    expect(languageOf('main.rs', '#!/bin/sh\n')).toBe('rust')
    expect(languageOf('notes.txt', '#!/bin/sh\n')).toBe('shell')
    expect(languageOf('LICENSE', 'MIT License\n#!/bin/sh\n')).toBeNull()
    expect(languageOf('tool', '#!/usr/bin/perl\n')).toBeNull()
    expect(languageOf('tool', '#!/usr/bin/env\n')).toBeNull()
    expect(languageOf('tool', '#!')).toBeNull()
    expect(languageOf('tool', '')).toBeNull()
  })

  test('only Markdown is drawn to read', () => {
    expect(reads('README.md') && reads('notes.MARKDOWN')).toBe(true)
    expect(reads('page.mdx') || reads('notes.txt') || reads('main.rs') || reads('md')).toBe(false)
  })
})

describe('a file’s indent', () => {
  test('is its text’s own, a tab or up to eight spaces', () => {
    expect(indentOf('fn a() {\n\tb()\n}', 'rust')).toBe('\t')
    expect(indentOf('a:\n   b: 1\n', 'yaml')).toBe('   ')
    expect(indentOf('x\n        deep\n', null)).toBe('        ')
    expect(indentOf('x\n            deep\n', null)).toBe('  ')
  })
  test('else its language’s habit, else two spaces', () => {
    expect(indentOf('package main\n', 'go')).toBe('\t')
    expect(indentOf('', 'python')).toBe('    ')
    expect(indentOf('', 'typescript')).toBe('  ')
    expect(indentOf(' x\n', null)).toBe('  ')
  })
})

describe('a language’s name', () => {
  test('is the one a person reads, for every language a file is told to be in', () => {
    const told = [
      'a.js',
      'a.jsx',
      'a.ts',
      'a.tsx',
      'a.json',
      'a.html',
      'a.css',
      'a.md',
      'a.rs',
      'a.py',
      'a.go',
      'a.cpp',
      'A.java',
      'a.yml',
      'a.xml',
      'a.sql',
      'a.php',
      'a.sh',
      'a.toml',
      'Dockerfile',
      'a.rb',
      'a.swift',
      'a.lua',
      'a.diff',
      'a.ini',
      'a.kt',
      'a.cs',
      'a.scala',
      'a.dart',
    ]
    for (const name of told) {
      const id = languageOf(name, '')
      expect(id).not.toBeNull()
      expect(languageName(id)).not.toBe(id)
    }
    expect(languageName('typescript')).toBe('TypeScript')
    expect(languageName(null)).toBe('Plain Text')
  })
})
