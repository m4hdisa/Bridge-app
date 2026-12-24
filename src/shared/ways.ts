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
/**
 * What can run inside it: the sites see this one. Lantern dials its servers through the outer one's local
 * SOCKS (its --through, Bridge's small hook inside Lantern's core). Proton VPN is WireGuard (UDP): it goes
 * inside a way whose local SOCKS carries UDP (WARP, Firefox VPN where it can, the user's own configs),
 * through its --relay; it never carries another way itself.
 */
export const INNER_KINDS: WayKind[] = ['warp', 'psiphon', 'lantern', 'firefox', 'opera', 'veepn', 'onevpn', 'vpngate', 'tor', 'proton', 'server']

/** What Proton VPN's WireGuard can go through: ways whose local SOCKS carries UDP (SOCKS5 UDP ASSOCIATE). */
export const PROTON_RELAYS: WayKind[] = ['warp', 'firefox', 'server']

/** Whether `inner` can run inside `outer`. A network inside itself adds nothing. */
export function canNest(outer: Hop, inner: Hop): boolean {
  if (!OUTER_KINDS.includes(outer.kind) || !INNER_KINDS.includes(inner.kind)) return false
  if (inner.kind === 'proton' && !PROTON_RELAYS.includes(outer.kind)) return false
  if (outer.kind === 'server' && inner.kind === 'server') return !!outer.serverId && !!inner.serverId && outer.serverId !== inner.serverId
  return outer.kind !== inner.kind
}

/** What takes the other part of the advanced connection when the one picked doesn't fit with it, in this order. */
const FITS_FIRST: WayKind[] = ['warp', 'opera', 'veepn', 'tor', 'psiphon', 'onevpn', 'firefox']

/**
 * The advanced connection after `picked` is chosen as its relay (`outer`) or its tunnel. Every way can be
 * chosen: the same one as the other part makes the two change places, and one that can't go with the other
 * part (Proton VPN inside a TCP-only relay) changes that part to one that fits, WARP first. Undefined for the
 * other part means it can stay as it is.
 */
export function fitOther(picked: Hop, side: 'outer' | 'inner', other: Hop, before: Hop): Hop | undefined {
  const fits = (h: Hop) => (side === 'outer' ? canNest(picked, h) : canNest(h, picked))
  if (fits(other)) return undefined
  // The same one as the other part: the two change places.
  if (picked.kind === other.kind && fits(before)) return before
  const kind = FITS_FIRST.find((k) => fits({ kind: k }))
  return kind ? { kind } : undefined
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
 * another free way when that doesn't answer, `none` stays on the own line, and a way's kind (or
 * `server:<id>`, one of the user's own configs) always goes through that one.
 */
export type Relay = 'auto' | 'none' | Exclude<WayKind, 'server' | 'lantern' | 'proton' | OwnKind> | `server:${string}`

/** The tunnel a chosen relay opens first, or undefined for `auto` and `none`. */
export function relayHop(relay?: string): Hop | undefined {
  if (!relay || relay === 'auto' || relay === 'none') return undefined
  if (relay.startsWith('server:')) return relay.length > 7 ? { kind: 'server', serverId: relay.slice(7) } : undefined
  return OUTER_KINDS.includes(relay as WayKind) && relay !== 'lantern' && relay !== 'server' ? { kind: relay as WayKind } : undefined
}

/** A relay as saved: `auto`, `none`, a way's kind or `server:<id>`; anything else is undefined. */
export function cleanRelay(r: unknown): Relay | undefined {
  if (r === 'auto' || r === 'none') return r
  return typeof r === 'string' && relayHop(r) ? (r as Relay) : undefined
}

/**
 * The free ways that may carry `kind` when the user picks its relay by hand. Proton VPN only through ways
 * that carry UDP; the rest, Lantern too, through any free way but themselves. The user's own configs come
 * on top of these (see canNest).
 */
export function relayChoices(kind: WayKind): WayKind[] {
  if (kind === 'warp' || kind === 'firefox') return []
  if (kind === 'proton') return PROTON_RELAYS.filter((k) => k !== 'server')
  return ['warp', 'firefox', 'psiphon', 'opera', 'veepn', 'onevpn', 'tor'].filter((k) => k !== kind && canNest({ kind: k as WayKind }, { kind })) as WayKind[]
}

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
 * `here`: what connected this way on this network last time; it goes first, even before the own line, since
 * the own line lost to it then (a way that needed a relay here would otherwise go straight first each time).
 */
export function relayOrder(inner: WayKind, last?: WayKind | 'none', dead?: WayKind | 'none', seen: Partial<Record<WayKind, boolean>> = {}, here?: WayKind | 'none'): (WayKind | 'none')[] {
  // Lantern goes through a relay only when one is chosen: automatic is its own line, exactly as before
  // relays came to it (two Lanterns racing would each spend its daily allowance).
  if (inner === 'lantern') return ['none']
  // Proton VPN is WireGuard (UDP): after the own line, only WARP carries it on its own.
  const all = inner === 'proton' ? (['none', 'warp'] as (WayKind | 'none')[]) : RELAYS.filter((r) => r !== inner)
  const rank = (r: WayKind | 'none') => (r === dead ? 5 : r === here ? -1 : r === 'none' ? 0 : r === last ? 1 : seen[r] ? 2 : seen[r] === undefined ? 3 : 4)
  return all.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r)
}

/**
 * VPN Gate is only tried by itself and inside the fast ways that carry it best: as the outer tunnel the
 * internet provider would see plain OpenVPN, and the test would grow by a third for little.
 */
const ONLY_INSIDE: Partial<Record<WayKind, WayKind[]>> = { vpngate: ['warp', 'firefox', 'opera', 'veepn'], onevpn: ['warp', 'firefox', 'opera', 'veepn'], proton: ['warp'] }

/**
 * "Auto connection": the free ways it tries, in this order, until one connects. Never Firefox VPN, which spends
 * the user's monthly Mozilla data, so that one is only used when chosen. Proton VPN only for someone signed
 * in to it with their own account, and last.
 */
export const AUTO_FREE_ORDER: WayKind[] = ['warp', 'psiphon', 'opera', 'veepn', 'onevpn', 'lantern', 'vpngate', 'tor', 'proton']

/** What Auto connection saw of each free way on one network: when it last connected, when it last didn't, and how many times it didn't since it last did. */
export type AutoSeen = Partial<Record<WayKind, { ok?: number; fail?: number; n?: number }>>
/** A way that connected on a network goes first there for this long; after that it counts for nothing. */
export const AUTO_OK_REMEMBER_MS = 14 * 24 * 3600_000
/** A way that lately didn't connect waits at the end on that network for this long (one that connected there before: after failing twice in a row). */
export const AUTO_FAIL_REMEMBER_MS = 6 * 3600_000

/**
 * The order Auto connection tries the free ways in on one network:
 * 1. the ones that connected there and haven't failed since, the latest first;
 * 2. the ones that connected there but failed once since (one bad moment doesn't undo what was learned);
 * 3. the ones not seen there, the one that connected last anywhere first;
 * 4. last, the ones that lately didn't connect there (one that had connected: twice in a row).
 */
export function autoOrderOn(seen: AutoSeen, now = Date.now(), last?: WayKind): WayKind[] {
  const rank = (k: WayKind): number => {
    const s = seen[k]
    if (!s) return 2
    const okRecent = !!s.ok && now - s.ok < AUTO_OK_REMEMBER_MS
    const failAfter = !!s.fail && s.fail > (s.ok ?? 0)
    const failRecent = failAfter && now - s.fail! < AUTO_FAIL_REMEMBER_MS
    if (okRecent && !failAfter) return 0
    if (okRecent && !(failRecent && (s.n ?? 1) >= 2)) return 1
    return failRecent ? 3 : 2
  }
  const base = autoOrder(last)
  return base.map((k, i) => ({ k, i })).sort((a, b) => rank(a.k) - rank(b.k) || (rank(a.k) < 2 ? (seen[b.k]!.ok ?? 0) - (seen[a.k]!.ok ?? 0) : 0) || a.i - b.i).map((x) => x.k)
}

/** The order "Auto connection" tries them in: the one that worked last first, then the rest in AUTO_FREE_ORDER. */
export function autoOrder(last?: WayKind): WayKind[] {
  const first = last && AUTO_FREE_ORDER.includes(last) ? [last] : []
  return [...first, ...AUTO_FREE_ORDER.filter((k) => k !== last)]
}

/**
 * What the user's own configs go through (Settings.through): '' straight from this computer, 'auto' the
 * free way "Auto connection" finds, or one free way. The way opens first as a local SOCKS port and the config
 * connects inside it.
 */
export type Through = '' | 'auto' | 'warp' | 'firefox' | Exclude<FreeKind, 'proton'>
/** Never Proton VPN: it carries nothing but its own line. */
export const THROUGH_KINDS: WayKind[] = ['warp', 'firefox', ...FREE_KINDS.filter((k) => k !== 'proton')]
export const isThrough = (v: unknown): v is Through => v === '' || v === 'auto' || THROUGH_KINDS.includes(v as WayKind)

/**
 * What one of the user's own configs goes through (ServerProfile.through), over Settings.through: the same
 * values, or `server:<id>`, another of the user's own configs that opens first. Missing follows the setting.
 */
export const isConfigThrough = (v: unknown): v is string => isThrough(v) || (typeof v === 'string' && /^server:.+/.test(v))

/**
 * What the full test tries: each free way alone, and each inside each other. Proton VPN only alone, and only
 * for someone signed in to it. Lantern inside another only inside WARP: each try spends its daily allowance.
 */
export function waysToTest(firefox: boolean, proton = false): Hop[][] {
  const kinds: WayKind[] = ['warp', ...(firefox ? (['firefox'] as const) : []), ...FREE_KINDS.filter((k) => k !== 'proton' || proton)]
  const fits = (outer: WayKind, inner: WayKind) => outer !== inner && outer !== 'proton' && INNER_KINDS.includes(inner) && !ONLY_INSIDE[outer] && (ONLY_INSIDE[inner]?.includes(outer) ?? true) && (inner !== 'lantern' || outer === 'warp')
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
