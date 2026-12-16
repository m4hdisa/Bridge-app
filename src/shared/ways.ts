// The free ways in that Bridge can open, alone or one inside another (a combined tunnel).
// Shared by the main process, which opens them, and the window, which draws them.

/** `server` is one of the user's own servers; `psiphon` only runs inside another way. */
export type WayKind = 'warp' | 'firefox' | 'opera' | 'veepn' | 'tor' | 'psiphon' | 'server'

/** One tunnel. `location` is a country code (for Opera and VeePN, their own location code); missing lets the network pick. */
export interface Hop {
  kind: WayKind
  location?: string
  serverId?: string
}

/** The networks that are a card of their own on the Servers page. */
export const FREE_KINDS = ['opera', 'veepn', 'tor'] as const
export type FreeKind = (typeof FREE_KINDS)[number]

/** Names of networks and programs, the same in every language. */
export const WAY_NAMES: Record<Exclude<WayKind, 'server'>, string> = {
  warp: 'WARP',
  firefox: 'Firefox VPN',
  opera: 'Opera',
  veepn: 'VeePN',
  tor: 'Tor',
  psiphon: 'Psiphon'
}

/** What can be the outer tunnel, the one the internet provider sees. */
export const OUTER_KINDS: WayKind[] = ['warp', 'firefox', 'opera', 'veepn', 'tor', 'server']
/** What can run inside it: the sites see this one. */
export const INNER_KINDS: WayKind[] = ['warp', 'psiphon', 'firefox', 'opera', 'veepn', 'tor', 'server']

/** Whether `inner` can run inside `outer`. A network inside itself adds nothing. */
export function canNest(outer: Hop, inner: Hop): boolean {
  if (!OUTER_KINDS.includes(outer.kind) || !INNER_KINDS.includes(inner.kind)) return false
  if (outer.kind === 'server' && inner.kind === 'server') return !!outer.serverId && !!inner.serverId && outer.serverId !== inner.serverId
  return outer.kind !== inner.kind
}

/** Tunnels worth trying first, with the reason in a few words. */
export const WAY_PRESETS: { outer: WayKind; inner: WayKind; why: string }[] = [
  { outer: 'warp', inner: 'opera', why: 'Fast, and leaves from Europe instead of Iran' },
  { outer: 'opera', inner: 'warp', why: 'Filtering sees neither WARP nor its server names' },
  { outer: 'firefox', inner: 'warp', why: 'Filtering sees only Firefox VPN' },
  { outer: 'warp', inner: 'psiphon', why: 'Leaves from the country you pick' },
  { outer: 'tor', inner: 'warp', why: 'For when nearly everything is blocked; slow' },
  { outer: 'warp', inner: 'tor', why: 'Most private; slow' }
]

/** `refused`: the site answered, but doesn't serve this exit. `dead`: nothing came back. */
export interface SiteCheck {
  name: string
  state: 'ok' | 'refused' | 'dead'
}

/** One way the full test tried. */
export interface WayTry {
  hops: Hop[]
  /** The name of the user's own server, for a `server` hop. */
  name?: string
  /**
   * `cut`: it carried traffic, then stopped within half a minute. `answered`: one of the user's own
   * servers that answered, but wasn't among the fastest, which alone get the long test.
   */
  state: 'waiting' | 'connecting' | 'measuring' | 'holding' | 'ok' | 'answered' | 'cut' | 'fail'
  /** How long it took to open. */
  readyMs?: number
  /** A request's time through it (the middle of several), and how much that varies. */
  pingMs?: number
  jitterMs?: number
  mbps?: number
  upMbps?: number
  /** The country it leaves from. */
  exit?: string
  sites?: SiteCheck[]
  /** Calls and games: whether UDP passes. */
  udp?: boolean
  /** Requests over the half minute it was watched, and how many got no answer. */
  probes?: number
  lost?: number
  /** The way that opened, when there are several into the same network (WARP over HTTP/3 or HTTP/2, Tor over bridges). */
  via?: string
  /** It failed the first time and was tried once more. */
  again?: boolean
  error?: string
}

export interface WayTest {
  running: boolean
  startedAt: number
  finishedAt?: number
  tries: WayTry[]
  /** What the test does besides the ways themselves: checking the user's own servers first, opening the winner once more at the end. */
  step?: 'servers' | 'confirm'
  /** The best way was closed, opened again from nothing, and still worked. */
  confirmed?: boolean
  /** Index in `tries` of the one Bridge chose. */
  best?: number
  error?: string
}

export function hopsKey(hops: Hop[]): string {
  return hops.map((h) => `${h.kind}${h.serverId ? `:${h.serverId}` : ''}${h.location ? `@${h.location}` : ''}`).join('>')
}

/**
 * How good a way is for everyday use: its speed, less the longer each request takes (above 50 Mbps more
 * speed hardly shows), less for every site that didn't open and every request that got lost, and a little
 * more when calls and games pass too.
 */
export function wayScore(t: WayTry): number {
  if (t.state !== 'ok' || t.pingMs === undefined) return 0
  const speed = Math.min(t.mbps ?? 0.2, 50)
  const open = t.sites?.length ? t.sites.reduce((n, s) => n + (s.state === 'ok' ? 1 : s.state === 'refused' ? 0.3 : 0), 0) / t.sites.length : 1
  const kept = t.probes ? 1 - (t.lost ?? 0) / t.probes : 1
  return (speed / (1 + (t.pingMs + (t.jitterMs ?? 0)) / 400)) * open * kept ** 3 * (t.udp ? 1.2 : 1)
}

/** The index of the best way that held, or undefined when none did. */
export function bestWay(tries: WayTry[]): number | undefined {
  let best: number | undefined
  for (let i = 0; i < tries.length; i++) if (wayScore(tries[i]) > (best === undefined ? 0 : wayScore(tries[best]))) best = i
  return best
}
