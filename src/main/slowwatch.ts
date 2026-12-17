// Notices that the public config in use still answers, but badly: that is how most of them go, and the
// failover in index.ts only sees the ones that stop. It judges by the health check that runs anyway.

export interface SlowSample {
  at: number
  /** How long the check took through the server; undefined when it got no answer. */
  ms?: number
  /** Bytes per second coming in meanwhile. */
  down: number
  /** The computer's own internet at that moment. */
  internet?: { ok: boolean; ms?: number }
}

const WINDOW_MS = 45_000
const COVERED_MS = 30_000
const MIN_SAMPLES = 8
/** Slow is worse than this, and this many times worse than the config's own ping. */
const SLOW_MS = 1500
const TIMES_WORSE = 3
const LOST_SHARE = 0.3
/** A check waits its turn behind a download, so it says nothing about the server; nor is a server that carries this much slow. */
const BUSY_BYTES = 300_000
/** Own internet this slow explains a slow server. */
const INTERNET_SLOW_MS = 600
/** Moving drops open connections, so not again soon. */
const REST_MS = 5 * 60_000

export class SlowWatch {
  private id?: string
  private seen: SlowSample[] = []
  private restUntil = 0

  /** Adds a health check of server `id`, whose ping is usually `usual`. Says what is wrong once it has been slow for a while. */
  note(id: string, usual: number | undefined, s: SlowSample): { why: string; ms: number } | undefined {
    if (id !== this.id) {
      this.id = id
      this.seen = []
    }
    if (s.down >= BUSY_BYTES || (s.internet && (!s.internet.ok || (s.internet.ms ?? 0) > INTERNET_SLOW_MS))) {
      // What came before can't be joined to what comes after.
      this.seen = []
      return undefined
    }
    this.seen = [...this.seen.filter((x) => s.at - x.at <= WINDOW_MS), s]
    if (s.at < this.restUntil || this.seen.length < MIN_SAMPLES || s.at - this.seen[0].at < COVERED_MS) return undefined
    const times = this.seen.flatMap((x) => (x.ms === undefined ? [] : [x.ms])).sort((a, b) => a - b)
    const lost = this.seen.length - times.length
    const ms = times[Math.floor(times.length / 2)] ?? Infinity
    if (lost / this.seen.length >= LOST_SHARE) return { why: `${lost} of its last ${this.seen.length} checks got no answer`, ms }
    if (ms > Math.max(SLOW_MS, (usual && usual > 0 ? usual : 0) * TIMES_WORSE)) return { why: `answers take ${ms} ms`, ms }
    return undefined
  }

  /** Something was done about it, or nothing could be: not again for a while. */
  rest(now: number): void {
    this.restUntil = now + REST_MS
    this.seen = []
  }
}
