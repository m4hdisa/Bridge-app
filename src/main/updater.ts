// Checks GitHub Releases for a newer Bridge and installs it when the user asks.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, chmodSync, constants, createWriteStream, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, net } from 'electron'
import type { UpdateStatus } from '../shared/types'
import { isNewer, pickAsset } from '../shared/version'
import { LINUX } from './platform'

const REPO = 'm4hdisa/Bridge-app'

interface GithubRelease {
  tag_name: string
  name?: string
  body?: string
  html_url: string
  draft?: boolean
  prerelease?: boolean
  /** `digest`: "sha256:..." */
  assets: { name: string; browser_download_url: string; size: number; digest?: string }[]
}

/** The AppImage file Bridge runs from, when its folder lets Bridge put a new one in its place. */
function ownAppImage(): string | undefined {
  const file = process.env.APPIMAGE
  try {
    if (!file) return undefined
    accessSync(dirname(file), constants.W_OK)
    return file
  } catch {
    return undefined
  }
}

/** Asks GitHub for the latest release. Returns the update when it is newer than this build. */
export async function checkForUpdate(current = app.getVersion()): Promise<UpdateStatus> {
  // net.fetch uses Chromium's network stack, so it follows the system's proxy settings.
  const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Bridge/${current}` }
  })
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}`)
  const r = (await res.json()) as GithubRelease
  const version = r.tag_name.replace(/^v/, '')
  const { asset, none } = pickAsset(r.assets, LINUX, !!ownAppImage())
  if (none || !isNewer(version, current)) return { state: 'latest', current, checkedAt: Date.now() }
  return {
    state: 'available',
    current,
    checkedAt: Date.now(),
    update: { version, title: r.name || `Bridge ${version}`, notes: r.body || '', pageUrl: r.html_url, installerUrl: asset?.browser_download_url, size: asset?.size, sha256: asset?.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1].toLowerCase() }
  }
}

/** Downloads the installer into the temp folder (a new AppImage beside the old one), reporting progress from 0 to 1. */
export async function downloadInstaller(url: string, onProgress: (fraction: number) => void, sha256?: string): Promise<string> {
  const res = await net.fetch(url)
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`)
  const total = Number(res.headers.get('content-length')) || 0
  const own = LINUX ? ownAppImage() : undefined
  const file = own ? `${own}.new` : join(app.getPath('temp'), `Bridge-Setup-${Date.now()}.exe`)
  const hash = createHash('sha256')
  const out = createWriteStream(file)
  let received = 0
  const reader = res.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.length
      hash.update(value)
      if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()))
      if (total) onProgress(received / total)
    }
  } finally {
    await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())))
  }
  const problem = total && received !== total ? 'Download was cut off; try again' : sha256 && hash.digest('hex') !== sha256 ? 'The downloaded file is damaged; try again' : undefined
  if (problem) {
    rmSync(file, { force: true })
    throw new Error(problem)
  }
  return file
}

/**
 * Runs the installer silently over the current install and starts Bridge again afterwards
 * (electron-builder's NSIS supports /S and --force-run). The caller quits the app right after.
 * On Linux the new AppImage takes the old one's place, and starts when this one has ended.
 */
export function runInstaller(file: string): void {
  if (LINUX) {
    const own = process.env.APPIMAGE!
    chmodSync(file, 0o755)
    renameSync(file, own)
    app.relaunch({ execPath: own, args: [] })
    return
  }
  spawn(file, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref()
}
