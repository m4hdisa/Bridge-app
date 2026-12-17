// Emergency mode: every way out Bridge knows, tried beside each other until one carries traffic, and the
// next one put in its place when that is blocked. sing-box is given one local port for all of them (see
// SwitchPort in steady.ts), so moving to another way neither restarts the VPN nor lets apps out without it.
import { hopsKey, type Hop, type WayKind } from '../shared/ways'
import type { Opened } from './ways'

/** One way emergency mode can take. `name` is for the log. */
export interface Candidate {
  hops: Hop[]
  name: string
}

/** What emergency mode remembers between connects: when each way last worked, and when it last died in use. */
export interface EmergencyMemory {
  ok: Record<string, number>
  dead: Record<string, number>
}

const OK_REMEMBER_MS = 7 * 24 * 3600_000
export const EMERGENCY_DEAD_MS = 10 * 60_000

/**
 * The networks in the order they get their turn: fast ones first, then the ones that are slow or that the
 * user had to set up for the worst days. VPN Gate is last, since its volunteers may note who connects.
 * Firefox VPN isn't here: it spends the user's monthly data, so it is only used when chosen.
 */
const KIND_ORDER: WayKind[] = ['warp', 'server', 'friend', 'psiphon', 'opera', 'veepn', 'tor', 'google', 'dns', 'vpngate']
/** Ways that are only good for messages and pages: while on one, Bridge keeps looking for a better one. */
const SLOW_KINDS: WayKind[] = ['tor', 'google', 'dns', 'vpngate']

export const isSlowWay = (hops: Hop[]): boolean => hops.some((h) => SLOW_KINDS.includes(h.kind))

/** The order to try in: what worked here lately (the latest first), then by network, and what just died at the very end. */
export function emergencyOrder<T extends { hops: Hop[] }>(all: T[], memory: EmergencyMemory, now: number): T[] {
  const rank = (c: T) => {
    const key = hopsKey(c.hops)
    if (now - (memory.dead[key] ?? 0) < EMERGENCY_DEAD_MS) return 2
    return now - (memory.ok[key] ?? 0) < OK_REMEMBER_MS && !isSlowWay(c.hops) ? 0 : 1
  }
  const kind = (c: T) => KIND_ORDER.indexOf(c.hops[c.hops.length - 1].kind)
  return all
    .map((c, i) => ({ c, i, rank: rank(c), at: memory.ok[hopsKey(c.hops)] ?? 0 }))
    .sort((a, b) => a.rank - b.rank || (a.rank === 0 ? b.at - a.at : 0) || kind(a.c) - kind(b.c) || a.i - b.i)
    .map((x) => x.c)
}

export interface RaceHooks {
  /** Opens a way and proves it carries traffic; throws when it doesn't. `halt` turns true once another one won. */
  open: (c: Candidate, halt: () => boolean) => Promise<Opened>
  cancelled: () => boolean
  /** How long the newest one has before the next starts beside it. */
  staggerMs: number
  /** Called when a way starts, with all that are being tried. */
  onTry?: (c: Candidate, running: Candidate[]) => void
  onFail?: (c: Candidate, error: string) => void
}

const pause = (ms: number, until: () => boolean) =>
  new Promise<void>((resolve) => {
    const end = Date.now() + ms
    const tick = () => (until() || Date.now() >= end ? resolve() : void setTimeout(tick, Math.min(100, Math.max(1, end - Date.now()))))
    tick()
  })

/** Starts the ways one after another without waiting for the slow ones; the first that works wins and the others are closed. */
export async function raceWays(all: Candidate[], o: RaceHooks): Promise<{ way: Candidate; opened: Opened } | undefined> {
  let won: { way: Candidate; opened: Opened } | undefined
  const halt = () => !!won || o.cancelled()
  const running = new Set<Candidate>()
  const attempts: Promise<void>[] = []
  for (const c of all) {
    if (halt()) break
    running.add(c)
    o.onTry?.(c, [...running])
    const attempt = (async () => {
      try {
        const opened = await o.open(c, halt)
        if (halt()) await opened.stop().catch(() => undefined)
        else won = { way: c, opened }
      } catch (e) {
        if (!halt()) o.onFail?.(c, e instanceof Error ? e.message : String(e))
      } finally {
        running.delete(c)
      }
    })()
    attempts.push(attempt)
    await Promise.race([attempt, pause(o.staggerMs, halt)])
  }
  const left = Promise.all(attempts)
  await Promise.race([left, pause(Infinity, halt)])
  if (!o.cancelled()) return won
  await won?.opened.stop().catch(() => undefined)
  return undefined
}
