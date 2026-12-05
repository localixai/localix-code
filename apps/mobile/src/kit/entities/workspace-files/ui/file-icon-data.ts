/**
 * The icons of the file types, by name and extension.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-files/ui/file-icon-data.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { IconifyIcon } from '@iconify/types'
// vscode-icons glyphs (MIT, https://github.com/vscode-icons/vscode-icons), the set and mapping
// Localix's explorer uses. Imported one by one so the bundle carries only these, as inline SVG
// bodies, with no Iconify runtime and no network.
import defaultFile from '@iconify-icons/vscode-icons/default-file'
import defaultFolder from '@iconify-icons/vscode-icons/default-folder'
import defaultFolderOpened from '@iconify-icons/vscode-icons/default-folder-opened'
import astro from '@iconify-icons/vscode-icons/file-type-astro'
import audio from '@iconify-icons/vscode-icons/file-type-audio'
import binary from '@iconify-icons/vscode-icons/file-type-binary'
import bun from '@iconify-icons/vscode-icons/file-type-bun'
import c from '@iconify-icons/vscode-icons/file-type-c'
import cert from '@iconify-icons/vscode-icons/file-type-cert'
import config from '@iconify-icons/vscode-icons/file-type-config'
import cpp from '@iconify-icons/vscode-icons/file-type-cpp'
import css from '@iconify-icons/vscode-icons/file-type-css'
import csv from '@iconify-icons/vscode-icons/file-type-csv'
import diff from '@iconify-icons/vscode-icons/file-type-diff'
import docker from '@iconify-icons/vscode-icons/file-type-docker'
import dotenv from '@iconify-icons/vscode-icons/file-type-dotenv'
import eslint from '@iconify-icons/vscode-icons/file-type-eslint'
import excel from '@iconify-icons/vscode-icons/file-type-excel'
import font from '@iconify-icons/vscode-icons/file-type-font'
import git from '@iconify-icons/vscode-icons/file-type-git'
import go from '@iconify-icons/vscode-icons/file-type-go'
import graphql from '@iconify-icons/vscode-icons/file-type-graphql'
import html from '@iconify-icons/vscode-icons/file-type-html'
import image from '@iconify-icons/vscode-icons/file-type-image'
import ini from '@iconify-icons/vscode-icons/file-type-ini'
import java from '@iconify-icons/vscode-icons/file-type-java'
import js from '@iconify-icons/vscode-icons/file-type-js'
import json from '@iconify-icons/vscode-icons/file-type-json'
import key from '@iconify-icons/vscode-icons/file-type-key'
import license from '@iconify-icons/vscode-icons/file-type-license'
import log from '@iconify-icons/vscode-icons/file-type-log'
import markdown from '@iconify-icons/vscode-icons/file-type-markdown'
import npm from '@iconify-icons/vscode-icons/file-type-npm'
import pdf from '@iconify-icons/vscode-icons/file-type-pdf2'
import php from '@iconify-icons/vscode-icons/file-type-php'
import pnpm from '@iconify-icons/vscode-icons/file-type-pnpm'
import powerpoint from '@iconify-icons/vscode-icons/file-type-powerpoint'
import prettier from '@iconify-icons/vscode-icons/file-type-prettier'
import prisma from '@iconify-icons/vscode-icons/file-type-prisma'
import python from '@iconify-icons/vscode-icons/file-type-python'
import reactjs from '@iconify-icons/vscode-icons/file-type-reactjs'
import reactts from '@iconify-icons/vscode-icons/file-type-reactts'
import ruby from '@iconify-icons/vscode-icons/file-type-ruby'
import rust from '@iconify-icons/vscode-icons/file-type-rust'
import scss from '@iconify-icons/vscode-icons/file-type-scss'
import shell from '@iconify-icons/vscode-icons/file-type-shell'
import sql from '@iconify-icons/vscode-icons/file-type-sql'
import svelte from '@iconify-icons/vscode-icons/file-type-svelte'
import svg from '@iconify-icons/vscode-icons/file-type-svg'
import tailwind from '@iconify-icons/vscode-icons/file-type-tailwind'
import text from '@iconify-icons/vscode-icons/file-type-text'
import toml from '@iconify-icons/vscode-icons/file-type-toml'
import tsconfig from '@iconify-icons/vscode-icons/file-type-tsconfig'
import ts from '@iconify-icons/vscode-icons/file-type-typescript-official'
import video from '@iconify-icons/vscode-icons/file-type-video'
import vite from '@iconify-icons/vscode-icons/file-type-vite'
import vue from '@iconify-icons/vscode-icons/file-type-vue'
import word from '@iconify-icons/vscode-icons/file-type-word'
import xml from '@iconify-icons/vscode-icons/file-type-xml'
import yaml from '@iconify-icons/vscode-icons/file-type-yaml'
import yarn from '@iconify-icons/vscode-icons/file-type-yarn'
import zip from '@iconify-icons/vscode-icons/file-type-zip'

export const FILE_ICON = defaultFile
export const FOLDER_ICONS = { closed: defaultFolder, open: defaultFolderOpened } as const

/** Exact (lower-case) file names first: they beat the extension. */
export const ICON_BY_NAME: Readonly<Record<string, IconifyIcon>> = {
  'package.json': npm,
  'package-lock.json': npm,
  'pnpm-lock.yaml': pnpm,
  'pnpm-workspace.yaml': pnpm,
  'bun.lock': bun,
  'bun.lockb': bun,
  'bunfig.toml': bun,
  'yarn.lock': yarn,
  '.yarnrc.yml': yarn,
  '.editorconfig': config,
  '.npmrc': npm,
  'tsconfig.json': tsconfig,
  '.gitignore': git,
  '.gitattributes': git,
  '.gitmodules': git,
  dockerfile: docker,
  '.dockerignore': docker,
  'docker-compose.yml': docker,
  'compose.yaml': docker,
  '.env': dotenv,
  '.env.local': dotenv,
  '.env.example': dotenv,
  'eslint.config.js': eslint,
  'eslint.config.mjs': eslint,
  '.eslintrc.json': eslint,
  '.prettierrc': prettier,
  'prettier.config.js': prettier,
  'tailwind.config.ts': tailwind,
  'tailwind.config.js': tailwind,
  license: license,
  'license.md': license,
}

export const ICON_BY_EXTENSION: Readonly<Record<string, IconifyIcon>> = {
  ts: ts,
  mts: ts,
  cts: ts,
  tsx: reactts,
  js: js,
  mjs: js,
  cjs: js,
  jsx: reactjs,
  json: json,
  jsonc: json,
  css: css,
  scss: scss,
  sass: scss,
  less: css,
  html: html,
  htm: html,
  md: markdown,
  mdx: markdown,
  py: python,
  rs: rust,
  go: go,
  rb: ruby,
  java: java,
  c: c,
  h: c,
  cc: cpp,
  cpp: cpp,
  hpp: cpp,
  sh: shell,
  bash: shell,
  zsh: shell,
  yml: yaml,
  yaml: yaml,
  toml: toml,
  sql: sql,
  graphql: graphql,
  gql: graphql,
  prisma: prisma,
  svg: svg,
  png: image,
  jpg: image,
  jpeg: image,
  gif: image,
  webp: image,
  avif: image,
  ico: image,
  bmp: image,
  heic: image,
  tif: image,
  tiff: image,
  mp4: video,
  mov: video,
  webm: video,
  mkv: video,
  avi: video,
  m4v: video,
  mp3: audio,
  wav: audio,
  ogg: audio,
  flac: audio,
  m4a: audio,
  aac: audio,
  pdf: pdf,
  doc: word,
  docx: word,
  odt: word,
  rtf: word,
  xls: excel,
  xlsx: excel,
  ods: excel,
  ppt: powerpoint,
  pptx: powerpoint,
  odp: powerpoint,
  csv: csv,
  tsv: csv,
  xml: xml,
  ini: ini,
  conf: config,
  cfg: config,
  env: dotenv,
  diff: diff,
  patch: diff,
  pem: cert,
  crt: cert,
  cer: cert,
  key: key,
  ttf: font,
  otf: font,
  woff: font,
  woff2: font,
  zip: zip,
  gz: zip,
  tgz: zip,
  tar: zip,
  bz2: zip,
  xz: zip,
  '7z': zip,
  rar: zip,
  wasm: binary,
  bin: binary,
  exe: binary,
  so: binary,
  dylib: binary,
  php: php,
  vue: vue,
  svelte: svelte,
  astro: astro,
  txt: text,
  log: log,
}

/** Vite config files share a pattern (`vite.config.*`). */
export const VITE_ICON = vite
