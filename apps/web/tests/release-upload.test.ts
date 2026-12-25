/**
 * A release's upload to dl.localix.ai (`.github/wrangler/release-upload.sh`), run whole against a
 * bucket in a folder, with a made-up wrangler that writes into it (LS-CI-2, LS-SEC-6): what broke
 * halfway is finished by a re-run, a version's file is never replaced by other bytes, and the
 * newest version named there is never taken back to an older one.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const script = join(import.meta.dir, '../../../.github/wrangler/release-upload.sh')

// The first run of a script just written waits for the system to look at it.
setDefaultTimeout(30_000)

/** Puts one file as wrangler does, says its key, and breaks at the key BREAKS_AT names. */
const WRANGLER = `#!/bin/sh
[ "$1 $2 $3" = "r2 object put" ] || exit 64
key="\${4#bucket/}"
[ "$key" != "$BREAKS_AT" ] || { echo "the network broke" >&2; exit 1; }
mkdir -p "$BUCKET/$(dirname "$key")"
cp "\${5#--file=}" "$BUCKET/$key"
echo "$key" >> "$PUTS"
`

interface Stand {
  /** Runs the upload; answers the keys it put, in order, and how it ended. */
  readonly upload: (
    product: string,
    version: string,
    breaksAt?: string,
  ) => Promise<{ code: number; puts: string[]; said: string }>
  /** Writes a file of the release about to go up. */
  readonly release: (files: Record<string, string>) => void
  /** Writes a file of the bucket. */
  readonly holds: (files: Record<string, string>) => void
  readonly held: (key: string) => string
}

const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})

function write(folder: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), text)
  }
}

function stand(answers?: number): Stand {
  const root = mkdtempSync(join(tmpdir(), 'release-upload-'))
  const [bucket, files, puts] = [join(root, 'bucket'), join(root, 'files'), join(root, 'puts')]
  writeFileSync(join(root, 'wrangler'), WRANGLER, { mode: 0o755 })
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request) => {
      const at = join(bucket, new URL(request.url).pathname)
      if (answers !== undefined) return new Response('no', { status: answers })
      return existsSync(at) ? new Response(Bun.file(at)) : new Response('no', { status: 404 })
    },
  })
  ends.push(() => {
    void server.stop(true)
    rmSync(root, { recursive: true, force: true })
  })
  return {
    release: (named) => write(files, named),
    holds: (named) => write(bucket, named),
    held: (key) => readFileSync(join(bucket, key), 'utf8'),
    upload: async (product, version, breaksAt = '') => {
      writeFileSync(puts, '')
      const run = Bun.spawn([script, product, version, files], {
        env: {
          PATH: process.env['PATH'] ?? '',
          WRANGLER: join(root, 'wrangler'),
          BUCKET: bucket,
          PUTS: puts,
          BREAKS_AT: breaksAt,
          R2_BUCKET: 'bucket',
          DOWNLOADS: `http://127.0.0.1:${server.port}`,
          CLOUDFLARE_API_TOKEN: 'made-up',
          CLOUDFLARE_ACCOUNT_ID: 'made-up',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const said = await new Response(run.stderr).text()
      const code = await run.exited
      return { code, said, puts: readFileSync(puts, 'utf8').split('\n').filter(Boolean) }
    },
  }
}

const manifest = (version: string): string =>
  JSON.stringify({ format: 2, apps: { 'darwin-aarch64': { version } } })

describe("the app's upload", () => {
  const app = 'localix-code/app'
  const files = {
    'Localix-Code-macos.zip': 'the zip',
    'Localix-Code-android.apk': 'the apk',
    'manifest.json': manifest('1.2.0'),
    'manifest.json.sig': 'signed',
  }

  test("puts the version's files, then the signed manifest last", async () => {
    const { release, holds, upload } = stand()
    release(files)
    holds({ [`${app}/manifest.json`]: manifest('1.1.0') })
    const { code, puts } = await upload('app', '1.2.0')
    expect(code).toBe(0)
    expect(puts).toEqual([
      `${app}/1.2.0/Localix-Code-macos.zip`,
      `${app}/1.2.0/Localix-Code-android.apk`,
      `${app}/manifest.json.sig`,
      `${app}/manifest.json`,
    ])
  })

  test('takes a release of the Mac alone', async () => {
    const { release, upload } = stand()
    const { 'Localix-Code-android.apk': _apk, ...mac } = files
    release(mac)
    const { code, puts } = await upload('app', '1.2.0')
    expect(code).toBe(0)
    expect(puts).toHaveLength(3)
  })

  test('broken after the first file, is finished by a re-run', async () => {
    const { release, held, upload } = stand()
    release(files)
    const broken = await upload('app', '1.2.0', `${app}/1.2.0/Localix-Code-android.apk`)
    expect(broken.code).not.toBe(0)
    expect(broken.puts).toEqual([`${app}/1.2.0/Localix-Code-macos.zip`])
    const again = await upload('app', '1.2.0')
    expect(again.said).toBe('')
    expect(again.code).toBe(0)
    expect(again.puts).not.toContain(`${app}/1.2.0/Localix-Code-macos.zip`)
    expect(held(`${app}/manifest.json`)).toBe(manifest('1.2.0'))
  })

  test("never replaces a version's file: other bytes there stop it before anything goes up", async () => {
    const { release, holds, upload } = stand()
    release(files)
    holds({ [`${app}/1.2.0/Localix-Code-android.apk`]: 'another apk' })
    const { code, puts, said } = await upload('app', '1.2.0')
    expect(code).toBe(1)
    expect(puts).toEqual([])
    expect(said).toContain('never replaced')
  })

  test('of an older release, run again, leaves the newer manifest where it is', async () => {
    const { release, holds, upload } = stand()
    release(files)
    holds({
      [`${app}/1.2.0/Localix-Code-macos.zip`]: 'the zip',
      [`${app}/1.2.0/Localix-Code-android.apk`]: 'the apk',
      [`${app}/manifest.json`]: manifest('1.10.0'),
    })
    const { code, puts, said } = await upload('app', '1.2.0')
    expect(code).toBe(1)
    expect(puts).toEqual([])
    expect(said).toContain('1.10.0 is out already')
  })

  test('puts nothing when the address does not say what is there', async () => {
    const { release, upload } = stand(503)
    release(files)
    const { code, puts } = await upload('app', '1.2.0')
    expect(code).toBe(1)
    expect(puts).toEqual([])
  })
})

describe("the daemon's upload", () => {
  const files = {
    'localixd-1.2.0-aarch64-apple-darwin.gz': 'mac',
    'localixd-1.2.0-x86_64-unknown-linux-musl.gz': 'linux',
    'THIRD_PARTY_NOTICES.txt': 'notices',
    SHA256SUMS: 'sums',
    'SHA256SUMS.sig': 'signed',
    'install.sh': 'installer',
    latest: '1.2.0\n',
  }

  test("puts the version's folder, its sums last in it, then the installer and `latest`", async () => {
    const { release, holds, upload } = stand()
    release(files)
    holds({ 'localixd/latest': '1.1.0\n' })
    const { code, puts } = await upload('localixd', '1.2.0')
    expect(code).toBe(0)
    expect(puts).toEqual([
      'localixd/1.2.0/localixd-1.2.0-aarch64-apple-darwin.gz',
      'localixd/1.2.0/localixd-1.2.0-x86_64-unknown-linux-musl.gz',
      'localixd/1.2.0/THIRD_PARTY_NOTICES.txt',
      'localixd/1.2.0/SHA256SUMS.sig',
      'localixd/1.2.0/SHA256SUMS',
      'install.sh',
      'localixd/latest',
    ])
  })

  test.each(['install.sh', 'localixd/latest'])(
    'broken at %s, after the sums went up, is finished by a re-run',
    async (at) => {
      const { release, holds, held, upload } = stand()
      release(files)
      holds({ 'localixd/latest': '1.1.0\n' })
      expect((await upload('localixd', '1.2.0', at)).code).not.toBe(0)
      const again = await upload('localixd', '1.2.0')
      expect(again.code).toBe(0)
      expect(again.puts).toEqual(['install.sh', 'localixd/latest'])
      expect(held('localixd/latest')).toBe('1.2.0\n')
    },
  )

  const mac = 'localixd/1.2.0/localixd-1.2.0-aarch64-apple-darwin.gz'

  test("broken inside the version's folder, is finished by a re-run", async () => {
    const { release, upload } = stand()
    release(files)
    const at = 'localixd/1.2.0/localixd-1.2.0-x86_64-unknown-linux-musl.gz'
    expect((await upload('localixd', '1.2.0', at)).puts).toEqual([mac])
    const again = await upload('localixd', '1.2.0')
    expect(again.code).toBe(0)
    expect(again.puts[0]).toBe(at)
    expect(again.puts).not.toContain(mac)
  })

  test('built anew after it broke there, stops before anything goes up', async () => {
    const { release, holds, held, upload } = stand()
    release(files)
    holds({ [mac]: 'mac, as the first run built it' })
    const { code, puts, said } = await upload('localixd', '1.2.0')
    expect([code, puts]).toEqual([1, []])
    expect(said).toContain('never replaced')
    expect(held(mac)).toBe('mac, as the first run built it')
  })

  test('never replaces a released version', async () => {
    const { release, holds, upload } = stand()
    release(files)
    holds({ 'localixd/1.2.0/SHA256SUMS': 'other sums' })
    const { code, puts } = await upload('localixd', '1.2.0')
    expect(code).toBe(1)
    expect(puts).toEqual([])
  })

  test('of an older release, run again, never takes `latest` back', async () => {
    const { release, holds, upload } = stand()
    release(files)
    holds({ 'localixd/1.2.0/SHA256SUMS': 'sums', 'localixd/latest': '1.3.0\n' })
    const { code, puts } = await upload('localixd', '1.2.0')
    expect(code).toBe(1)
    expect(puts).toEqual([])
  })
})
