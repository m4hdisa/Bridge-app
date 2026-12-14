// The online list of server names the SNI finder goes through, shared with Bridge for Android:
// https://github.com/m4hdisa/Bridge-sni, checked every day. Plain text, one name per line, best first.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isHostName } from './warp'

/** Tried in order: GitHub itself, then a mirror for networks that block it. */
export const SNI_LIST_URLS = ['https://raw.githubusercontent.com/m4hdisa/Bridge-sni/main/sni.txt', 'https://cdn.jsdelivr.net/gh/m4hdisa/Bridge-sni@main/sni.txt']
/** Downloaded at most this often. */
export const SNI_LIST_EVERY_MS = 24 * 60 * 60 * 1000
/** How long each address gets. */
export const SNI_LIST_FETCH_MS = 8_000
/** Fewer names than this isn't the list, but a filter's page or a broken file. */
export const SNI_LIST_MIN = 10
export const SNI_LIST_MAX = 500

/** The host names in `text`, in order; empty when it isn't the list. */
export function parseSniList(text: string): string[] {
  const names = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const name = line.trim().toLowerCase()
    if (isHostName(name)) names.add(name)
    if (names.size >= SNI_LIST_MAX) break
  }
  return names.size >= SNI_LIST_MIN ? [...names] : []
}

/** Downloads a text; rejects when it can't. */
export type GetText = (url: string) => Promise<string>

/** The last good copy of the list, or the one that came with the app until there is one. */
export class SniList {
  private refreshing?: Promise<boolean>

  constructor(
    /** Where the last good copy is kept. */
    private file: string,
    /** The copy that came with the app. */
    private bundled: string
  ) {}

  private saved(): { at: number; names: string[] } | undefined {
    try {
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as { at?: unknown; names?: unknown }
      if (typeof s.at !== 'number' || !Array.isArray(s.names)) return undefined
      const names = parseSniList(s.names.join('\n'))
      return names.length ? { at: s.at, names } : undefined
    } catch {
      return undefined
    }
  }

  names(): string[] {
    const saved = this.saved()
    if (saved) return saved.names
    try {
      return parseSniList(readFileSync(this.bundled, 'utf8'))
    } catch {
      return []
    }
  }

  /** Whether the copy is a day old. A date in the future (the clock was wrong) counts as old. */
  old(now = Date.now()): boolean {
    const at = this.saved()?.at
    return at === undefined || now < at || now - at >= SNI_LIST_EVERY_MS
  }

  /** Downloads the list if the copy is old; true when there is a new one. Never rejects. */
  refresh(get: GetText, timeoutMs = SNI_LIST_FETCH_MS): Promise<boolean> {
    if (!this.old()) return Promise.resolve(false)
    this.refreshing ??= this.download(get, timeoutMs).finally(() => (this.refreshing = undefined))
    return this.refreshing
  }

  private async download(get: GetText, timeoutMs: number): Promise<boolean> {
    for (const url of SNI_LIST_URLS) {
      let timer: NodeJS.Timeout | undefined
      try {
        const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)))
        const names = parseSniList(await Promise.race([get(url), late]))
        if (!names.length) continue
        mkdirSync(dirname(this.file), { recursive: true })
        writeFileSync(this.file, JSON.stringify({ at: Date.now(), names }))
        return true
      } catch {
        // Try the next address; the copy there is stays.
      } finally {
        clearTimeout(timer)
      }
    }
    return false
  }
}
