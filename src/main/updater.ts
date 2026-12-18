// Checks GitHub Releases for a newer Bridge and installs it when the user asks.
import { spawn } from 'node:child_process'
import { accessSync, chmodSync, constants, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { UpdateStatus } from '../shared/types'
import { isNewer, linuxVersionOf, pickAsset } from '../shared/version'
import type { Fetcher } from './download'
import { LINUX } from './platform'

const REPO = 'm4hdisa/Bridge-app'

interface GithubRelease {
  tag_name: string
  name?: string
  body?: string
  html_url: string
  draft?: boolean
  prerelease?: boolean
  assets: { name: string; browser_download_url: string; size: number; digest?: string | null }[]
}

export interface Release {
  version: string
  title: string
  notes: string
  pageUrl: string
  installerUrl?: string
  /** The installer's own file name, as published. */
  installerName?: string
  size?: number
  /** What GitHub worked out itself when the file was uploaded. */
  sha256?: string
  /** Linux: the release has no files for Linux, so it isn't offered as an update. */
  none?: boolean
}

/** The AppImage file Bridge runs from, when its folder lets Bridge put a new one in its place. */
export function ownAppImage(): string | undefined {
  const file = process.env.APPIMAGE
  try {
    if (!file) return undefined
    accessSync(dirname(file), constants.W_OK)
    return file
  } catch {
    return undefined
  }
}

/** The latest release, asked over `get`. `forKit`: the installer to take along, which on Linux is the AppImage, whatever this Bridge runs from. */
export async function latestRelease(get: Fetcher, forKit = false): Promise<Release> {
  const res = await get(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Bridge/${app.getVersion()}` }
  })
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}`)
  const r = (await res.json()) as GithubRelease
  // On Linux the version of the Linux files, which count on their own.
  const linux = LINUX ? linuxVersionOf(r.assets) : undefined
  const version = linux ?? r.tag_name.replace(/^v/, '')
  const { asset, none } = pickAsset(r.assets, LINUX, forKit || !!ownAppImage())
  return {
    version,
    title: (!linux && r.name) || `Bridge ${version}`,
    notes: r.body || '',
    pageUrl: r.html_url,
    installerUrl: asset?.browser_download_url,
    installerName: asset?.name,
    size: asset?.size,
    sha256: asset?.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1].toLowerCase(),
    ...(none ? { none } : {})
  }
}

/** Asks GitHub for the latest release. Returns the update when it is newer than this build. */
export async function checkForUpdate(get: Fetcher, current = app.getVersion()): Promise<UpdateStatus> {
  const update = await latestRelease(get)
  const newer = !update.none && isNewer(update.version, current)
  return { state: newer ? 'available' : 'latest', current, checkedAt: Date.now(), ...(newer ? { update } : {}) }
}

/** Where an update is downloaded to: on Linux a new AppImage beside the old one. */
export function updateFile(version: string): string {
  const own = LINUX ? ownAppImage() : undefined
  return own ? `${own}.new` : join(app.getPath('temp'), `Bridge-Setup-${version}.exe`)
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
