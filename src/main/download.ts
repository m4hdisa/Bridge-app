// Downloads a big file that may have to change its way halfway: what is there already is kept, and the
// next way only fetches the rest.
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream, existsSync, rmSync, statSync } from 'node:fs'

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

export interface DownloadOptions {
  /** From GitHub, in hex. A file that doesn't match is deleted. */
  sha256?: string
  size?: number
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  /** Nothing for this long, and the way counts as stuck. */
  stallMs?: number
}

export function sha256Of(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject)
  })
}

function within<T>(p: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const end = () => (clearTimeout(timer), signal?.removeEventListener('abort', aborted))
    const aborted = () => (end(), reject(new Error('Cancelled')))
    const timer = setTimeout(() => (end(), reject(new Error(`nothing arrived for ${Math.round(ms / 1000)} s`))), ms)
    if (signal?.aborted) return aborted()
    signal?.addEventListener('abort', aborted)
    p.then(
      (v) => (end(), resolve(v)),
      (e) => (end(), reject(e))
    )
  })
}

/** Adds to `file` what is missing of it. Throws when the way stops; calling it again goes on from there. */
export async function downloadTo(url: string, file: string, get: Fetcher, o: DownloadOptions = {}): Promise<void> {
  const stall = o.stallMs ?? 30_000
  let have = existsSync(file) ? statSync(file).size : 0
  if (o.size && have > o.size) rmSync(file), (have = 0)
  if (!o.size || have < o.size) {
    const res = await within(get(url, have ? { headers: { Range: `bytes=${have}-` } } : {}), stall, o.signal)
    // Asked for the rest but given all of it: from the start again.
    if (res.status === 200) have = 0
    else if (res.status !== 206) {
      // 416: what is here already doesn't fit the file there.
      if (res.status === 416) rmSync(file, { force: true })
      throw new Error(`HTTP ${res.status}`)
    }
    if (!res.body) throw new Error('no answer')
    const total = o.size ?? have + (Number(res.headers.get('content-length')) || 0)
    const out = createWriteStream(file, { flags: have ? 'a' : 'w' })
    // A full disk, for example; also caught here when it comes while the next piece is awaited.
    let failed: Error | undefined
    out.on('error', (e) => (failed = e))
    const reader = res.body.getReader()
    try {
      for (;;) {
        const { done, value } = await within(reader.read(), stall, o.signal)
        if (done) break
        have += value.length
        if (!out.write(value)) await once(out, 'drain')
        if (failed) throw failed
        if (total) o.onProgress?.(Math.min(1, have / total))
      }
    } finally {
      void reader.cancel().catch(() => undefined)
      await new Promise<void>((resolve) => (failed ? resolve() : out.end(() => resolve())))
    }
    if (total && have !== total) throw new Error('the download was cut off')
  }
  if (o.sha256 && (await sha256Of(file)) !== o.sha256.toLowerCase()) {
    rmSync(file, { force: true })
    throw new Error("the file isn't the one GitHub published, so Bridge deleted it")
  }
}
