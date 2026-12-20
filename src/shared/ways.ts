// The free ways in that Bridge can open, alone or one inside another (a combined tunnel).
// Shared by the main process, which opens them, and the window, which draws them.

/** `server` is one of the user's own servers. */
export type WayKind = 'warp' | 'firefox' | 'opera' | 'veepn' | 'onevpn' | 'vpngate' | 'tor' | 'psiphon' | 'lantern' | 'proton' | 'server' | OwnKind

/**
 * Ways the user sets up once, for days when the free ones don't open: Psiphon through a friend abroad, the
 * user's own script on Google, and a tunnel inside DNS questions to the user's own server.
 */
export const OWN_KINDS = ['friend', 'google', 'dns'] as const
export type OwnKind = (typeof OWN_KINDS)[number]
export const isOwnKind = (kind: string): kind is OwnKind => (OWN_KINDS as readonly string[]).includes(kind)

/** One tunnel. `location` is a country code (for Opera and VeePN, their own location code); missing lets the network pick. */
export interface Hop {
  kind: WayKind
  location?: string
  serverId?: string
}

/** The networks that are a card of their own on the Servers page. */
export const FREE_KINDS = ['psiphon', 'lantern', 'proton', 'opera', 'veepn', 'onevpn', 'vpngate', 'tor'] as const
export type FreeKind = (typeof FREE_KINDS)[number]

/** Names of networks and programs, the same in every language. */
export const WAY_NAMES: Record<Exclude<WayKind, 'server'>, string> = {
  warp: 'WARP',
  firefox: 'Firefox VPN',
  opera: 'Opera',
  veepn: 'VeePN',
  onevpn: '1VPN',
  vpngate: 'VPN Gate',
  tor: 'Tor',
  psiphon: 'Psiphon',
  lantern: 'Lantern',
  proton: 'Proton VPN',
  friend: 'Psiphon through a friend',
  google: 'Google relay',
  dns: 'DNS tunnel'
}

/** What can be the outer tunnel, the one the internet provider sees. */
export const OUTER_KINDS: WayKind[] = ['warp', 'firefox', 'psiphon', 'lantern', 'opera', 'veepn', 'onevpn', 'vpngate', 'tor', 'server']
/** What can run inside it: the sites see this one. Not Lantern: its core dials its servers only on this computer's own line. */
export const INNER_KINDS: WayKind[] = ['warp', 'psiphon', 'firefox', 'opera', 'veepn', 'onevpn', 'vpngate', 'tor', 'server']

/**
 * Ways that only go over this computer's own line and never carry another: Lantern's core reaches its
 * servers by itself, and Proton VPN is WireGuard (UDP), which the other tunnels don't carry. Proton VPN is
 * neither an outer tunnel, a relay, nor what the user's own configs go through.
 */
export const ALONE_KINDS: WayKind[] = ['lantern', 'proton']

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

/**
 * What carries a single way to its network: `auto` starts on the computer's own line and moves to
 * another free way when that doesn't answer, `none` stays on the own line.
 */
export type Relay = 'auto' | 'none'

/**
 * The relays `auto` may use, in this order; the first is the computer's own line. Never Firefox VPN,
 * which spends the user's monthly data, so that one is only used when chosen; nor VPN Gate, whose
 * servers belong to volunteers who may log who connects.
 */
const RELAYS: (WayKind | 'none')[] = ['none', 'warp', 'opera', 'veepn', 'tor']

/**
 * The order to try relays in. A way picked by itself goes by itself: the computer's own line always has the
 * first go, then the relay that worked last, then the ones the last full test saw working on this network.
 * The ones it saw failing come after those it didn't try. One that just died, also the own line, waits for the end.
 */
export function relayOrder(inner: WayKind, last?: WayKind | 'none', dead?: WayKind | 'none', seen: Partial<Record<WayKind, boolean>> = {}): (WayKind | 'none')[] {
  // Lantern's core reaches its servers only on this computer's own line; Proton VPN is WireGuard, likewise.
  if (ALONE_KINDS.includes(inner)) return ['none']
  const all = RELAYS.filter((r) => r !== inner)
  const rank = (r: WayKind | 'none') => (r === dead ? 5 : r === 'none' ? 0 : r === last ? 1 : seen[r] ? 2 : seen[r] === undefined ? 3 : 4)
  return all.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r)
}

/**
 * VPN Gate is only tried by itself and inside the fast ways that carry it best: as the outer tunnel the
 * internet provider would see plain OpenVPN, and the test would grow by a third for little.
 */
const ONLY_INSIDE: Partial<Record<WayKind, WayKind[]>> = { vpngate: ['warp', 'firefox', 'opera', 'veepn'], onevpn: ['warp', 'firefox', 'opera', 'veepn'] }

/**
 * "Free, auto": the free ways it tries, in this order, until one connects. Never Firefox VPN, which spends
 * the user's monthly Mozilla data, so that one is only used when chosen. Proton VPN only for someone signed
 * in to it with their own account, and last.
 */
export const AUTO_FREE_ORDER: WayKind[] = ['warp', 'psiphon', 'opera', 'veepn', 'onevpn', 'lantern', 'vpngate', 'tor', 'proton']

/** The order "Free, auto" tries them in: the one that worked last first, then the rest in AUTO_FREE_ORDER. */
export function autoOrder(last?: WayKind): WayKind[] {
  const first = last && AUTO_FREE_ORDER.includes(last) ? [last] : []
  return [...first, ...AUTO_FREE_ORDER.filter((k) => k !== last)]
}

/**
 * What the user's own configs go through (Settings.through): '' straight from this computer, 'auto' the
 * free way "Free, auto" finds, or one free way. The way opens first as a local SOCKS port and the config
 * connects inside it.
 */
export type Through = '' | 'auto' | 'warp' | 'firefox' | Exclude<FreeKind, 'proton'>
/** Never Proton VPN: it carries nothing but its own line (see ALONE_KINDS). */
export const THROUGH_KINDS: WayKind[] = ['warp', 'firefox', ...FREE_KINDS.filter((k) => k !== 'proton')]
export const isThrough = (v: unknown): v is Through => v === '' || v === 'auto' || THROUGH_KINDS.includes(v as WayKind)

/**
 * What the full test tries: each free way alone, and each inside each other. Proton VPN only alone, and only
 * for someone signed in to it.
 */
export function waysToTest(firefox: boolean, proton = false): Hop[][] {
  const kinds: WayKind[] = ['warp', ...(firefox ? (['firefox'] as const) : []), ...FREE_KINDS.filter((k) => k !== 'proton' || proton)]
  const fits = (outer: WayKind, inner: WayKind) => outer !== inner && outer !== 'proton' && INNER_KINDS.includes(inner) && !ONLY_INSIDE[outer] && (ONLY_INSIDE[inner]?.includes(outer) ?? true)
  return [...kinds.map((k): Hop[] => [{ kind: k }]), ...kinds.flatMap((outer) => kinds.filter((k) => fits(outer, k)).map((inner): Hop[] => [{ kind: outer }, { kind: inner }]))]
}

/** `refused`: the site answered, but doesn't serve this exit. `dead`: nothing came back. */
export interface SiteCheck {
  name: string
  state: 'ok' | 'refused' | 'dead'
}

/** One way the full test tried. */
export interface WayTry {
  hops: Hop[]
  /** `cut`: it carried traffic, then stopped while it was watched. `skipped`: enough good ways were found before its turn. */
  state: 'waiting' | 'connecting' | 'measuring' | 'holding' | 'ok' | 'cut' | 'fail' | 'skipped'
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
  /** Its speed wasn't measured: even a fast line couldn't have made it one of the best. */
  slower?: boolean
  /** Requests over the time it was watched, and how many got no answer. */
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
  /** What the test does besides opening the ways: watching the best few, WARP once more with nothing else running, then opening the winner again. */
  step?: 'hold' | 'alone' | 'confirm'
  /** The best way was closed, opened again from nothing, and still worked. */
  confirmed?: boolean
  /** Index in `tries` of the one Bridge chose. */
  best?: number
  error?: string
}

/**
 * A way in words, for where the app's own drawing can't go (the Discord activity): the tunnels really in
 * use, the one sites see first. `relayed`: the outer one was Bridge's pick to get there, not the user's.
 */
export function wayTitle(hops: Hop[], relayed = false): string {
  if (!hops.length) return 'Emergency mode'
  const name = (h: Hop) => (h.kind === 'server' ? 'own server' : WAY_NAMES[h.kind])
  const [inner, ...outer] = [...hops].reverse()
  return [name(inner), ...outer.map(name)].join(relayed ? ' through ' : ' inside ')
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
