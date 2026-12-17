// How good a config from a public list is for everyday use, from what Bridge measured when it found it and
// from its last ping. The Servers page sorts by it and Auto picks by it, so both agree.

/** What was measured through a public config when Bridge found it. */
export interface PublicMeasured {
  downMbps?: number
  /** 0 when a small upload didn't get through in time. */
  upMbps?: number
  /** The country it leaves from. */
  exit?: string
  /** How much one request's time differs from the next one's. */
  jitterMs?: number
  /** Requests sent over a while, and how many got no answer. */
  probes?: number
  lost?: number
  /** Of the blocked sites people connect for, how many opened. */
  sites?: { ok: number; of: number }
}

/** More speed than this hardly shows. */
const ENOUGH_MBPS = 50
/** An upload slower than this holds back calls, sending files and even opening pages. */
const ENOUGH_UP_MBPS = 4
/** A ping worse than this makes pages crawl whatever the speed. */
const SLOW_PING_MS = 1500

/**
 * Its speed, less the longer and the less evenly requests take, less for every one that got lost, every
 * site that didn't open and an upload that is held back. 0 when it doesn't answer.
 */
export function publicScore(s: { latency?: number; publicConfig?: PublicMeasured }): number {
  if (s.latency === undefined || s.latency < 0) return 0
  const m = s.publicConfig ?? {}
  // Without a reading it still ranks by its ping, under the ones that were measured.
  const speed = Math.min(m.downMbps ?? 0.2, ENOUGH_MBPS)
  const kept = m.probes ? 1 - (m.lost ?? 0) / m.probes : 1
  const open = m.sites?.of ? Math.max(m.sites.ok / m.sites.of, 0.05) : 1
  const up = m.upMbps === undefined ? 1 : Math.max(Math.min(m.upMbps / ENOUGH_UP_MBPS, 1), 0.15)
  return up * (speed / (1 + (s.latency + (m.jitterMs ?? 0)) / 400)) * kept ** 3 * open * (s.latency > SLOW_PING_MS ? 0.1 : 1)
}

/** Best first; the ones that don't answer go last, otherwise as they came. */
export function byPublicScore<T extends { latency?: number; publicConfig?: PublicMeasured }>(list: T[]): T[] {
  const rank = (s: T) => (s.latency !== undefined && s.latency < 0 ? -1 : publicScore(s))
  return list.map((s, i) => ({ s, i })).sort((a, b) => rank(b.s) - rank(a.s) || a.i - b.i).map((e) => e.s)
}
