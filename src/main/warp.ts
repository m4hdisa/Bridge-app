// The built-in free WARP server, run by the Aether core (aether.exe, AGPL-3.0, by CluvexStudio:
// https://github.com/CluvexStudio/Aether). Aether finds a Cloudflare WARP gateway that this
// network lets through, opens the tunnel and serves it as a local SOCKS5 proxy; sing-box's
// "proxy" outbound then becomes a SOCKS hop into it, like with Xray:
//   app -> TUN -> sing-box (rules) -> socks 127.0.0.1 -> aether.exe -> Cloudflare WARP
import { randomUUID } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import type { HelloStyle } from './hello'
import { WARP_METHODS, type ServerProfile, type WarpFastWay, type WarpFirefox, type WarpFound, type WarpMethod, type WarpOptions, type WarpSpeedTry } from '../shared/types'

/** Name of the identity file Aether keeps beside `--config` (its WARP account); keep it, or Cloudflare rate-limits new sign-ups. */
export const WARP_IDENTITY_FILE = 'aether-masque.toml'
/** WireGuard's account: one of its own, since an account takes either a MASQUE key or a WireGuard one. */
export const WARP_WG_IDENTITY_FILE = 'aether.toml'

/** The ways over UDP, about twice as fast as HTTP/2: worth a few seconds' wait once another works. */
export const FAST_WARP_METHODS: WarpMethod[] = ['h3', 'wireguard', 'h3-ipv6']
/** Whether the firewall can read a server name in this method's first packets. */
export function showsServerName(method: WarpMethod): boolean {
  return method !== 'wireguard' && method !== 'h2-hidden'
}

export const WARP_SHARE_SCHEME = 'bridge://warp'

/**
 * WARP starter accounts, made every day by Bridge-configs (scripts/warp-accounts.ts) from outside
 * Iran, as share links: GitHub, then a CDN for networks where GitHub's file host is filtered.
 */
export const WARP_STARTER_LIST = [
  'https://raw.githubusercontent.com/m4hdisa/Bridge-configs/main/warp.txt',
  'https://cdn.jsdelivr.net/gh/m4hdisa/Bridge-configs@main/warp.txt'
]
/** Beside the identity file while the account is a public starter one, until the user's own replaces it. */
export const WARP_STARTER_MARK = 'starter-account'
/** Fields of Aether's identity file. A share link carrying anything else isn't one of ours. */
const IDENTITY_FIELDS = new Set(['device_id', 'access_token', 'cert_pem', 'key_pem', 'cert_issued_at', 'ipv4', 'ipv6', 'wg_private_key', 'wg_peer_public_key', 'client_id', 'organization', 'gateway_proxy', 'assigned_endpoint'])
const MAX_IDENTITY_BYTES = 8192

export function newWarpServer(): ServerProfile {
  return {
    id: randomUUID(),
    name: 'Free WARP (Cloudflare)',
    protocol: 'warp',
    server: 'Cloudflare WARP',
    port: 0,
    link: 'warp://free',
    outbound: { type: 'warp' },
    engine: 'aether',
    warp: { method: 'auto' }
  }
}

export function isWarp(s: ServerProfile): boolean {
  return s.engine === 'aether'
}

/** A config saved by "Find configs": one method on one gateway. */
export function newWarpConfig(found: WarpFound): ServerProfile {
  return {
    ...newWarpServer(),
    name: `Free WARP · ${warpLabel(found.method)}${found.exit ? ` · ${found.exit}` : ''}`,
    server: found.peer.replace(/:\d+$/, ''),
    port: Number(found.peer.split(':').pop()) || 0,
    link: `warp://${found.method}@${found.peer}`,
    warp: { method: found.method, peer: found.peer, exit: found.exit, readyMs: found.readyMs, downMbps: found.downMbps, upMbps: found.upMbps }
  }
}

/** True for configs saved by "Find configs" or received as a link (the plain Free WARP server finds its way each time). */
export function isWarpConfig(s: ServerProfile): boolean {
  return isWarp(s) && !!s.warp?.peer
}

/** Only these Cloudflare ranges can be a WARP gateway; a share link can't point Bridge anywhere else. */
function isWarpGateway(peer: string): boolean {
  const v4 = peer.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d{1,5})$/)
  if (v4) {
    const [a, b, c, d, port] = v4.slice(1).map(Number)
    if (c > 255 || d > 255 || port < 1 || port > 65535) return false
    return (a === 162 && b === 159) || (a === 188 && b === 114 && c >= 96 && c <= 111)
  }
  const v6 = peer.match(/^\[(2606:4700:[0-9a-f:]+)\]:(\d{1,5})$/i)
  return !!v6 && Number(v6[2]) >= 1 && Number(v6[2]) <= 65535
}

/** Throws unless `text` is a plain Aether identity file: only its own fields, with a private key. */
function checkIdentity(text: string): void {
  const keys = text.split(/\r?\n/).flatMap((l) => l.match(/^([a-z0-9_]+)\s*=/)?.[1] ?? [])
  const bad = keys.find((k) => !IDENTITY_FIELDS.has(k))
  if (bad) throw new Error(`This link's WARP account has an unknown field (${bad})`)
  for (const field of ['device_id', 'access_token', 'cert_pem', 'key_pem']) {
    if (!keys.includes(field)) throw new Error(`This link's WARP account is missing ${field}`)
  }
}

/**
 * A link that gives someone else a working WARP config inside Bridge: the method, the gateway
 * that worked for the sender (they may have to look for another), and a WARP account of its own,
 * so it also works for someone who can't reach Cloudflare's sign-up service.
 */
export function warpShareLink(warp: WarpOptions, identity: string, name: string): string {
  checkIdentity(identity)
  const query = new URLSearchParams({ m: warp.method })
  if (warp.peer) query.set('p', warp.peer)
  if (warp.exit) query.set('x', warp.exit)
  query.set('a', deflateRawSync(identity).toString('base64url'))
  return `${WARP_SHARE_SCHEME}?${query}#${encodeURIComponent(name)}`
}

export interface ParsedWarpLink {
  warp: WarpOptions
  identity: string
  name: string
}

/** Reads a share link without trusting it: nothing outside WARP's own methods, gateways and account fields gets through. */
export function parseWarpShareLink(link: string): ParsedWarpLink {
  const [body, hash] = link.split('#')
  if (!body.startsWith(`${WARP_SHARE_SCHEME}?`)) throw new Error('Not a Bridge WARP link')
  const query = new URLSearchParams(body.slice(WARP_SHARE_SCHEME.length + 1))
  const method = query.get('m') as WarpOptions['method']
  if (method !== 'auto' && method !== 'auto-foreign' && !WARP_METHODS.some((m) => m.id === method)) throw new Error('This WARP link names an unknown method')
  const peer = query.get('p') || undefined
  if (peer && !isWarpGateway(peer)) throw new Error('This WARP link points at an address outside Cloudflare WARP')
  const exit = query.get('x') || undefined
  if (exit && !/^[A-Z]{2}$/.test(exit)) throw new Error('This WARP link names an unknown exit country')
  let identity: string
  try {
    identity = inflateRawSync(Buffer.from(query.get('a') || '', 'base64url'), { maxOutputLength: MAX_IDENTITY_BYTES }).toString('utf8')
  } catch {
    throw new Error('This WARP link is damaged; ask for it again')
  }
  checkIdentity(identity)
  let name = ''
  try {
    name = decodeURIComponent(hash || '')
  } catch {
    // A broken name doesn't make the config unusable.
  }
  return { warp: { method, peer, exit, shared: true }, identity, name: name.slice(0, 80) }
}

/** The server a share link gives: a WARP config whose account travels in `link`. */
export function warpServerFromLink(link: string): ServerProfile {
  const { warp, name } = parseWarpShareLink(link)
  return {
    ...newWarpServer(),
    name: name || `Free WARP · ${warp.method === 'auto' || warp.method === 'auto-foreign' ? 'Auto' : warpLabel(warp.method)}`,
    server: warp.peer?.replace(/:\d+$/, '') ?? 'Cloudflare WARP',
    port: Number(warp.peer?.split(':').pop()) || 0,
    link,
    warp
  }
}

/** The methods to try, in the order to try them. */
export function warpMethods(options: WarpOptions | undefined): WarpMethod[] {
  const method = options?.method ?? 'auto'
  const fast = WARP_METHODS.filter((m) => m.auto).map((m) => m.id)
  // One MASQUE in MASQUE at a time: two would race to make its second account.
  return method === 'auto' ? fast : method === 'auto-foreign' ? ['gool', 'mim-h2', ...fast] : [method]
}

/** Every method "Find configs" tries at first; the HTTP/3 forms of the two-hop ones follow once their accounts exist. */
export const WARP_FIND_METHODS: WarpMethod[] = ['gool', 'mim-h2', ...WARP_METHODS.filter((m) => m.auto).map((m) => m.id)]

export function warpLabel(method: WarpMethod): string {
  return WARP_METHODS.find((m) => m.id === method)?.label ?? method
}

/**
 * Server names MASQUE can put in its ClientHello, in the order Bridge tries them, in place of
 * Aether's www.cloudflare.com. Since December 2026 Iran's firewall lets an HTTP/2 MASQUE tunnel
 * that names www.cloudflare.com (or speed.cloudflare.com) connect over IPv4, then drops its traffic
 * within seconds. It behaves like a short allow-list, not a block-list: on TCI (2026-12-07) only
 * chatgpt.com, openai.com and stackoverflow.com carried traffic; registry.npmjs.org, gitlab.com,
 * www.canva.com, www.notion.so, www.upwork.com and www.digitalocean.com were cut within 20 s, and
 * claude.ai mostly. A week later www.chess.com, nodejs.org, www.riotgames.com and www.hubspot.com
 * did too, and www.chess.com over IPv6 on Hamrah-e Aval. When the firewall learns the one in use,
 * Bridge moves on to the next (see nextMasqueSni). The same names are always first in Bridge-sni.
 */
export const MASQUE_SNIS = ['www.chess.com', 'chatgpt.com', 'stackoverflow.com', 'www.riotgames.com', 'nodejs.org', 'www.hubspot.com', 'openai.com']

/**
 * What the network test tries: Aether's default first, to show whether this network blocks it,
 * then Bridge's own names, then sites on Cloudflare that passed a TLS check on TCI but haven't
 * carried a tunnel yet (the ones that were cut are left out). A name works only if Cloudflare
 * serves that site; the test finds out which get through here.
 */
export const WARP_SNI_CANDIDATES = [
  'www.cloudflare.com',
  ...MASQUE_SNIS,
  'claude.ai',
  'www.perplexity.ai',
  'www.coursera.org',
  'hcaptcha.com',
  'unpkg.com',
  // Two Iranian sites on Cloudflare (see IRANIAN_SNIS), so the test shows whether home-grown names fare better.
  'torob.com',
  'alibaba.ir'
]

/**
 * Iranian sites that Cloudflare serves at the WARP addresses (checked 2026-12-14: 16 of about 150
 * popular Iranian sites; the rest are on ArvanCloud or Iranian servers, so they can't carry a
 * tunnel). The firewall may let a home-grown name through where it cuts foreign ones.
 */
export const IRANIAN_SNIS = [
  'torob.com',
  'alibaba.ir',
  'sheypoor.com',
  'myket.ir',
  'technolife.ir',
  'jabama.com',
  'ninisite.com',
  'tgju.org',
  'footballi.net',
  'blogfa.com',
  'p30download.ir',
  'beytoote.com',
  'parspack.com',
  'hamyarwp.com',
  'dgkala.com',
  'exir.io'
]

/**
 * What the SNI finder goes through when there is no copy of the online list at all (see
 * snilist.ts): sites served by Cloudflare that Iran's firewall may keep open, related ones to the
 * names that work (OpenAI's and Stack Exchange's other hosts) among them. Names that were cut on
 * TCI are left out.
 */
export const SNI_FINDER_POOL = dedupe([
  ...WARP_SNI_CANDIDATES.filter((n) => n !== 'www.cloudflare.com'),
  ...IRANIAN_SNIS,
  'auth.openai.com',
  'cdn.openai.com',
  'platform.openai.com',
  'sora.com',
  'superuser.com',
  'serverfault.com',
  'askubuntu.com',
  'stackexchange.com',
  'math.stackexchange.com',
  'www.namecheap.com',
  'www.npmjs.com',
  'www.hubspot.com',
  'www.udemy.com',
  'www.patreon.com',
  'www.glassdoor.com',
  'www.wattpad.com',
  'www.grammarly.com',
  'character.ai',
  'poe.com',
  'www.mediafire.com',
  'www.crunchyroll.com',
  'www.khanacademy.org',
  'www.duolingo.com',
  'www.deepl.com'
])

function dedupe(names: string[]): string[] {
  return [...new Set(names)]
}

/**
 * Cloudflare's WARP gateways (the list in Aether's prober.rs; each carried a tunnel on 2026-12-16
 * except the two left out). Aether's own scan always starts with the same four addresses, so tunnels
 * started together met there, and when the firewall blocked one for its name it blocked the others'
 * address with it. Bridge therefore gives each its own.
 */
export const WARP_GATEWAYS: string[] = [
  ...[
    4, 31, 33, 35, 36, 37, 48, 49, 53, 54, 58, 60, 63, 64, 65, 69, 71, 72, 74, 75, 77, 79, 80, 82, 86, 89, 109, 114, 116, 120, 123, 124, 125, 127, 131, 135, 137, 141, 145, 147, 169, 172, 175, 176,
    178, 183, 184, 186, 192, 195, 197, 198, 202, 203, 204, 205, 206, 207, 213, 216, 219, 226, 227, 230, 231, 232, 233, 234, 239, 240, 241, 244, 245, 250
  ].map((n) => `162.159.198.${n}`),
  ...[[34, 39], [41, 79], [81, 162], [164, 254]].flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => `162.159.199.${from + i}`))
]
/** A gateway isn't given to another tunnel for this long, while others are left. */
const GATEWAY_REST_MS = 30 * 60 * 1000
/** How long a tunnel gets on a gateway of its own before the next one, and finally Aether's scan. */
export const WARP_OWN_GATEWAY_MS = 10_000

/** A gateway no other tunnel used lately, marked as used in `used`. */
export function takeGateway(used: Map<string, number>, now = Date.now(), random = Math.random): string {
  const rested = WARP_GATEWAYS.filter((ip) => now - (used.get(ip) ?? -Infinity) >= GATEWAY_REST_MS)
  const from = rested.length ? rested : WARP_GATEWAYS
  const ip = from[Math.floor(random() * from.length)]
  used.set(ip, now)
  return `${ip}:443`
}

/**
 * Where HTTP/3 starts: on Hamrah-e Aval these carry traffic while 162.159.198.1 and 162.159.199.2 don't
 * (t.me/patt_channel_x, 2026-12-17; every port carried a tunnel here the same day). Aether's scan follows.
 */
export const WARP_H3_ADDRESSES = ['162.159.198.2', '162.159.199.1']
export const WARP_H3_PORTS = [443, 8443, 4500, 500, 1701, 4443, 8095]
/** How long HTTP/3 gets on each of two such gateways before the scan. */
export const WARP_H3_GATEWAY_MS = 4_000
/** Two gateways for HTTP/3, one on each address, on different ports; last the address of `inUse`, the gateway of the tunnel that is up. */
export function h3Gateways(inUse?: string, random = Math.random): string[] {
  const ports = WARP_H3_PORTS.filter((p) => !inUse?.endsWith(`:${p}`))
  const used = WARP_H3_ADDRESSES.indexOf(inUse?.split(':')[0] ?? '')
  const first = used >= 0 ? 1 - used : random() < 0.5 ? 0 : 1
  return [first, 1 - first].map((i) => `${WARP_H3_ADDRESSES[i]}:${ports.splice(Math.floor(random() * ports.length), 1)[0]}`)
}

/** The methods that can start on a gateway from WARP_GATEWAYS: one hop, over TCP and IPv4. */
export function takesGateway(method: WarpMethod): boolean {
  return method === 'h2' || method === 'h2-fragment' || method === 'h2-hidden'
}

/** The quick TLS check: how long a name gets, and how many at once (a handshake that works takes well under a second). */
export const SNI_SCREEN_MS = 4_000
export const SNI_SCREEN_PARALLEL = 16
/**
 * The finder's tunnels: how many at once, how long one may take to connect (a name that works
 * connects within seconds), and how many clean names are enough to stop looking.
 */
export const SNI_FINDER_PARALLEL = 6
export const SNI_FINDER_NAME_MS = 30_000
export const SNI_FINDER_ENOUGH = 4
/** A search Bridge starts by itself while connected shares the line with apps, so it goes gently. */
export const SNI_BACKGROUND_PARALLEL = 2
export const SNI_BACKGROUND_SCREEN = 4
/** It gives up once this many names carried nothing and none did: the firewall here cuts them whatever the name. */
export const SNI_HOPELESS_AFTER = 6
/** And then waits this long before looking again. */
export const SNI_HOPELESS_WAIT_MS = 3 * 60 * 60 * 1000
/** A run starts no new names after this long; the next one goes further down the list. */
export const SNI_FINDER_MS = 8 * 60 * 1000
/** Names cut or failed lately are left out of a run, unless fewer than this many would remain. */
export const SNI_FINDER_MIN = 10

/** The network test: a WARP address to reach, and how long each part may take. */
export const WARP_TEST_ADDRESS = '162.159.198.1'
export const WARP_TEST_UDP_MS = 40_000
export const WARP_TEST_NAME_MS = 45_000
export const WARP_TEST_HIDDEN_MS = 20_000
/** The firewall cuts a tunnel with a name it has learned within about 20 s, so each is kept busy this long. */
export const WARP_TEST_PROBE_MS = 30_000
export const WARP_TEST_PROBE_EVERY_MS = 5_000
/** Names tested at once: about three minutes for the whole list. */
export const WARP_TEST_PARALLEL = 4

/** WARP's own gateway over IPv6: Hamrah-e Aval blocks the IPv4 ones and lets this through (2026-12-15). */
export const WARP_TEST_ADDRESS6 = '2606:4700:103::1'

/** How a server name is tried: MASQUE over HTTP/2, over IPv4 or IPv6. The firewall treats them apart. */
export type SniWay = 'h2' | 'h2-ipv6'
/** How many names each way carried and failed so far in a test. */
export type SniTally = Record<SniWay, { ok: number; bad: number }>
/** A way that failed this many names, and carried none, is dropped once the other one carries some. */
const SNI_WAY_GIVE_UP = 6

/** The ways to try the next name, the one that does best on this network first. */
export function orderSniWays(ways: SniWay[], tally: SniTally): SniWay[] {
  const works = ways.some((w) => tally[w].ok > 0)
  return ways
    .filter((w) => !works || tally[w].ok > 0 || tally[w].bad < SNI_WAY_GIVE_UP)
    .sort((a, b) => Number(tally[b].ok > 0) - Number(tally[a].ok > 0) || tally[a].bad - tally[b].bad)
}

/**
 * What the requests through a name's tunnel say. The firewall's cut is for good, so the last one
 * has to be answered; a single one lost on the way (common on mobile internet) doesn't count.
 */
export function sniVerdict(answers: boolean[]): 'works' | 'cut' {
  return answers[answers.length - 1] && answers.filter((ok) => !ok).length <= 1 ? 'works' : 'cut'
}

/** A plain host name such as chatgpt.com: what the user may type as a server name. */
export function isHostName(name: string): boolean {
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(name)
}

/** The name to use now: the one the user picked or Bridge last moved to, or the first. */
export function masqueSni(state: WarpState): string {
  return state.sni && isHostName(state.sni) ? state.sni : (state.sniWorking?.[0] ?? MASQUE_SNIS[0])
}

/** The names to move through, in order: what the last network test found working, then Bridge's own. */
export function masqueSniOrder(state: WarpState): string[] {
  return [...new Set([...(state.sniWorking ?? []), ...MASQUE_SNIS])]
}

/** A name the firewall cut is passed over for this long, while others are left. */
export const SNI_CUT_FORGET_MS = 6 * 60 * 60 * 1000
/** When this few clean names are left, Bridge looks for new ones in the background. */
export const SNI_RESERVE = 1
/** The background search runs at most this often. */
export const SNI_SEARCH_EVERY_MS = 30 * 60 * 1000

/** Whether the firewall cut a tunnel with `name` lately. */
export function sniRecentlyCut(state: WarpState, name: string, now = Date.now()): boolean {
  const at = state.sniCut?.[name]
  return !!at && now - at < SNI_CUT_FORGET_MS
}

/** The names to move through that the firewall hasn't cut lately. */
export function cleanMasqueSnis(state: WarpState, now = Date.now()): string[] {
  return masqueSniOrder(state).filter((n) => !sniRecentlyCut(state, n, now))
}

/** The next name after `current` that wasn't cut lately; when every one was, simply the next. */
export function nextMasqueSni(current: string, state: WarpState = {}, now = Date.now()): string {
  const order = masqueSniOrder(state)
  const from = order.indexOf(current)
  for (let i = 1; i <= order.length; i++) {
    const name = order[(from + i + order.length) % order.length]
    if (name !== current && !sniRecentlyCut(state, name, now)) return name
  }
  return order[(from + 1) % order.length]
}

/** `cut` names marked as cut now, `works` names cleared, and marks older than SNI_CUT_FORGET_MS dropped. */
export function markSnis(state: WarpState, cut: string[], works: string[] = [], now = Date.now()): Record<string, number> | undefined {
  const marks = Object.fromEntries(Object.entries(state.sniCut ?? {}).filter(([n, at]) => now - at < SNI_CUT_FORGET_MS && !works.includes(n)))
  for (const n of cut) marks[n] = now
  return Object.keys(marks).length ? marks : undefined
}

/** Whether `name` didn't get a tunnel at all in an SNI finder run lately. */
function sniRecentlyFailed(state: WarpState, name: string, now: number): boolean {
  const at = state.sniFailed?.[name]
  return !!at && now - at < SNI_CUT_FORGET_MS
}

/** Like markSnis, for the names that didn't pass the TLS check or got no tunnel. */
export function markFailedSnis(state: WarpState, failed: string[], works: string[] = [], now = Date.now()): Record<string, number> | undefined {
  const marks = Object.fromEntries(Object.entries(state.sniFailed ?? {}).filter(([n, at]) => now - at < SNI_CUT_FORGET_MS && !works.includes(n)))
  for (const n of failed) marks[n] = now
  return Object.keys(marks).length ? marks : undefined
}

/**
 * What an SNI finder run goes through, in order: the user's own names, the names that worked
 * before and Bridge's own, then `list`. Of the rest, the ones cut or failed lately are passed
 * over, so each run gets further down the list, unless hardly any would be left; the user's and
 * Bridge's own are tried every time.
 */
export function sniFinderNames(state: WarpState, list: string[], own: string[] = [], now = Date.now()): string[] {
  const all = dedupe([...masqueSniOrder(state), ...(list.length ? list : SNI_FINDER_POOL)])
  const rest = all.filter((n) => !MASQUE_SNIS.includes(n))
  const fresh = new Set(rest.filter((n) => !sniRecentlyCut(state, n, now) && !sniRecentlyFailed(state, n, now)))
  return dedupe([...own, ...(fresh.size < SNI_FINDER_MIN ? all : all.filter((n) => fresh.has(n) || MASQUE_SNIS.includes(n)))])
}

/**
 * A tunnel that stops carrying traffic this soon after connecting was cut for its server name, even
 * when Bridge connects again before Aether has logged enough stalls to say so.
 */
export const WARP_EARLY_DEATH_MS = 3 * 60 * 1000

/**
 * Whether a tunnel that died puts the blame on its server name. With Psiphon inside, or a handshake
 * made abroad, something else may have failed, so only a stall Aether logged counts.
 */
export function nameCutTunnel(t: { sni?: string; wonAt: number; indirect?: boolean; stalled?: boolean }, now = Date.now()): boolean {
  return !!t.sni && now - t.wonAt < WARP_EARLY_DEATH_MS && (!t.indirect || !!t.stalled)
}

/**
 * Aether's log when a MASQUE tunnel that was carrying traffic loses it: what the firewall does to a
 * server name it has learned. Aether reconnects by itself, with the same name, so it never ends.
 */
export const WARP_STALLED = /edge accepts control but drops traffic|keepalive ping failed/
/** This many stalls within WARP_STALL_WINDOW_MS make Bridge move to the next server name. */
export const WARP_STALLS_TO_SWITCH = 2
export const WARP_STALL_WINDOW_MS = 120_000

const METHOD_ARGS: Record<WarpMethod, string[]> = {
  // WireGuard inside a MASQUE (HTTP/2) tunnel. Its WireGuard account is made from inside WARP,
  // so it needs no direct access to the WARP API, and Cloudflare gives it a foreign exit.
  gool: ['--gool', '--h2', '-4'],
  'gool-h3': ['--gool', '--h3', '-4'],
  // A MASQUE tunnel inside a MASQUE one. Its second account is made from inside the first.
  'mim-h2': ['--mim', '--h2', '-4'],
  mim: ['--mim', '--h3', '-4'],
  h3: ['--masque', '--h3', '-4'],
  h2: ['--masque', '--h2', '-4'],
  'h2-fragment': ['--masque', '--h2', '--fragment', '-4'],
  // Through bridge-hello.exe, which hides the server name (see hello.ts).
  'h2-hidden': ['--masque', '--h2', '-4'],
  'h2-ipv6': ['--masque', '--h2', '-6'],
  'h3-ipv6': ['--masque', '--h3', '-6'],
  wireguard: ['--wg', '-4']
}

/**
 * Command line for one attempt. Every question Aether would ask has a flag here, so it
 * never waits for input. `configFile` is Aether's base identity path; its WARP account
 * files are kept beside it.
 */
export function warpArgs(method: WarpMethod, port: number, configFile: string, peer?: string, fresh = false, verifyGateway = false, psiphon?: PsiphonChain, sni = MASQUE_SNIS[0], handoff?: WarpHandoff | WarpProxyStart, upstreamPort?: number): string[] {
  // The handshake moves to this line by QUIC connection migration, so only HTTP/3 over IPv4 can.
  const via = handoff && method === 'h3' ? handoff : undefined
  return [
    ...METHOD_ARGS[method],
    // A saved gateway: no scan. For the two-hop methods it is the outer hop.
    ...(peer ? [method === 'mim' || method === 'mim-h2' ? '--mim-outer' : '--peer', peer] : []),
    // The server name in MASQUE's ClientHello (see MASQUE_SNIS). WireGuard has none.
    ...(method === 'wireguard' ? [] : ['--masque-sni', sni]),
    // A gateway from someone else's link has to prove it really is Cloudflare's.
    ...(verifyGateway ? ['--tls-verify'] : []),
    // Stop at the first gateway that passes real traffic: connecting fast matters more here. With
    // two hops, "verified" keeps them in separate ranges, which is what moves the exit address.
    '--scan',
    prefersForeignExit(method) ? 'verified' : 'turbo',
    // The last working gateway is one file shared by every method; "Find configs" ignores it
    // so each method proves a gateway of its own.
    fresh ? '--no-quick-reconnect' : '--quick-reconnect',
    '--bind',
    `127.0.0.1:${port}`,
    '--config',
    configFile,
    // Two hops are there for the foreign exit, so they refuse an Iranian one and look again. The
    // others take what they get: from Iran that is almost always an address Cloudflare
    // registers in Iran (the traffic still leaves abroad, so filtering is bypassed).
    ...(prefersForeignExit(method) ? ['--exit-loc', '!IR'] : []),
    // Psiphon inside the tunnel, on a port of its own: aether -> WARP -> Psiphon -> the internet.
    ...(psiphon ? ['--psiphon', '--psiphon-bin', psiphon.bin, '--psiphon-bind', `127.0.0.1:${psiphon.port}`, ...(psiphon.region ? ['--psiphon-region', psiphon.region] : [])] : []),
    // Full speed abroad: only the handshake goes through Psiphon in `region`; Aether then refuses
    // an exit anywhere else by itself (its --exit-loc follows the region).
    ...(via && 'region' in via && !psiphon ? ['--handshake-via', via.region, '--psiphon-bin', via.bin] : []),
    // The same through a proxy that already runs here (Firefox VPN), and the whole tunnel through one.
    ...(via && 'proxyPort' in via ? ['--handshake-via', `socks5://127.0.0.1:${via.proxyPort}`] : []),
    ...(upstreamPort ? ['--upstream', `socks5://127.0.0.1:${upstreamPort}`] : [])
  ]
}

/** An exit abroad at full speed (see WARP_FULL_SPEED in shared/types). */
export interface WarpHandoff {
  bin: string
  region: string
}

/** A handshake through the local SOCKS proxy on this port (see WARP_FIREFOX in shared/types). */
export interface WarpProxyStart {
  proxyPort: number
}

/**
 * WARP through Firefox VPN. Mozilla's proxies carry TCP to ports 80, 443, 8080 and 8443 only, which the
 * gateways below and WARP_GATEWAYS answer on. Aether's scan is left out: it asks the gateways over the
 * user's own line with the server name readable, which is just what Firefox VPN is there to hide.
 */
export const WARP_FIREFOX_PEERS = ['162.159.198.2:443', '162.159.198.1:8443', '162.159.198.2:500']
/** The location its handshake leaves from: Iran's lines reach Cloudflare in Frankfurt, and both have to land on one node. */
export const WARP_FIREFOX_COUNTRY = 'DE'
/** How long Firefox VPN may take to connect for this, and one tunnel through it. */
export const WARP_FIREFOX_CONNECT_MS = 40_000
export const WARP_FIREFOX_TUNNEL_MS = 15_000
/** How long it is left alone after it failed. */
export const WARP_FIREFOX_REST_MS = 5 * 60 * 1000
/** After a tunnel that only started through it was cut, the next ones run inside it for this long. */
/** A method this often cut soon after connecting, in WARP_CUTS_WINDOW_MS, goes behind the others. */
export const WARP_CUTS_TO_AVOID = 2
export const WARP_CUTS_WINDOW_MS = 10 * 60 * 1000

/** Psiphon alone, on the computer's own line or through a local SOCKS proxy (another tunnel). `data` is where it keeps its files. */
export function psiphonArgs(port: number, proxyPort: number | undefined, data: string, bin: string, region?: string): string[] {
  return ['--psiphon-only', '--bind', `127.0.0.1:${port}`, ...(proxyPort ? ['--upstream', `socks5://127.0.0.1:${proxyPort}`] : []), '--psiphon-bin', bin, '--psiphon-dir', data, '--config', `${data}.toml`, ...(region ? ['--psiphon-region', region] : [])]
}

export interface PsiphonChain {
  bin: string
  port: number
  /** The country to leave from; Psiphon picks one when missing. */
  region?: string
}

/** Methods whose point is an exit outside Iran; Auto waits a little for them before taking another. */
export function prefersForeignExit(method: WarpMethod): boolean {
  return method === 'gool' || method === 'gool-h3' || method === 'mim' || method === 'mim-h2'
}

/** What Bridge remembers between connects, kept in WARP_STATE_FILE beside Aether's files. */
export interface WarpState {
  /** When Auto last waited for Gool and Gool didn't get through. */
  goolMissedAt?: number
  /** When Auto last waited for HTTP/3 and it didn't get through. */
  h3MissedAt?: number
  /** The WARP account's own free key, from before a WARP+ key replaced it. */
  plusOriginalLicense?: string
  /** The server name MASQUE uses, once Bridge has moved past the first (see MASQUE_SNIS). */
  sni?: string
  /** The user picked `sni` (in the network test); otherwise Bridge did. */
  sniChosen?: boolean
  /** The names the last network test found working on this network, best first. */
  sniWorking?: string[]
  /** When the firewall last cut a tunnel with each name (see SNI_CUT_FORGET_MS). */
  sniCut?: Record<string, number>
  /** When the SNI finder last saw each name fail: no TLS answer, or no tunnel. */
  sniFailed?: Record<string, number>
  /** The fastest way the speed finder found; used while its name is still the one in use (see fastWay). */
  fast?: WarpFastWay
  /** Which way of hiding the name to start with: the one that last worked (see hello.ts). */
  helloStyle?: HelloStyle
  /** The way that last kept working on each network, by its code (see networkCode). */
  networks?: Record<string, WarpWay>
}

/** A way into WARP that carried traffic for WARP_WAY_PROVEN_MS on one network. */
export interface WarpWay {
  method: WarpMethod
  /** The Cloudflare gateway, ip:port. */
  peer: string
  /** The server name in its ClientHello. */
  name: string
  style?: HelloStyle
  /** It went through Firefox VPN. */
  firefox?: WarpFirefox
  at: number
}

/** How long a tunnel has to last before Bridge remembers its way: the firewall's cut comes within about 20 s. */
export const WARP_WAY_PROVEN_MS = 60_000
/** How long the remembered way gets to answer before every way is raced. */
export const WARP_WAY_MS = 10_000
const WARP_NETWORKS_MAX = 12

/** The way that last worked on this network, if it is one of `methods` and its name wasn't cut since. */
export function knownWay(state: WarpState, net: string | undefined, methods: WarpMethod[], now = Date.now()): WarpWay | undefined {
  const way = net ? state.networks?.[net] : undefined
  if (!way?.peer || !way.name) return undefined
  // 0.8.8 went through Firefox VPN by itself and remembered that; now only the user's choice does.
  if (way.firefox) return undefined
  if (!methods.includes(way.method)) return undefined
  // Without a name the firewall can read, a cut one doesn't matter.
  if (!showsServerName(way.method)) return way
  if (sniRecentlyCut(state, way.name, now)) return undefined
  // The user's own choice of name stands.
  return state.sniChosen && masqueSni(state) !== way.name ? undefined : way
}

export function rememberWay(state: WarpState, net: string, way: WarpWay): WarpState {
  const kept = Object.entries(state.networks ?? {})
    .filter(([n]) => n !== net)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, WARP_NETWORKS_MAX - 1)
  return { ...state, networks: Object.fromEntries([[net, way], ...kept]) }
}

export function forgetWay(state: WarpState, net: string | undefined): WarpState {
  if (!net || !state.networks?.[net]) return state
  return { ...state, networks: Object.fromEntries(Object.entries(state.networks).filter(([n]) => n !== net)) }
}

/** The spare tunnel: how long after connecting it starts, when it is first checked, and how often after that. */
export const SPARE_AFTER_MS = 5_000
export const SPARE_FIRST_CHECK_MS = 10_000
export const SPARE_CHECK_MS = 60_000
/** How long a spare may take to connect, and the longest wait before another try when none does. */
export const SPARE_CONNECT_MS = 40_000
export const SPARE_WAIT_MAX_MS = 15 * 60 * 1000
/** After a spare that was up is cut, the next one starts this soon (twice as long each time in a row). */
export const SPARE_AGAIN_MS = 2_000
/** With the tunnel in use already dead: how long each way may take, and how long before Bridge connects all over instead. */
export const SPARE_RESCUE_MS = 15_000
export const WARP_RESCUE_MS = 30_000
/** How long the tunnel in use may miss its health checks before the spare takes over; Bridge connects again after 15 s. */
export const SPARE_AFTER_FAILING_MS = 5_000

/**
 * The ways to try for the spare tunnel, in order: one the firewall has to block separately from the
 * tunnel in use, so one cut doesn't take both. A method the user fixed is kept to.
 */
export function spareMethods(used: WarpMethod, allowed: WarpMethod[]): WarpMethod[] {
  // Two WireGuard tunnels of one account take each other's traffic, so its spare is another way.
  if (used === 'wireguard') return (['h2-hidden', 'h3', 'h2'] as const).filter((m) => allowed.includes(m))
  return dedupe([...(allowed.includes('h2-hidden') ? ['h2-hidden'] : []), used]) as WarpMethod[]
}

/** Puts the methods whose tunnels the firewall kept cutting lately last. `cuts`: when, for each method. */
export function steadyFirst(ways: WarpMethod[], cuts: Map<string, number[]>, now = Date.now()): WarpMethod[] {
  const bad = (w: WarpMethod) => cutOften(w, cuts, now)
  return [...ways.filter((w) => !bad(w)), ...ways.filter(bad)]
}

export function cutOften(method: WarpMethod, cuts: Map<string, number[]>, now = Date.now()): boolean {
  return (cuts.get(method) ?? []).filter((t) => now - t < WARP_CUTS_WINDOW_MS).length >= WARP_CUTS_TO_AVOID
}

/** The same when the tunnel in use is already dead: the fast ways that are left too, since apps are waiting. */
export function rescueMethods(used: WarpMethod, allowed: WarpMethod[]): WarpMethod[] {
  return dedupe([...spareMethods(used, allowed), ...(['h2', 'h3', 'wireguard'] as const).filter((m) => m !== used && allowed.includes(m))]) as WarpMethod[]
}

/**
 * The speed finder's fastest way, while Free WARP still uses its server name: once the firewall
 * learns that name and Bridge moves on (or the user picks another), Fastest races every way again.
 */
export function fastWay(state: WarpState, net?: string): WarpFastWay | undefined {
  const f = state.fast
  // Measured on another network: it says nothing about this one.
  if (f?.net && net && f.net !== net) return undefined
  return f && f.peer && f.name === masqueSni(state) && WARP_METHODS.some((m) => m.id === f.method) ? f : undefined
}

/** How many clean names the speed finder measures (the best ones), and the download it makes with each way. */
export const SPEED_FIND_NAMES = 3
export const SPEED_FIND_MEASURE = { streams: 4, durationMs: 8000, warmupMs: 2000, maxBytes: 25_000_000 }
/** After measuring, the tunnel is kept and pinged this long: the firewall cuts a learned name within about 20 s. */
export const SPEED_FIND_HOLD_MS = 30_000
/** The best way of the first round is tried this many more times, each on the gateway a fresh scan finds. */
export const SPEED_FIND_AGAIN = 2

/**
 * The ways the speed finder measures, in order: HTTP/2 with and without the split ClientHello for
 * each of the best clean names, and once each with a hidden name, over HTTP/3 (it fails fast
 * where UDP is blocked) and, when there is an account for it, over WireGuard.
 */
export function speedFindTries(names: string[], wireguard = false): WarpSpeedTry[] {
  const once: WarpMethod[] = ['h2-hidden', 'h3', ...(wireguard ? (['wireguard'] as const) : [])]
  const list = names.slice(0, SPEED_FIND_NAMES)
  return list.flatMap((name, i): WarpSpeedTry[] => [
    { method: 'h2', name, state: 'waiting' },
    { method: 'h2-fragment', name, state: 'waiting' },
    ...(i === 0 ? once.map((method) => ({ method, name, state: 'waiting' as const })) : [])
  ])
}

/** The fastest try that held, if any. */
export function fastestTry(tries: WarpSpeedTry[]): WarpSpeedTry | undefined {
  return tries.filter((x) => x.state === 'ok' && !!x.peer && (x.mbps ?? 0) > 0).sort((a, b) => (b.mbps ?? 0) - (a.mbps ?? 0))[0]
}

export const WARP_STATE_FILE = 'bridge-warp-state.json'
/** After Gool misses, how long Auto connects without waiting for it (it still runs in the race). */
export const GOOL_RETRY_MS = 30 * 60 * 1000
const H3_RETRY_MS = 6 * 60 * 60 * 1000

/**
 * Whether Auto should hold a working tunnel back to give Gool time. Not when Gool missed
 * recently: on networks where it never gets through, every connect would be slower for nothing.
 */
export function waitForGool(state: WarpState, now = Date.now()): boolean {
  return !state.goolMissedAt || now - state.goolMissedAt >= GOOL_RETRY_MS
}

/** The same for HTTP/3, which is about twice as fast as HTTP/2 where UDP gets through. */
export function waitForH3(state: WarpState, now = Date.now()): boolean {
  return !state.h3MissedAt || now - state.h3MissedAt >= H3_RETRY_MS
}

/**
 * Ways to create the WARP account, in the order Bridge tries them. Iran's firewall resets the
 * TLS handshake to Cloudflare's WARP API (api.cloudflareclient.com / api.devices.cloudflare.com),
 * and Aether 2.4 falls back to other Cloudflare edges on its own, which takes a while. The
 * account is needed only once, so when the API can't be reached directly it is created through
 * one of the user's own servers ("via"), as PattN does with its exit-node. ECH is not tried:
 * its key domain (cloudflare-ech.com) is blocked in Iran.
 */
export const WARP_REGISTER_TRIES: { label: string; args: string[]; via?: boolean; timeoutMs: number }[] = [
  // The fragment splits the ClientHello whose server name the firewall looks for.
  { label: 'directly, with TLS fragment', args: ['--fragment'], timeoutMs: 150_000 },
  { label: 'through your own server', args: [], via: true, timeoutMs: 90_000 },
  { label: 'directly', args: [], timeoutMs: 120_000 }
]

/** Registers the WARP account once, before parallel attempts would each try to make their own. */
export function warpRegisterArgs(configFile: string, extra: string[] = [], upstreamPort?: number, which: 'masque' | 'wg' = 'masque'): string[] {
  return ['--register', which, ...extra, ...(upstreamPort ? ['--upstream', `socks5://127.0.0.1:${upstreamPort}`] : []), '--config', configFile]
}

/** Aether prints "[time LEVEL target] message"; returns the level and the message alone. */
export function parseWarpLine(line: string): { level: 'info' | 'warn' | 'error'; text: string } {
  const m = line.match(/^\[\S+\s+(TRACE|DEBUG|INFO|WARN|ERROR)\s+[^\]]*\]\s*(.*)$/)
  if (!m) return { level: /error|failed|panic/i.test(line) ? 'warn' : 'info', text: line.trim() }
  return { level: m[1] === 'ERROR' ? 'error' : m[1] === 'WARN' ? 'warn' : 'info', text: m[2] }
}

/**
 * Aether binds its port at startup but serves only once the tunnel is validated; this line says
 * so. Gool prints the same line first for an internal port, so the port must match.
 */
export function warpReady(text: string, port: number): boolean {
  return text.includes(`socks5 server listening on 127.0.0.1:${port}`)
}

/** The exit country Aether found for its tunnel ("masque exit: 104.28.214.161, IR via FRA, ..."). */
export function warpExitCountry(text: string): string | undefined {
  return text.match(/\bexit: \S+, ([A-Z]{2}) via /)?.[1]
}

/** The Cloudflare gateway Aether connects to ("[+] using cloudflare edge 162.159.198.131:443"). */
export function warpGateway(text: string): string | undefined {
  return text.match(/using cloudflare edge (\S+:\d+)/)?.[1] ?? text.match(/masque-in-masque ready: (\S+:\d+) \(outer\)/)?.[1]
}

/**
 * Aether's line when it drops a working tunnel over its exit country ("exit location IR
 * rejected"). From Iran, Gool's inner hop is dialled from an Iranian-registered WARP address, so
 * Cloudflare often gives Gool an Iranian exit too, every time; Aether then retries forever.
 */
export const WARP_EXIT_REFUSED = /exit location [A-Z]{2} rejected/
/** After this many refused exits, the method gives up: its exit won't be foreign on this network. */
export const WARP_MAX_EXIT_REFUSED = 5

/** Aether's line when the IPv6 method can't work at all on this network. */
export const WARP_NO_IPV6 = /host has no IPv6 route/
