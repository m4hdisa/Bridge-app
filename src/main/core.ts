// Runs sing-box as a child process and talks to it through its Clash API.
import { execFile, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { buildConfig, buildHelperConfig, NORMAL_MODE, TCP_ONLY_MODE, buildTestConfig, processPathRegex, serverTag, SPEED_TEST_PORTS, withServerIp, SITES_INBOUND, writeAppRuleSets, writeSiteRuleSet, type ClashApi } from './config'
import { siteDomains } from '../shared/sites'
import { allowLan, lanAddresses, portIsFree } from './lan'
import { lanPort } from '../shared/lan'
import { appSlots, dnsPortOwners, freeDnsAddress, perAppDriverReady, perAppRouteProblem, pointDnsHere, restoreDns, startPerApp, startWatchdog, type PerAppOptions, type PerAppRun } from './perapp'
import { connect, isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import { DnsRelay } from './dnsrelay'
import { DOH_SERVERS, pickDirectDns, ServerResolver } from './resolve'
import { buildXrayConfig, needsRelay, xrayServer, xrayWithServerIp, type XrayOutbound } from './xray'
import { FAST_WARP_METHODS, h3Gateways, showsServerName, WARP_H3_GATEWAY_MS, WARP_WG_IDENTITY_FILE, SNI_BACKGROUND_PARALLEL, SNI_BACKGROUND_SCREEN, SNI_HOPELESS_AFTER, SNI_HOPELESS_WAIT_MS, steadyFirst, cutOften, WARP_CUTS_WINDOW_MS, WARP_FIREFOX_CONNECT_MS, WARP_FIREFOX_COUNTRY, WARP_FIREFOX_PEERS, WARP_FIREFOX_REST_MS, WARP_FIREFOX_TUNNEL_MS, psiphonArgs, rescueMethods, SPARE_AGAIN_MS, SPARE_RESCUE_MS, WARP_RESCUE_MS, cleanMasqueSnis, fastestTry, fastWay, markSnis, sniRecentlyCut, SNI_RESERVE, SNI_SEARCH_EVERY_MS, GOOL_RETRY_MS, isHostName, isWarp, masqueSni, masqueSniOrder, SPEED_FIND_AGAIN, SPEED_FIND_HOLD_MS, SPEED_FIND_MEASURE, speedFindTries, SNI_FINDER_ENOUGH, SNI_FINDER_NAME_MS, SNI_FINDER_PARALLEL, SNI_FINDER_MS, sniFinderNames, markFailedSnis, nameCutTunnel, SNI_SCREEN_MS, SNI_SCREEN_PARALLEL, WARP_SNI_CANDIDATES, WARP_TEST_ADDRESS, WARP_TEST_ADDRESS6, MASQUE_SNIS, orderSniWays, sniVerdict, type SniTally, type SniWay, WARP_TEST_NAME_MS, WARP_TEST_PARALLEL, WARP_TEST_PROBE_EVERY_MS, WARP_TEST_PROBE_MS, WARP_TEST_UDP_MS, nextMasqueSni, WARP_STALLED, WARP_STALL_WINDOW_MS, WARP_STALLS_TO_SWITCH, parseWarpLine, parseWarpShareLink, WARP_SHARE_SCHEME, WARP_STARTER_LIST, WARP_STARTER_MARK, prefersForeignExit, WARP_EXIT_REFUSED, WARP_FIND_METHODS, WARP_IDENTITY_FILE, WARP_MAX_EXIT_REFUSED, WARP_NO_IPV6, WARP_REGISTER_TRIES, WARP_STATE_FILE, waitForGool, waitForH3, warpArgs, warpExitCountry, warpGateway, warpLabel, warpMethods, warpReady, type PsiphonChain, type WarpHandoff, warpRegisterArgs, warpShareLink, type WarpState, forgetWay, knownWay, rememberWay, type WarpWay, SPARE_AFTER_FAILING_MS, WARP_EARLY_DEATH_MS, WARP_TEST_HIDDEN_MS, SPARE_AFTER_MS, SPARE_CHECK_MS, SPARE_CONNECT_MS, SPARE_FIRST_CHECK_MS, SPARE_WAIT_MAX_MS, spareMethods, takeGateway, takesGateway, WARP_OWN_GATEWAY_MS, WARP_WAY_MS, WARP_WAY_PROVEN_MS } from './warp'
import { currentNetwork, startHelloRelay, type HelloRelay, type HelloStyle } from './hello'
import { clearSystemProxy, flushDns, freePort, hasInternetIpv6, internetIpv6, stopOrphans, networkInfo, setHostRoutes, setSystemProxy } from './system'
import { handoffCandidates } from './handoff'
import { findPathMtu, MTU_TARGETS } from './mtu'
import { exeName, fileName, LINUX, OS_NAME, spawnEngine } from './platform'
import { spawnTun } from './tunhelper'
import { FIREFOX_SIGN_IN, FirefoxVpn, isFirefox } from './firefox'
import { adapterDialer, answers, directPing, measure, provesItself, quickDown, quickExit, quickPing, quickSpeed, quickUp, runPath, socksDialer, tcpPing, tlsScreen } from './speedtest'
import { isPrivateAddress, middleOf, pickSample, PUBLIC_KEEP, PUBLIC_LOST_MAX, PUBLIC_MEASURE_BYTES, PUBLIC_MEASURE_MAX, PUBLIC_MEASURE_MS, PUBLIC_UP_BYTES, PUBLIC_UP_MS, PUBLIC_SAMPLE_BYTES, PUBLIC_SAMPLE_MAX, PUBLIC_SAMPLE_MS, PUBLIC_SAMPLE_WORKERS, PUBLIC_WATCH_MS, PUBLIC_WATCH_WORKERS, rankPublic, spreadOut } from './publicconfigs'
import { getWarpAccount, isWarpKey, putWarpLicense, WarpApiError, warpCredentials, type WarpAccountInfo, type WarpCredentials } from './warpplus'
import { checkSites, jitterOf, opensBlocked, refusesUdp, runWayTest, watchTunnel } from './waytest'
import { FreeWays, isAutoFree, isEmergency, isWay, type OpenOptions, type Opened } from './ways'
import { OwnWays } from './ownways'
import { ProtonVpn } from './proton'
import { emergencyOrder, isSlowWay, raceWays, type Candidate, type EmergencyMemory } from './emergency'
import { SteadyTunnel, SwitchPort } from './steady'
import { autoOrder, autoOrderOn, FREE_KINDS, hopsKey, isConfigThrough, isThrough, relayHop, relayOrder, WAY_NAMES, wayScore, type AutoSeen, type FreeKind, type Hop, type Relay, type Through, type WayKind, type WayTest, type WayTry } from '../shared/ways'
import { HEALTH_INTERVAL_MS, usesTun, WARP_FIREFOX, WARP_FULL_SPEED_REGIONS, warpFullSpeedRegion } from '../shared/types'
import type { PublicMeasured } from '../shared/publicscore'
import type { AppRoute, AppRule, AppTraffic, CoreStatus, EmergencyTry, FirefoxInfo, HealthCheck, LogLine, MtuResult, ServerProfile, Settings, SpeedPath, SpeedResult, SpeedTestResult, TrafficStats, WarpCheck, WarpDiagnosis, WarpFirefox, WarpSpeedFind, WarpSpeedTry, WarpFound, WarpMethod, WarpNameResult, WarpNames } from '../shared/types'

export interface CorePaths {
  singBox: string
  rulesDir: string
  /** Folder for generated configs, cache and working files. */
  dataDir: string
  /** Linux: the bridge-tun to start sing-box with when it needs the VPN adapter; undefined without permission (see tunhelper.ts). */
  tunHelper?: () => Promise<string | undefined>
  /** Set to false to never touch the system's proxy setting (used by tests). Default true. */
  manageSystemProxy?: boolean
  /** Where the proxy for other devices listens instead of on every address; tests use 127.0.0.1. */
  lanListen?: string
  /** xray.exe, for servers only Xray can run. */
  xray?: string
  /** psiphon-tunnel-core.exe, which Aether runs inside WARP for an exit outside Iran. */
  psiphon?: string
  /** aether.exe, for the built-in free WARP server. */
  aether?: string
  /** bridge-perapp.exe, which hands the chosen apps to Bridge in Per-App mode (see perapp.ts). */
  perApp?: string
  /** bridge-fox.exe (Arman VPN's core, renamed), for Firefox VPN (see firefox.ts). */
  fox?: string
  /** bridge-hello.exe, which hides the server name of Free WARP's tunnels (see hello.ts). */
  hello?: string
  /** bridge-free.exe, for Opera's, VeePN's and VPN Gate's free networks and the Tor bridge test (see ways.ts). */
  free?: string
  /** The folder with masterdnsvpn.exe and mhrv-rs.exe, for the ways the user sets up (see ownways.ts). */
  ownways?: string
  /** tor.exe, the Tor Project's own; its lyrebird.exe, pt_config.json and geoip are beside it. */
  tor?: string
  /** bridge-lantern.exe, Lantern's own client core as a local proxy (see native/lantern). */
  lantern?: string
  /** bridge-proton.exe, Bridge's own client for Proton VPN with the user's own account (see proton.ts). */
  proton?: string
}

/** "WARP → Opera", as the log and the connecting steps say it. */
/**
 * What one of the user's own configs goes through on a connection: its own choice (ServerProfile.through)
 * first, else "Your configs go through" (Settings.through). Undefined goes straight.
 */
function throughOf(server: ServerProfile, settings: Settings): Exclude<Through, ''> | `server:${string}` | undefined {
  const own = server.through !== undefined && isConfigThrough(server.through) && server.through !== `server:${server.id}` ? server.through : undefined
  const value = own ?? (settings.through && isThrough(settings.through) ? settings.through : '')
  return value ? (value as Exclude<Through, ''> | `server:${string}`) : undefined
}

function wayNames(hops: Hop[]): string {
  return hops.map((h) => WAY_NAMES[h.kind as Exclude<WayKind, 'server'>] ?? h.kind).join(' → ') || 'a free way'
}

function socksOutbound(port: number): ServerProfile['outbound'] {
  return { type: 'socks', server: '127.0.0.1', server_port: port, version: '5' } as unknown as ServerProfile['outbound']
}

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host: '127.0.0.1', port })
    s.once('connect', () => {
      s.destroy()
      resolve(true)
    })
    s.once('error', () => resolve(false))
  })
}

/**
 * How long opening a TCP connection takes: one round trip, the same thing ping measures.
 * localAddress (the real adapter's IP) keeps it off Bridge's TUN, so in Full VPN mode it
 * still measures the normal internet and not the VPN.
 */
function connectTime(ip: string, port: number, localAddress?: string, timeoutMs = 3000): Promise<number> {
  return new Promise((resolve, reject) => {
    const started = performance.now()
    const s = connect({ host: ip, port, localAddress })
    const timer = setTimeout(() => s.destroy(new Error('timeout')), timeoutMs)
    s.once('connect', () => {
      clearTimeout(timer)
      s.destroy()
      resolve(Math.max(1, Math.round(performance.now() - started)))
    })
    s.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
  })
}

/** The IPv4 address of an adapter, by the system's name for it (e.g. "Wi-Fi"). */
function adapterIpv4(alias?: string): string | undefined {
  if (!alias) return undefined
  return networkInterfaces()[alias]?.find((a) => a.family === 'IPv4' && !a.internal)?.address
}

/**
 * Stops one of Bridge's engines together with the programs it started: Windows doesn't end
 * child programs with their parent, and a Psiphon left running by a stopped Aether keeps its
 * data file locked, so the next Psiphon can't start.
 */
export async function killProcess(child?: ChildProcess): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  child.removeAllListeners('exit')
  await new Promise<void>((resolve) => {
    // Looked at, not listened for: another part of Bridge ending the same program takes this one's listener
    // off, and then disconnecting (or the connect that was cancelled) would wait for ever.
    const until = Date.now() + KILL_WAIT_MS
    const look = setInterval(() => {
      if (child.exitCode === null && child.signalCode === null && Date.now() < until) return
      clearInterval(look)
      resolve()
    }, 20)
    if (process.platform === 'win32' && child.pid) {
      // /T: the whole tree under this process (only Bridge's own, by its PID).
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, (e) => e && child.kill())
    } else child.kill()
  })
}

/** Ends programs with everything they started, and leaves their listeners be. Psiphon runs under aether.exe and would outlive it, holding its files locked. */
async function endTrees(children: Iterable<ChildProcess>): Promise<void> {
  const live = [...children].filter((c) => c.pid && c.exitCode === null && c.signalCode === null)
  if (!live.length) return
  if (process.platform === 'win32') await new Promise<void>((done) => execFile('taskkill', [...live.flatMap((c) => ['/PID', String(c.pid)]), '/T', '/F'], { windowsHide: true }, () => done()))
  for (const c of live) c.kill()
}

/** No program takes this long to end; should one, disconnecting goes on without it. */
const KILL_WAIT_MS = 8_000

interface ClashConnection {
  id: string
  upload: number
  download: number
  chains?: string[]
  /** `type` is the inbound, e.g. "socks/apps-in-2". */
  metadata: { processPath?: string; network?: string; destinationIP?: string; sourcePort?: string; type?: string }
}

const mbpsText = (v?: number) => (v === undefined ? '-' : v.toFixed(1))
const speedLine = (r: SpeedResult) => `down ${mbpsText(r.downMbps)} Mbps, up ${mbpsText(r.upMbps)} Mbps, ${Math.round(r.usedBytes / 1e6)} MB used${r.error ? ` (${r.error})` : ''}`

/** A config from a public list after its quick try. */
export interface PublicSample {
  server: ServerProfile
  exit: string
  rough?: number
}

/** A config from a public list that proved itself on this network. */
export interface PublicFound extends PublicMeasured {
  server: ServerProfile
  latency: number
  exit: string
}

/** Thrown when the user disconnects while Bridge is still connecting. */
class Cancelled extends Error {
  constructor() {
    super('Connecting was cancelled')
  }
}

const MAX_LOGS = 1000
/** How long one WARP method may take to find a gateway and prove the tunnel works. */
const WARP_ATTEMPT_MS = 75_000
/** How long a saved config's gateway gets to answer before Bridge scans for another. */
const WARP_PEER_MS = 25_000
/** Once another method works, how long Auto still waits for Gool (whose exit is outside Iran). */
const WARP_PREFER_WAIT_MS = 60_000
/** How long Psiphon gets, once WARP is up, to carry a first HTTPS request. */
const PSIPHON_READY_MS = 90_000
/** One WARP tunnel inside another tunnel: Tor can need most of it. */
const WARP_INSIDE_MS = 30_000
/** How long WARP gets to open for the full test, or as a relay. */
const WARP_APART_MS = 40_000
/** What carries a single way to its network: the computer's own line, or another free way. */
type RelayKind = WayKind | 'none'
/** How long a relay may stay silent before the next one starts beside it; Tor takes longer to open. */
const RELAY_NEXT_MS = 20_000
const RELAY_NEXT_TOR_MS = 20_000
/** The own line's go when a relay had to help last time: enough to connect if it works again, since a relay costs ping. */
const RELAY_OWN_LINE_MS = 15_000
/** A network that is signing in through Tor (see openNetwork) goes straight to its servers after that: worth this much more. */
const RELAY_SIGN_IN_MS = 45_000
const RELAY_OWN_LINE_TOR_MS = 12_000
/** How many networks Auto connection keeps a record of; the ones seen longest ago go first. */
const AUTO_NETWORKS_KEPT = 20
/** How long the relay that worked last is tried first, and one that died last. */
const RELAY_REMEMBER_MS = 12 * 3600_000
/** Tor is the slowest of them. */
const RELAY_REMEMBER_TOR_MS = 3600_000
const RELAY_DEAD_MS = 10 * 60_000
/** What a way connected through on one network goes first there for this long after it was last used. */
const RELAY_HERE_REMEMBER_MS = 7 * 24 * 3600_000
/** At most this many way-and-network records are kept. */
const RELAY_HERE_KEPT = 200
/**
 * Free WARP on the computer's own line that went silent this often in this long goes after Germany at full
 * speed for as long (see viaWarpChecked).
 */
const WARP_OWN_DEATHS = 2
const WARP_OWN_DEAD_MS = 10 * 60_000
/** How long a tunnel that just connected gets to carry its first real request before it counts as carrying nothing. */
const WARP_CARRY_MS = 15_000
/** How long connecting waits for a test to end. */
const TEST_END_MS = 15_000

/** Waits `ms`, or less once `done`. */
async function pauseUntil(ms: number, done: () => boolean): Promise<void> {
  const until = Date.now() + ms
  while (!done() && Date.now() < until) await new Promise((r) => setTimeout(r, 100))
}

/** The id suffix of Free WARP's extra outbounds, and how many there are: one for the spare tunnel and one to move to (see WarpSlots). */
const WARP_SPARE = '-spare'
/** Emergency mode: how long each way is tried alone before the next starts beside it. */
const EMERGENCY_NEXT_MS = 4_000
/** How long after a search that found nothing the next one starts. */
const EMERGENCY_AGAIN_MS = 20_000
/** On a slow way Bridge looks this often whether a faster one opens again. */
const EMERGENCY_BETTER_MS = 10 * 60_000
const WARP_EXTRA_SLOTS = 2
/** How often the health check also asks the direct line (the VPN server is asked every HEALTH_INTERVAL_MS). */
const DIRECT_CHECK_EVERY_MS = 5_000
/** After a failed connect, the SNI finder doesn't run again sooner than this. */
const SNI_AFTER_FAILURE_MS = 5 * 60 * 1000
/** The longest the SNI finder waits for the online list: both its addresses, and a little. */
const SNI_LIST_WAIT_MS = 17_000
/** How Free WARP's error starts when no way got through; the window and index.ts look for it. */
export const WARP_NO_WAY = 'Free WARP could not connect on this network.'
/** How long after connecting through Firefox VPN Bridge measures its locations, so connecting gets the line first. */
const FIREFOX_PING_AFTER_MS = 5_000
/** With a full-speed exit abroad, Psiphon has to start in that country before the handshake. */
const WARP_HANDOFF_MS = 180_000
/** As long, when Germany at full speed only stands in for WARP alone: the other free ways are quicker than waiting longer. */
const WARP_HANDOFF_STANDIN_MS = 30_000
/** Once HTTP/2 works, how long Auto still waits for HTTP/3 (about twice as fast). */
const WARP_PREFER_H3_MS = 5_000
/** How long a tunnel that just opened gets for its first answers (see Core.proven). */
const WARP_PROOF_MS = 10_000
/** How long a gateway that held a tunnel's traffic is left alone. */
const WARP_CHOKED_MS = 10 * 60_000
/** How long the ways known to work here go before the others start beside them. */
const WARP_HEAD_START_MS = 6_000
/** How long signing up for WireGuard's account may take (about two seconds where the service isn't blocked). */
const WARP_WG_REGISTER_MS = 30_000
/** "Find configs" looks for further gateways on the methods that work, within these limits. */
const WARP_FIND_MORE_MS = 90_000
const WARP_FIND_ROUNDS = 2
const WARP_FIND_MAX = 12
/** How long a further gateway may take; the method is already known to work here. */
const WARP_FIND_ATTEMPT_MS = 30_000

/** Which WARP account a tunnel runs on; `verify` holds its gateway to Cloudflare's certificate. */
interface WarpAccount {
  config: string
  verify: boolean
}

/**
 * Free WARP's local ports in the running config, each with its own outbound: the tunnel in use is on
 * one, the spare on another, and the last is free for a tunnel to move to (see swapWarp).
 */
interface WarpSlots {
  tags: string[]
  ports: number[]
  active: number
  /** Where the spare is, or is being started. */
  spare?: number
  /** Two are being started at once for a tunnel that failed, so neither extra port is free. */
  racing?: boolean
}

interface WarpLaunch {
  peer?: string
  timeoutMs?: number
  fresh?: boolean
  account?: WarpAccount
  sni?: string
  style?: HelloStyle
  /** Through Firefox VPN, on its local SOCKS `port` (see raceWarpFirefox). */
  firefox?: { use: WarpFirefox; port: number }
  /** True once the tunnel is no longer wanted: nothing new is started for it. */
  halt?: () => boolean
  /** One of the many tunnels of a name test: its output stays out of the log, where it would push out everything else. */
  quiet?: boolean
  /** Told of every program started for it. */
  onChild?: (child: ChildProcess) => void
}

/** For the log: how a tunnel uses Firefox VPN. */
function firefoxNote(w: { firefox?: WarpFirefox }): string {
  return w.firefox === 'start' ? ', started through Firefox VPN' : w.firefox ? ', all of it through Firefox VPN' : ''
}

interface WarpWinner {
  method: WarpMethod
  port: number
  child: ChildProcess
  /** Exit country Aether reported for the tunnel, e.g. "DE". */
  exit?: string
  /** The Cloudflare gateway the tunnel runs on, "ip:port". */
  peer?: string
  readyMs: number
  /** Psiphon's local SOCKS port, when it rides inside this tunnel. */
  psiphonPort?: number
  /** The server name the firewall reads in its ClientHello (none for WireGuard or a hidden name). */
  sni?: string
  /** The server name it connected with, hidden or not. */
  name: string
  /** How the name is hidden, for h2-hidden. */
  style?: HelloStyle
  /** It went through Firefox VPN. */
  firefox?: WarpFirefox
  account: WarpAccount
  /** Since when apps use it; a spare has none. */
  inUseAt?: number
  /** Its way is remembered for this network (see rememberWarpWay). */
  remembered?: boolean
  /** Its local SOCKS port is what sing-box uses, so another tunnel can take over (see swapWarp). */
  swappable?: boolean
  /** When it began to carry traffic. */
  wonAt: number
  /** Psiphon rides inside it, or made its handshake: a failure may not be about the server name. */
  indirect?: boolean
  /** Aether logged that its traffic was dropped (see WARP_STALLED). */
  stalled?: boolean
  /** Real traffic went through it before it was chosen (see Core.proven). */
  proven?: boolean
}
/**
 * Iranian sites for the Direct internet check (see probeDirect). The ping is how long opening
 * a connection to them takes. A full web request through sing-box also counted DNS-over-HTTPS
 * to a foreign resolver and the site's own reply, so it showed ~500 ms where ping showed ~8.
 */
const DIRECT_TEST_HOSTS = ['www.aparat.com', 'www.digikala.com', 'divar.ir']
const DIRECT_TEST_URLS = DIRECT_TEST_HOSTS.map((h) => `http://${h}/`)
/** How long to give sing-box to notice a changed rule-set file before resetting connections. */
const RULE_RELOAD_DELAY_MS = 1500
/** The traffic table's row for sites on the VPN (connections from any app, through the sites inbound). */
const SITES_TRAFFIC = 'sites:'

/** sing-box's line when a Direct connection to an address couldn't be opened in time. */
const DIRECT_TIMEOUT = /open connection to (\d+\.\d+\.\d+\.\d+):\d+ using outbound\/direct\[direct\]: dial tcp \S+: i\/o timeout/
const DIRECT_TIMEOUT_FLUSH_MS = 30_000
/** Per-App inbounds made when connecting through the driver: at least this many, and this many spare. */
const APP_SLOTS_MIN = 16
const APP_SLOTS_SPARE = 8

/** Whether a server passes TCP alone: its kind says so, or the local program behind it does. */
async function carriesTcpOnly(server: ServerProfile): Promise<boolean> {
  const o = server.outbound as Record<string, unknown>
  if (o.type === 'http' || o.type === 'ssh' || o.network === 'tcp') return true
  return o.type === 'socks' && o.server === '127.0.0.1' && typeof o.server_port === 'number' ? refusesUdp(o.server_port) : false
}

async function clashPost(api: ClashApi, path: string): Promise<void> {
  await fetch(`http://127.0.0.1:${api.port}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${api.secret}` },
    signal: AbortSignal.timeout(3000)
  })
}

async function clashPut(api: ClashApi, path: string, body: unknown): Promise<void> {
  const res = await fetch(`http://127.0.0.1:${api.port}${path}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${api.secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000)
  })
  if (!res.ok) throw new Error(`Clash API ${path}: HTTP ${res.status} ${await res.text()}`)
}

async function clashPatch(api: ClashApi, path: string, body: unknown): Promise<void> {
  const res = await fetch(`http://127.0.0.1:${api.port}${path}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${api.secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000)
  })
  if (!res.ok) throw new Error(`Clash API ${path}: HTTP ${res.status} ${await res.text()}`)
}

async function clashDelete(api: ClashApi, path: string): Promise<void> {
  await fetch(`http://127.0.0.1:${api.port}${path}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${api.secret}` },
    signal: AbortSignal.timeout(3000)
  })
}

async function clashGet<T>(api: ClashApi, path: string, timeoutMs = 3000): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${api.port}${path}`, {
    headers: { Authorization: `Bearer ${api.secret}` },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!res.ok) throw new Error(`Clash API ${path}: HTTP ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

/** Starts a sing-box process and resolves once its Clash API answers. `tunHelper`: see CorePaths. */
async function launch(singBox: string, configFile: string, workDir: string, api: ClashApi, onLine: (line: string, isErr: boolean) => void, tunHelper?: string): Promise<ChildProcess> {
  const child = tunHelper ? spawnTun(tunHelper, configFile, workDir) : spawnEngine(singBox, ['run', '-c', configFile, '-D', workDir])
  const feed = (isErr: boolean) => {
    let buf = ''
    return (chunk: Buffer) => {
      buf += chunk.toString()
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() || ''
      for (const l of lines) if (l.trim()) onLine(l, isErr)
    }
  }
  child.stdout?.on('data', feed(false))
  child.stderr?.on('data', feed(true))

  let exited = false
  child.once('exit', () => (exited = true))
  // Someone who isn't signed in at the computer itself is asked for a password first.
  const deadline = Date.now() + (tunHelper ? 60_000 : 15_000)
  while (Date.now() < deadline) {
    if (exited) throw new Error('sing-box exited during startup (see Logs)')
    try {
      await clashGet(api, '/version', 1000)
      return child
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  child.kill()
  throw new Error('sing-box did not become ready in time')
}

export class Core extends EventEmitter {
  status: CoreStatus = { state: 'stopped' }
  logs: LogLine[] = []

  private child?: ChildProcess
  private xrayChild?: ChildProcess
  /** The servers the running xray.exe carries. */
  private xrayServers = new Set<string>()
  /** aether.exe processes: several while WARP methods race, one once connected. */
  private warpChildren = new Set<ChildProcess>()
  /** The ones of warpChildren that tests started (never the tunnel in use). */
  private testChildren = new Set<ChildProcess>()
  /**
   * One of the user's own servers, for creating the WARP account through it when Cloudflare's
   * WARP service is blocked directly. Set by the app shell.
   */
  warpHelper?: () => ServerProfile | undefined
  /** The online list of server names for the SNI finder (see snilist.ts). Set by the app shell. */
  sniList?: { names: () => string[]; refresh: () => Promise<boolean> }
  /** Called when a saved WARP config's gateway stopped answering and the scan found another. */
  onWarpPeer?: (serverId: string, peer: string, method: WarpMethod) => void
  /** Whether the user has added Firefox VPN, which Free WARP may then use (see viaWarpAlone). */
  hasFirefox?: () => boolean
  /** True while "Find configs" runs; connecting waits for it. */
  private scanningWarp = false
  private dnsRelay?: DnsRelay
  /** The real Wi-Fi / Ethernet adapter while connected in a TUN mode. */
  private realAdapter?: string
  private api?: ClashApi
  private proxyPort?: number
  /** SOCKS port that always exits through the VPN (see BuildOptions.probePort); set while running. */
  probePort?: number
  /** The WARP tunnel in use, if any; Aether keeps its exit country up to date. */
  private wonWarp?: WarpWinner
  /** Exit country Aether reported for the WARP tunnel in use, e.g. "DE". */
  get warpExit(): string | undefined {
    return this.wonWarp?.exit
  }
  private statsTimer?: NodeJS.Timeout
  private healthTimer?: NodeJS.Timeout
  private settings?: Settings
  private lastTotals = { up: 0, down: 0, at: 0 }
  private seenConns = new Map<string, { path: string; up: number; down: number }>()
  private appTotals = new Map<string, AppTraffic>()
  /** The other tool's adapter that "Other VPN" apps are handed to (TUN modes only), see handoff.ts. */
  private handoffIf?: string
  private handoffIps = new Set<string>()
  /** True while the TUN adapter is up (Full VPN, or Per-App without its driver). */
  private tunUp = false
  /** Per-App through the driver: its SOCKS details, while it runs (see perapp.ts). */
  private redirect?: Omit<PerAppOptions, 'rules'>
  /** bridge-perapp.exe while it redirects. */
  private perAppRun?: PerAppRun
  /** The app path behind each Per-App inbound (apps-in-N), for the traffic table. */
  private slotPaths: string[] = []
  /** Sites on the VPN in Per-App mode, as the user listed them (see setSites). */
  private sites: string[] = []
  /** Windows' DNS points at Bridge while this is set (see pointDnsHere). */
  private dnsPointed = false
  /** Removes Bridge's DNS rule if Bridge dies while connected (see startWatchdog). */
  private watchdog?: ChildProcess
  /** Servers in the running config's selector; switching between them needs no restart. */
  private selectable = new Set<string>()

  private resolver: ServerResolver

  /** Firefox VPN's core, started when the user signs in or connects to it. */
  readonly firefox: FirefoxVpn
  /** Opera, VeePN, VPN Gate and Tor. */
  readonly free: FreeWays
  /** Psiphon through a friend, the Google relay and the DNS tunnel. */
  readonly own: OwnWays
  /** Proton VPN with the user's own account (see proton.ts). */
  readonly proton: ProtonVpn

  constructor(private paths: CorePaths) {
    super()
    mkdirSync(paths.dataDir, { recursive: true })
    this.firefox = new FirefoxVpn(paths.fox, join(paths.dataDir, 'firefox-vpn'), (text, level) => this.log(text, level))
    this.free = new FreeWays(
      paths.free,
      paths.tor,
      paths.lantern,
      join(paths.dataDir, 'free'),
      (text, level) => this.log(text, level),
      (child) => {
        this.warpChildren.add(child)
        child.once('exit', () => this.warpChildren.delete(child))
      },
      async (child) => {
        if (child) this.warpChildren.delete(child)
        await killProcess(child)
      }
    )
    this.own = new OwnWays(paths.ownways, paths.dataDir, this.free, (text, level) => this.log(text, level), async (child) => {
      if (child) this.warpChildren.delete(child)
      await killProcess(child)
    })
    this.proton = new ProtonVpn(
      paths.proton,
      join(paths.dataDir, 'free', 'proton'),
      (text, level) => this.log(text, level),
      (halt, onVia, skip, only) => this.protonRoute(halt, onVia, skip, only),
      (child) => {
        this.warpChildren.add(child)
        child.once('exit', () => this.warpChildren.delete(child))
      },
      async (child) => {
        if (child) this.warpChildren.delete(child)
        await killProcess(child)
      }
    )
    this.resolver = new ServerResolver(join(paths.dataDir, 'server-addresses.json'), (text, level) => this.log(text, level))
  }

  /**
   * Returns the server with its hostname replaced by a safely resolved IP (see resolve.ts).
   * Must run before TUN starts, so the lookups use the real network.
   */
  private async pinAddress(server: ServerProfile, quiet = false): Promise<ServerProfile> {
    const host = server.outbound.server
    if (typeof host !== 'string') return server
    const r = await this.resolver.resolve(host)
    if (!r) return server
    if (!quiet && r.ip !== host) this.log(`Server ${host} -> ${r.ip} (${r.source})`)
    return { ...server, outbound: withServerIp(server.outbound, r.ip) }
  }

  /** Same as pinAddress, for a server's Xray outbound. */
  private async pinXray(outbound: XrayOutbound, quiet = false): Promise<XrayOutbound> {
    const { host } = xrayServer(outbound)
    const r = host ? await this.resolver.resolve(host) : undefined
    if (!r) return outbound
    if (!quiet && r.ip !== host) this.log(`Server ${host} -> ${r.ip} (${r.source}, Xray)`)
    return xrayWithServerIp(outbound, r.ip)
  }

  private xrayLine = (line: string) => {
    const level: LogLine['level'] = /\[(Error)\]|Failed/.test(line) ? 'error' : /\[Warning\]/.test(line) ? 'warn' : 'info'
    this.log(`[xray] ${line}`, level)
  }

  /** Starts xray.exe with one local SOCKS inbound per entry; resolves once the first port accepts connections. */
  private async launchXray(entries: { port: number; outbound: XrayOutbound; through?: number }[], name: string, bindInterface?: string): Promise<ChildProcess> {
    const exe = this.paths.xray
    if (!exe || !existsSync(exe)) throw new Error('Xray core not found; this server needs it (reinstall Bridge)')
    const file = join(this.paths.dataDir, `${name}.json`)
    const withRelays = await Promise.all(entries.map(async (e) => (needsRelay(e.outbound) ? { ...e, relayPort: await freePort() } : e)))
    writeFileSync(file, JSON.stringify(buildXrayConfig(withRelays, 'warning', bindInterface), null, 2))
    const child = spawnEngine(exe, ['run', '-c', file])
    const feed = (chunk: Buffer) => chunk.toString().split(/\r?\n/).filter((l) => l.trim()).forEach(this.xrayLine)
    child.stdout?.on('data', feed)
    child.stderr?.on('data', feed)
    let exited = false
    child.once('exit', () => (exited = true))
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      if (exited) throw new Error('Xray exited during startup (see Logs)')
      if (await portOpen(entries[0].port)) return child
      await new Promise((r) => setTimeout(r, 150))
    }
    child.kill()
    throw new Error('Xray did not become ready within 10 seconds')
  }

  /** Resolves a server's address (pinAddress, or pinXray for a server Xray runs). */
  private async pinServer(server: ServerProfile, quiet = false): Promise<ServerProfile> {
    if (server.engine !== 'xray') return this.pinAddress(server, quiet)
    if (!server.xray) throw new Error('This server has no Xray settings; update its subscription or import it again')
    return { ...server, xray: await this.pinXray(server.xray as XrayOutbound, quiet) }
  }

  /**
   * Servers Xray runs (the one in use and the others kept ready) share one xray.exe, each on its
   * own local SOCKS port, and sing-box sees each as a SOCKS hop into it; so switching to or from
   * them needs no restart either. Takes servers already pinned (pinServer). If Xray can't start
   * and only the others need it, they are left out instead of failing the connection.
   */
  private async viaXray(main: ServerProfile, alternates: ServerProfile[], bindInterface?: string): Promise<{ server: ServerProfile; alternates: ServerProfile[] }> {
    let forXray = [main, ...alternates].filter((s) => s.engine === 'xray' && s.xray)
    if (!forXray.length) return { server: main, alternates }
    const essential = main.engine === 'xray'
    if (essential) this.progress('Starting Xray')
    const ports = new Map<string, number>()
    for (const s of forXray) ports.set(s.id, await freePort())
    const launch = (list: ServerProfile[]) =>
      // The server in use comes first: launchXray waits for its port.
      this.launchXray(list.map((s) => ({ port: ports.get(s.id)!, outbound: s.xray as XrayOutbound, through: this.throughPort })), 'xray-config', bindInterface)
    try {
      this.xrayChild = await launch(forXray)
    } catch (e) {
      // One broken config among the others stops Xray altogether; the server in use still connects.
      this.log(`Xray did not start with the other servers ready, so switching to those needs a reconnect: ${e instanceof Error ? e.message : e}`, 'warn')
      if (!essential) return { server: main, alternates: alternates.filter((s) => s.engine !== 'xray') }
      forXray = [main]
      alternates = alternates.filter((s) => s.engine !== 'xray')
      this.xrayChild = await launch(forXray)
    }
    this.xrayServers = new Set(forXray.map((s) => s.id))
    this.xrayChild.once('exit', (code) => {
      if (this.status.state !== 'running') return
      this.log(`Xray stopped unexpectedly (exit code ${code})`, 'error')
      if (!this.xrayServers.has(this.status.serverId ?? '')) return
      void this.stop().then(() => this.setStatus({ state: 'stopped', error: 'Xray core stopped unexpectedly, see Logs' }))
    })
    const others = forXray.length - (essential ? 1 : 0)
    const what = essential ? `${main.name}${others ? ` and ${others} other server(s)` : ''}` : `${others} other server(s)`
    this.log(`Using Xray core for ${what}${bindInterface ? `, bound to "${bindInterface}"` : ''}`)
    if (essential && needsRelay(main.xray as XrayOutbound)) this.log(`${main.name} has no TLS, REALITY or VLESS Encryption: the VPN hop itself is not encrypted`, 'warn')
    const hop = (s: ServerProfile): ServerProfile => (ports.has(s.id) ? { ...s, outbound: socksOutbound(ports.get(s.id)!) } : s)
    return { server: hop(main), alternates: alternates.map(hop) }
  }

  /** Counts start() calls, so a slow start that was cancelled can't mistake a newer one for itself. */
  private startGen = 0

  /** Throws Cancelled when the user disconnected (or connected again) while this start was still running. */
  private checkCancelled(gen: number): void {
    if (this.status.state !== 'starting' || gen !== this.startGen) throw new Cancelled()
  }

  private get warpDir(): string {
    return join(this.paths.dataDir, 'warp')
  }

  private get ownWarpAccount(): WarpAccount {
    return { config: join(this.warpDir, 'aether.toml'), verify: false }
  }

  private sharedAccountDir(serverId: string): string {
    return join(this.warpDir, 'shared', serverId)
  }

  /** The account a config received as a link runs on, written out from its link. */
  private sharedWarpAccount(server: ServerProfile): WarpAccount {
    const dir = this.sharedAccountDir(server.id)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, WARP_IDENTITY_FILE)
    if (!existsSync(file)) writeFileSync(file, parseWarpShareLink(server.link).identity)
    return { config: join(dir, 'aether.toml'), verify: true }
  }

  /** Forgets the account of a received config when the config is deleted. */
  removeSharedWarpAccount(serverId: string): void {
    rmSync(this.sharedAccountDir(serverId), { recursive: true, force: true })
  }

  /**
   * Makes a share link for a WARP server or config. It gets a new WARP account of its own, so
   * the person receiving it needs no access to Cloudflare's sign-up service and the sender's own
   * account stays private. The link is the only copy of that account Bridge keeps.
   */
  async shareWarpLink(server: ServerProfile): Promise<string> {
    if (!isWarp(server) || !server.warp) throw new Error('Not a WARP server')
    const exe = this.paths.aether
    if (!exe || !existsSync(exe)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    const dir = join(this.warpDir, `share-${randomUUID()}`)
    mkdirSync(dir, { recursive: true })
    try {
      await this.registerWarp(() => undefined, dir)
      // The link's account is a MASQUE one, which WireGuard can't use: the receiver's Bridge finds its own way.
      if (server.warp.method === 'wireguard') return warpShareLink({ method: 'auto' }, readFileSync(join(dir, WARP_IDENTITY_FILE), 'utf8'), 'Free WARP')
      return warpShareLink(server.warp, readFileSync(join(dir, WARP_IDENTITY_FILE), 'utf8'), server.name)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** Starts aether.exe, logging its output under `tag`; `onLine` sees each message. */
  private spawnAether(args: string[], tag: string, onLine?: (text: string) => void, quiet = false): ChildProcess {
    // Its own 15 s between two signs of life and 20 s for the answer leave a cut tunnel up for over half a minute.
    const env = { ...process.env, AETHER_MASQUE_H2_KEEPALIVE_SECS: '8', AETHER_MASQUE_H2_KEEPALIVE_TIMEOUT_SECS: '10' }
    const child = spawnEngine(this.paths.aether!, args, { cwd: this.warpDir, env })
    child.stdin?.end()
    this.warpChildren.add(child)
    child.once('exit', () => this.warpChildren.delete(child))
    const feed = (chunk: Buffer) => {
      for (const l of chunk.toString().split(/\r?\n/)) {
        if (!l.trim()) continue
        const { level, text } = parseWarpLine(l)
        if (!quiet) this.log(`[${tag}] ${text}`, level)
        onLine?.(text)
      }
    }
    child.stdout?.on('data', feed)
    child.stderr?.on('data', feed)
    return child
  }

  /** The gateways given out lately (see takeGateway). */
  private gatewaysUsed = new Map<string, number>()

  /**
   * launchWarp on a gateway that no other tunnel has: one, then another, and what time is left on
   * the ones Aether's scan finds. A hidden name is tried the other way round on the second.
   */
  private async launchWarpApart(method: WarpMethod, port: number, opts: WarpLaunch = {}): Promise<WarpWinner> {
    const style = opts.style ?? this.helloStyle
    // Not with a handshake made abroad, which takes its time.
    if (method === 'h3' && !opts.peer && (opts.fresh || !this.handoff)) {
      for (const peer of h3Gateways(opts.fresh ? undefined : this.wonWarp?.peer)) {
        try {
          return await this.launchWarp(method, port, { ...opts, peer, timeoutMs: WARP_H3_GATEWAY_MS })
        } catch (e) {
          if (opts.halt?.()) throw e
        }
      }
    }
    if (opts.peer || !takesGateway(method)) return this.launchWarp(method, port, { ...opts, style })
    const until = Date.now() + (opts.timeoutMs ?? WARP_ATTEMPT_MS)
    for (const s of [style, style === 0 ? 1 : 0] as HelloStyle[]) {
      try {
        return await this.launchWarp(method, port, { ...opts, style: s, peer: takeGateway(this.gatewaysUsed), timeoutMs: WARP_OWN_GATEWAY_MS })
      } catch (e) {
        if (opts.halt?.()) throw e
      }
    }
    return this.launchWarp(method, port, { ...opts, style, timeoutMs: Math.max(WARP_OWN_GATEWAY_MS, until - Date.now()) })
  }

  /** Gateways that let a tunnel open and then held its traffic, by "method peer", and when. */
  private choked = new Map<string, number>()
  private isChoked(w: { method: WarpMethod; peer?: string }): boolean {
    return Date.now() - (this.choked.get(`${w.method} ${w.peer}`) ?? 0) < WARP_CHOKED_MS
  }

  /** The tunnel, once it has really carried something both ways and still does; closed and thrown out when it doesn't. */
  private async proven(w: WarpWinner, halt: () => boolean): Promise<WarpWinner> {
    if (await provesItself(w.port, WARP_PROOF_MS, halt)) {
      w.proven = true
      return w
    }
    this.warpChildren.delete(w.child)
    void killProcess(w.child)
    if (halt()) throw new Cancelled()
    if (!w.firefox) {
      this.choked.set(`${w.method} ${w.peer}`, Date.now())
      this.methodCuts.set(w.method, [...(this.methodCuts.get(w.method) ?? []).slice(-4), Date.now()])
    }
    this.log(`Free WARP: ${warpLabel(w.method)}${w.peer ? ` via ${w.peer}` : ''} connected, but nothing got through it`, 'warn')
    throw new Error(`${warpLabel(w.method)}: connected, but nothing got through`)
  }

  /** The WireGuard tunnel that is up: a second one on the same account would take its traffic. */
  private wireguardChild?: ChildProcess

  private get helloStyle(): HelloStyle {
    return this.readWarpState().helloStyle === 1 ? 1 : 0
  }

  /**
   * Starts one WARP attempt; resolves once Aether serves a working tunnel on `port`. `peer` is a
   * saved gateway to use without scanning; `fresh` ignores the last working gateway.
   */
  private async launchWarp(method: WarpMethod, port: number, opts: WarpLaunch = {}): Promise<WarpWinner> {
    const timeoutMs = opts.timeoutMs ?? (this.handoff ? (this.handoffMs ?? WARP_HANDOFF_MS) : WARP_ATTEMPT_MS)
    const account = opts.account ?? this.ownWarpAccount
    // Finding configs measures WARP itself, so Psiphon only rides along when connecting.
    const psiphon = this.psiphonChain && !opts.fresh ? { ...this.psiphonChain, port: await freePort() } : undefined
    const name = opts.sni ?? masqueSni(this.readWarpState())
    const hidden = method === 'h2-hidden'
    const style = hidden ? (opts.style ?? this.helloStyle) : undefined
    // Only a name the firewall can read can be what it cut a tunnel for.
    const sni = !showsServerName(method) || opts.firefox ? undefined : name
    if (method === 'wireguard' && this.wireguardChild?.exitCode === null && this.wireguardChild.signalCode === null) throw new Error('WireGuard: its account is in use by another tunnel')
    const relay: HelloRelay | undefined = hidden ? await startHelloRelay(this.paths.hello, style!) : undefined
    if (opts.halt?.()) {
      relay?.stop()
      throw new Cancelled()
    }
    return new Promise((resolve, reject) => {
      const t0 = Date.now()
      let won: WarpWinner | undefined
      let exit: string | undefined
      let gateway: string | undefined
      let refused = 0
      let stalls: number[] = []
      const abroad = opts.fresh || method !== 'h3' ? undefined : this.handoff
      const handoff = opts.firefox?.use === 'start' ? { proxyPort: opts.firefox.port } : abroad
      const child = this.spawnAether(warpArgs(method, port, account.config, opts.peer, opts.fresh, account.verify, psiphon, name, handoff, opts.firefox?.use === 'all' ? opts.firefox.port : relay?.port), `warp ${method}`, (text) => {
        if (won) {
          // Only Gool checks its exit before serving; the others print it just after.
          won.exit ??= warpExitCountry(text)
          if (method !== 'wireguard' && WARP_STALLED.test(text)) {
            won.stalled = true
            // Only a real connection moves to another name; tests measure the one they were given.
            if (opts.fresh) return
            const now = Date.now()
            stalls = [...stalls.filter((t) => now - t < WARP_STALL_WINDOW_MS), now]
            const often = stalls.length >= WARP_STALLS_TO_SWITCH
            if (often) stalls = []
            void this.warpStalled(won, often)
          }
          return
        }
        exit = warpExitCountry(text) ?? exit
        // The first edge is Gool's outer hop, the one a saved config has to name.
        gateway ??= warpGateway(text)
        if (WARP_EXIT_REFUSED.test(text) && ++refused >= WARP_MAX_EXIT_REFUSED) {
          clearTimeout(timer)
          child.kill()
          return reject(new Error(`${warpLabel(method)}: works, but Cloudflare gave it an exit in ${exit ?? "the refused country"} ${refused} times, so it can't give a foreign exit on this network`))
        }
        if (WARP_NO_IPV6.test(text)) {
          clearTimeout(timer)
          child.kill()
          return reject(new Error(`${warpLabel(method)}: this network has no IPv6`))
        }
        if (!warpReady(text, port)) return
        clearTimeout(timer)
        resolve(
          (won = {
            method,
            port,
            child,
            exit,
            peer: gateway,
            readyMs: Date.now() - t0,
            psiphonPort: psiphon?.port,
            sni,
            name,
            style,
            firefox: opts.firefox?.use,
            account,
            // With Psiphon inside, or a handshake made abroad, the tunnel can't simply be restarted.
            swappable: !opts.fresh && !psiphon && !abroad,
            wonAt: Date.now(),
            indirect: !!psiphon || !!abroad
          })
        )
      }, opts.quiet)
      opts.onChild?.(child)
      if (method === 'wireguard') {
        this.wireguardChild = child
        child.once('close', () => this.wireguardChild === child && (this.wireguardChild = undefined))
      }
      // 'close' and not 'exit', whose listeners killProcess takes off.
      child.once('close', () => relay?.stop())
      // A test's tunnel: Stop ends it at once, even while Bridge is connected.
      if (opts.fresh) {
        this.testChildren.add(child)
        child.once('close', () => this.testChildren.delete(child))
      }
      // It fails once the program has really ended, so the next one can have its port.
      let late = false
      const timer = setTimeout(() => {
        late = true
        child.kill()
      }, timeoutMs)
      // 'close' as well: killProcess takes the 'exit' listeners off, and then whoever waits for this tunnel (a
      // connect that was cancelled) would wait for ever; the window then said "reply was never sent".
      for (const event of ['exit', 'close'] as const) child.once(event, (code) => {
        clearTimeout(timer)
        if (!won) reject(new Error(`${warpLabel(method)}: ${late ? `no working gateway within ${timeoutMs / 1000} s` : `stopped (exit code ${code})`}`))
      })
    })
  }

  /** Runs one aether.exe to the end (or until `timeoutMs`), for creating the WARP account. */
  private runAether(args: string[], timeoutMs: number): Promise<void> {
    const child = this.spawnAether(args, 'warp')
    return new Promise((resolve) => {
      const timer = setTimeout(() => child.kill(), timeoutMs)
      child.once('close', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  /**
   * Starts a plain local SOCKS proxy into one of the user's own servers (see warpHelper) and
   * returns its port and process, or undefined when there is no server to use or it doesn't start.
   */
  /** Starts a separate core that offers just this server on a local SOCKS port. */
  private async launchLocalProxy(server: ServerProfile, name: string, through?: number): Promise<{ port: number; child: ChildProcess }> {
    const port = await freePort()
    if (server.engine === 'xray' && server.xray) {
      if (through) throw new Error(`${server.name} runs on Xray, and only a sing-box server can run inside another tunnel`)
      return { port, child: await this.launchXray([{ port, outbound: await this.pinXray(server.xray as XrayOutbound, true) }], name, this.realAdapter) }
    }
    const api: ClashApi = { port: await freePort(), secret: randomUUID() }
    const file = join(this.paths.dataDir, `${name}.json`)
    writeFileSync(file, JSON.stringify(buildHelperConfig(await this.pinAddress(server, true), port, api, through), null, 2))
    return { port, child: await launch(this.paths.singBox, file, this.paths.dataDir, api, (line, isErr) => isErr && /FATAL/.test(line) && this.coreLine(line, true)) }
  }

  /** Runs `use` with this server on a local SOCKS port, and stops the core afterwards. */
  private async withLocalProxy<T>(server: ServerProfile, name: string, use: (port: number) => Promise<T>): Promise<T> {
    let child: ChildProcess | undefined
    try {
      const proxy = await this.launchLocalProxy(server, name)
      child = proxy.child
      return await use(proxy.port)
    } finally {
      await killProcess(child)
    }
  }

  private async startWarpHelper(cancelled: () => boolean): Promise<{ port: number; child?: ChildProcess } | undefined> {
    const server = this.warpHelper?.()
    if (!server) {
      const port = await this.firefoxForWarp(cancelled)
      if (port) this.log("Free WARP: using Firefox VPN to reach Cloudflare's WARP service")
      return port ? { port } : undefined
    }
    try {
      const { port, child } = await this.launchLocalProxy(server, 'warp-helper')
      // Tracked with the aether processes, so a cancelled connect stops it too.
      this.warpChildren.add(child)
      child.once('exit', () => this.warpChildren.delete(child))
      this.log(`Free WARP: using "${server.name}" to reach Cloudflare's WARP service`)
      return { port, child }
    } catch (e) {
      this.log(`Free WARP: could not start "${server.name}" to create the account (${e instanceof Error ? e.message : e})`, 'warn')
      return undefined
    }
  }

  /**
   * The last resort when Cloudflare's WARP sign-up is blocked and there is no server of the user's
   * own to make the account through: one of the starter accounts in Bridge's daily list, picked at
   * random. They are public, so one is only used until replaceStarterAccount makes the user's own
   * account through the tunnel it opens.
   */
  private async useStarterAccount(dir: string): Promise<boolean> {
    for (const url of WARP_STARTER_LIST) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const links = (await res.text()).split(/\r?\n/).filter((l) => l.startsWith(WARP_SHARE_SCHEME))
        if (!links.length) throw new Error('the list is empty')
        writeFileSync(join(dir, WARP_IDENTITY_FILE), parseWarpShareLink(links[Math.floor(Math.random() * links.length)]).identity)
        writeFileSync(join(dir, WARP_STARTER_MARK), url)
        this.log("Free WARP: Cloudflare's sign-up is blocked here, so Bridge connects with a starter account from its daily list and then makes your own account through it")
        return true
      } catch (e) {
        this.log(`Free WARP: the starter accounts from ${new URL(url).hostname} didn't come (${e instanceof Error ? e.message : e})`, 'warn')
      }
    }
    return false
  }

  /**
   * Swaps a starter account (see useStarterAccount) for the user's own, made through the tunnel
   * that is up now, where Cloudflare's sign-up can be reached. Used from the next connection.
   */
  private async replaceStarterAccount(): Promise<void> {
    if (!existsSync(join(this.warpDir, WARP_STARTER_MARK)) || !this.probePort) return
    const dir = join(this.warpDir, `own-${randomUUID()}`)
    mkdirSync(dir, { recursive: true })
    try {
      this.log('Free WARP: making your own WARP account through the tunnel')
      await this.runAether(warpRegisterArgs(join(dir, 'aether.toml'), [], this.probePort), 60_000)
      const made = join(dir, WARP_IDENTITY_FILE)
      if (!existsSync(made)) return this.log('Free WARP: your own account could not be made yet; Bridge tries again next time', 'warn')
      writeFileSync(join(this.warpDir, WARP_IDENTITY_FILE), readFileSync(made, 'utf8'))
      rmSync(join(this.warpDir, WARP_STARTER_MARK), { force: true })
      this.log('Free WARP: your own WARP account is ready and is used from the next connection')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  private get hasWireguard(): boolean {
    return existsSync(join(this.warpDir, WARP_WG_IDENTITY_FILE))
  }

  /**
   * WireGuard races only once it has its account, never on a received config's, and not where the
   * user's WARP+ key would be lost: that is on the MASQUE account. A method chosen alone stays.
   */
  private readyMethods(methods: WarpMethod[], shared = false): WarpMethod[] {
    return methods.length < 2 || (this.hasWireguard && !shared && !this.readWarpState().plusOriginalLicense) ? methods : methods.filter((m) => m !== 'wireguard')
  }

  /**
   * Where the firewall stops every way that was raced, WireGuard, if it wasn't among them, may be
   * the one that gets through; its account is made first when there is none.
   */
  private async wireguardAtLast(account: WarpAccount, check: () => void, halt: () => boolean, opts: WarpLaunch = {}): Promise<WarpWinner | undefined> {
    this.log(`Free WARP: no other way got through, so Bridge tries WireGuard${this.hasWireguard ? '' : ', which needs an account of its own first'}`)
    this.progress('No way through yet; trying WireGuard')
    if (!this.hasWireguard) await this.runAether(warpRegisterArgs(account.config, ['--fragment'], undefined, 'wg'), WARP_WG_REGISTER_MS)
    check()
    if (!this.hasWireguard) return undefined
    return this.launchWarp('wireguard', await freePort(), { ...opts, account, halt, timeoutMs: WARP_WG_REGISTER_MS }).then((w) => this.proven(w, halt)).catch((e) => {
      check()
      this.log(`Free WARP: ${e instanceof Error ? e.message : e}`)
      return undefined
    })
  }

  /** Makes WireGuard's account through the tunnel that is up now, so WireGuard joins the race from the next connection. */
  private async addWireguardAccount(): Promise<void> {
    if (this.hasWireguard || !this.probePort || this.status.state !== 'running') return
    this.log('Free WARP: making an account for WireGuard through the tunnel')
    await this.runAether(warpRegisterArgs(join(this.warpDir, 'aether.toml'), [], this.probePort, 'wg'), 60_000)
    this.log(this.hasWireguard ? 'Free WARP: WireGuard is ready and is tried from the next connection' : 'Free WARP: the WireGuard account could not be made yet; Bridge tries again next time', this.hasWireguard ? 'info' : 'warn')
  }

  /**
   * Creates a WARP account in `dir`, trying each way in WARP_REGISTER_TRIES until one works.
   * While connected, the VPN itself is tried first: it reaches a blocked sign-up service.
   */
  private async registerWarp(checkCancelled: () => void, dir = this.warpDir): Promise<void> {
    const config = join(dir, 'aether.toml')
    const done = () => existsSync(join(dir, WARP_IDENTITY_FILE))
    this.log(dir === this.warpDir ? 'Free WARP: creating a WARP account (first use only, can take a few minutes)' : 'Free WARP: creating a separate WARP account')
    this.progress('Creating a free WARP account (first time only)')
    if (this.status.state === 'running' && this.probePort) {
      this.log('Free WARP: creating the account through the VPN')
      await this.runAether(warpRegisterArgs(config, [], this.probePort), 60_000)
      if (done()) return this.log('Free WARP: account created')
    }
    for (const t of WARP_REGISTER_TRIES) {
      const cancelled = () => {
        try {
          checkCancelled()
          return false
        } catch {
          return true
        }
      }
      const helper = t.via ? await this.startWarpHelper(cancelled) : undefined
      checkCancelled()
      if (t.via && !helper) continue
      this.log(`Free WARP: creating the account ${t.label}`)
      await this.runAether(warpRegisterArgs(config, t.args, helper?.port), t.timeoutMs)
      if (helper?.child) {
        this.warpChildren.delete(helper.child)
        await killProcess(helper.child)
      } else if (helper && this.status.state !== 'starting') this.leaveFirefoxIfUnused()
      checkCancelled()
      if (done()) return this.log('Free WARP: account created')
    }
    // Only for the user's own account: a link shared with a friend or a WARP+ account must be new.
    if (dir === this.warpDir && (await this.useStarterAccount(dir))) return
    const via = this.warpHelper?.() ? '' : ' Adding one of your own servers, or Firefox VPN, lets Bridge create it through that.'
    throw new Error(`Free WARP: could not create a WARP account, because Cloudflare's WARP service is blocked on this network right now (see Logs).${via}`)
  }

  /**
   * For the free WARP server, starts aether.exe and returns the server as sing-box should see
   * it: a SOCKS hop into Aether. With method "auto", the MASQUE methods all run at once (each on
   * its own port) and the first one that carries real traffic wins; the others are stopped.
   */
  /** Firefox VPN: turns on its core's proxy and connects sing-box to that local SOCKS port. */
  private async viaFirefox(server: ServerProfile, gen: number): Promise<ServerProfile> {
    const where = server.firefox?.location
    this.log(`Firefox VPN: connecting${where ? ` in ${where}` : ' (recommended location)'}`)
    this.progress('Connecting to Firefox VPN')
    const port = await this.firefox.connect(
      where,
      async (p) => (await quickPing(p, 6000)) !== undefined,
      () => this.status.state !== 'starting' || gen !== this.startGen
    )
    this.checkCancelled(gen)
    this.log(`Firefox VPN connected (local SOCKS ${port})`)
    const inner = server.firefox?.psiphon ? await this.psiphonInFirefox(server.firefox.psiphon, port, gen) : undefined
    return { ...server, outbound: socksOutbound(inner ?? port) }
  }

  // ---------- one way inside another ----------

  /** One of the user's own servers, for a hop that names it. */
  findServer?: (id: string) => ServerProfile | undefined

  /**
   * Opens one tunnel on a local SOCKS port: straight from this computer, or through the one on
   * `o.through`. `warp` opens plain WARP, which connecting and testing do differently.
   */
  private async openHop(hop: Hop, o: OpenOptions, warp: () => Promise<Opened>): Promise<Opened> {
    const tracked = (child: ChildProcess, port: number): Opened => ({
      port,
      child,
      stop: async () => {
        this.warpChildren.delete(child)
        await killProcess(child)
      }
    })
    switch (hop.kind) {
      case 'opera':
      case 'veepn':
      case 'onevpn':
      case 'vpngate':
        return this.free.openNetwork(hop.kind, hop.location, o)
      case 'tor':
        return this.free.openTor(hop.location, o)
      case 'lantern':
        return this.free.openLantern(hop.location, o)
      case 'proton':
        return this.proton.open(hop.location, o)
      case 'firefox':
        return {
          port: await this.firefox.connect(hop.location, async (p) => (await quickPing(p, 6000)) !== undefined, o.cancelled, undefined, o.through),
          stop: () => this.firefox.disconnect()
        }
      case 'server': {
        const server = hop.serverId ? this.findServer?.(hop.serverId) : undefined
        if (!server) throw new Error('The server chosen for this tunnel is gone; pick another one')
        const { port, child } = await this.launchLocalProxy(server, `hop-${(this.hopFile = (this.hopFile + 1) % 8)}`, o.through)
        this.warpChildren.add(child)
        child.once('exit', () => this.warpChildren.delete(child))
        const opened = tracked(child, port)
        for (let i = 0; i < 3 && !o.cancelled(); i++) if ((await quickPing(port, 6000)) !== undefined) return opened
        await opened.stop()
        throw new Error(`${server.name} did not answer`)
      }
      case 'warp': {
        if (!o.through) return this.testingWays ? warp() : this.steadyTunnel('WARP', o.cancelled, (halt, spare) => this.openWarpApart(halt, false, spare))
        if (!this.paths.aether || !existsSync(this.paths.aether)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
        mkdirSync(this.warpDir, { recursive: true })
        if (!existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) {
          this.log('Free WARP: creating a WARP account through the outer tunnel')
          await this.runAether(warpRegisterArgs(join(this.warpDir, 'aether.toml'), [], o.through), 60_000)
          if (!existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) throw new Error('could not create a WARP account through the outer tunnel')
        }
        // Inside another tunnel nobody on this line reads its server name, and only TCP is sure to pass: HTTP/2.
        const through = o.through
        const inside = async (halt: () => boolean): Promise<Opened> => {
          let last: unknown
          for (let i = 0; i < 3; i++) {
            if (halt()) throw new Cancelled()
            try {
              const w = await this.launchWarp('h2', await freePort(), { peer: takeGateway(this.gatewaysUsed), timeoutMs: WARP_INSIDE_MS, fresh: true, account: this.ownWarpAccount, firefox: { use: 'all', port: through }, halt }).then((up) => this.proven(up, halt))
              return { ...tracked(w.child, w.port), stalled: () => !!w.stalled }
            } catch (e) {
              last = e
            }
          }
          throw last
        }
        return this.testingWays ? inside(o.cancelled) : this.steadyTunnel(`WARP through ${WAY_NAMES[o.inside as Exclude<WayKind, 'server'>] ?? 'your server'}`, o.cancelled, inside, through)
      }
      case 'google':
      case 'dns':
        return this.own.open(hop.kind, o)
      case 'friend':
      case 'psiphon': {
        const friend = hop.kind === 'friend'
        const bin = this.paths.psiphon
        if (!bin || !existsSync(bin) || !this.paths.aether || !existsSync(this.paths.aether)) throw new Error('Psiphon (psiphon-tunnel-core.exe) not found; reinstall Bridge')
        mkdirSync(this.warpDir, { recursive: true })
        const port = await freePort()
        const data = join(this.warpDir, friend ? 'friend-psiphon' : `${o.inside ?? 'own'}-psiphon`)
        const start = (): ChildProcess => this.spawnAether([...psiphonArgs(port, friend ? undefined : o.through, data, bin, friend ? undefined : hop.location), ...(friend ? ['--psiphon-config', this.own.friendConfig()] : [])], friend ? 'friend' : 'psiphon', (text) => (locked ||= /tryDatastoreOpenDB/.test(text)))
        let locked = false
        let child = start()
        let retried = false
        const opened = (): Opened => tracked(child, port)
        const deadline = Date.now() + PSIPHON_READY_MS
        while ((child.exitCode === null || (locked && !retried)) && Date.now() < deadline && !o.cancelled()) {
          // One stopped in the moment it started can leave Psiphon's own program behind, with its data file locked.
          if (locked && !retried) {
            retried = true
            if (await stopOrphans(bin, data).catch(() => 0)) {
              this.log('Psiphon: one left behind held its data file; stopped it and starting again')
              await opened().stop()
              child = start()
            }
            continue
          }
          if (await quickExit(port).catch(() => undefined)) return opened()
          await new Promise((r) => setTimeout(r, 1000))
        }
        const why = o.cancelled() ? 'Cancelled' : child.exitCode !== null ? 'Psiphon could not start (see the [psiphon] lines above)' : `Psiphon did not connect within ${PSIPHON_READY_MS / 1000} s`
        await opened().stop()
        throw new Error(why)
      }
    }
  }

  // ---------- emergency mode ----------

  /** The user's own servers and public configs that emergency mode may use, best first (from index.ts). */
  emergencyServers?: () => ServerProfile[]
  private emergency?: { port: SwitchPort; way: Candidate; opened: Opened; gen: number; looking: boolean; lookedAt: number; timer: NodeJS.Timeout }

  private get emergencyFile(): string {
    return join(this.paths.dataDir, 'emergency.json')
  }
  private readEmergency(): EmergencyMemory {
    try {
      const m = JSON.parse(readFileSync(this.emergencyFile, 'utf8')) as Partial<EmergencyMemory>
      return { ok: m.ok ?? {}, dead: m.dead ?? {} }
    } catch {
      return { ok: {}, dead: {} }
    }
  }
  private noteEmergency(way: Candidate, what: keyof EmergencyMemory): void {
    const m = this.readEmergency()
    m[what][hopsKey(way.hops)] = Date.now()
    if (what === 'ok') delete m.dead[hopsKey(way.hops)]
    try {
      writeFileSync(this.emergencyFile, JSON.stringify(m))
    } catch {
      // Only a hint for the next time.
    }
  }

  /** Everything emergency mode can use now. Never Firefox VPN, which spends the user's monthly data. */
  private emergencyWays(): Candidate[] {
    // Proton VPN only for someone signed in to it with their own account.
    const kinds: WayKind[] = ['warp', ...FREE_KINDS.filter((k) => k !== 'proton' || !!this.proton.user), ...this.own.ready()]
    const servers = (this.emergencyServers?.() ?? []).map((s): Candidate => ({ hops: [{ kind: 'server', serverId: s.id }], name: s.name }))
    const all = [...kinds.map((kind): Candidate => ({ hops: [{ kind }], name: WAY_NAMES[kind as Exclude<WayKind, 'server'>] })), ...servers]
    return emergencyOrder(all, this.readEmergency(), Date.now())
  }

  /** Opens one way for emergency mode and makes sure it really carries what is blocked here. */
  private async openProven(c: Candidate, halt: () => boolean): Promise<Opened> {
    const opened = await this.openHop(c.hops[0], { cancelled: halt, apart: this.emergency?.way.hops[0].kind === 'tor' ? 'emergency' : undefined }, () => this.openWarpApart(halt))
    if (opened.child) this.testChildren.delete(opened.child)
    try {
      const slow = isSlowWay(c.hops)
      if ((await quickPing(opened.port, slow ? 20_000 : 8000)) === undefined && !halt() && (await quickPing(opened.port, slow ? 20_000 : 8000)) === undefined) throw new Error('connected, but nothing got through')
      // Iran's networks let some tunnels open and then hold them after a few packets.
      if (!slow && !halt() && !(await opensBlocked(opened.port))) throw new Error('connected, but no blocked site opened through it')
      return opened
    } catch (e) {
      await opened.stop().catch(() => undefined)
      throw e
    }
  }

  /** Tries these ways side by side and tells the status about each. */
  private async raceEmergency(ways: Candidate[], cancelled: () => boolean): Promise<{ way: Candidate; opened: Opened } | undefined> {
    const tries: EmergencyTry[] = []
    const show = (progress?: string) => {
      const emergency = tries.map((x) => ({ ...x }))
      if (this.status.state === 'starting') this.setStatus({ ...this.status, emergency, ...(progress ? { progress } : {}), hops: tries.filter((x) => x.state === 'trying').slice(-1)[0]?.hops ?? this.status.hops })
      else if (this.status.state === 'running') this.setStatus({ ...this.status, emergency })
    }
    const mark = (c: Candidate, state: EmergencyTry['state']) => {
      const t = tries.find((x) => x.hops === c.hops)
      if (t) t.state = state
      else tries.push({ hops: c.hops, state })
    }
    const won = await raceWays(ways, {
      open: (c, halt) => this.openProven(c, halt),
      cancelled,
      staggerMs: EMERGENCY_NEXT_MS,
      onTry: (c, running) => {
        this.log(`Emergency mode: trying ${c.name}${running.length > 1 ? ` beside ${running.length - 1} other(s)` : ''}`)
        mark(c, 'trying')
        show(`Trying every way: ${c.name}`)
      },
      onFail: (c, error) => {
        this.log(`Emergency mode: ${c.name} doesn't work now (${error})`, 'warn')
        mark(c, 'failed')
        show()
      }
    })
    if (won) {
      // The others were only stopped, not found to be blocked.
      for (let i = tries.length - 1; i >= 0; i--) if (tries[i].state === 'trying' && tries[i].hops !== won.way.hops) tries.splice(i, 1)
      mark(won.way, 'on')
      this.noteEmergency(won.way, 'ok')
      show()
    }
    return won
  }

  private sideWay?: Promise<void>

  /**
   * Runs `use` through whichever way opens first, for what this network doesn't let through by itself: an
   * update, for example. Connected, that is the VPN. Connecting meanwhile ends it. `slow`: ways good only for
   * a few kilobytes count too.
   */
  async withAnyWay<T>(use: (port: number, signal: AbortSignal) => Promise<T>, slow = false): Promise<T> {
    const stop = new AbortController()
    if (this.vpnPort) return use(this.vpnPort, stop.signal)
    if (this.status.state !== 'stopped' || this.sideWay || this.scanningWarp) throw new Error('Bridge is busy; try again in a moment')
    const gen = this.startGen
    const cancelled = () => this.status.state !== 'stopped' || gen !== this.startGen
    let done = (): void => undefined
    this.sideWay = new Promise((r) => (done = r))
    const watch = setInterval(() => cancelled() && stop.abort(), 200)
    let opened: Opened | undefined
    try {
      const won = await this.raceEmergency(this.emergencyWays().filter((c) => slow || !isSlowWay(c.hops)), cancelled)
      opened = won?.opened
      if (!won) throw new Error(cancelled() ? 'Cancelled' : 'No way got through')
      this.log(`Going through ${won.way.name} for this`)
      return await use(won.opened.port, stop.signal)
    } finally {
      clearInterval(watch)
      await opened?.stop().catch(() => undefined)
      this.sideWay = undefined
      done()
    }
  }

  private async viaEmergency(server: ServerProfile, gen: number): Promise<ServerProfile> {
    this.progress('Trying every way')
    const won = await this.raceEmergency(this.emergencyWays(), () => this.status.state !== 'starting' || gen !== this.startGen)
    this.checkCancelled(gen)
    if (!won) throw new Error('No way got through. Check that your internet works at all, or set up one more way on the Free page.')
    const port = new SwitchPort()
    await port.open(won.opened.port)
    this.emergency = { port, way: won.way, opened: won.opened, gen, looking: false, lookedAt: 0, timer: setInterval(() => void this.findBetterEmergency(), EMERGENCY_BETTER_MS) }
    this.openedWay = { hops: won.way.hops, failed: [] }
    this.log(`Emergency mode: connected with ${won.way.name}`)
    return { ...server, outbound: socksOutbound(port.port) }
  }

  /** The way in use went silent: the others are tried while the VPN stays up, and the first that works takes over. */
  private async emergencyFailing(): Promise<void> {
    const e = this.emergency
    if (!e || e.looking || Date.now() - e.lookedAt < EMERGENCY_AGAIN_MS) return
    e.looking = true
    // Only after a search that found nothing does the next one wait.
    let again = 0
    try {
      // One missed check says little: it is asked again, twice and from two sides, before the others get their turn.
      if (await answers(e.opened.port, isSlowWay(e.way.hops) ? 15_000 : 5000)) return
      this.log(`Emergency mode: ${e.way.name} stopped carrying traffic, so Bridge looks for another way`, 'warn')
      // With the computer's own internet down too, it says nothing about this way.
      if (this.status.health?.internet?.ok) this.noteEmergency(e.way, 'dead')
      const moved = await this.moveEmergency(e, this.emergencyWays(), () => this.failingSince === undefined)
      if (!moved && this.emergency === e && this.failingSince !== undefined) {
        again = Date.now()
        this.log('Emergency mode: nothing got through; trying again soon', 'warn')
      }
    } finally {
      e.looking = false
      e.lookedAt = again
    }
  }

  /** On Tor, the Google relay, the DNS tunnel or VPN Gate: whether a faster way opens again. */
  private async findBetterEmergency(): Promise<void> {
    const e = this.emergency
    if (!e || e.looking || !isSlowWay(e.way.hops) || this.status.state !== 'running') return
    e.looking = true
    try {
      await this.moveEmergency(e, this.emergencyWays().filter((c) => !isSlowWay(c.hops)), () => false)
    } finally {
      e.looking = false
    }
  }

  private async moveEmergency(e: NonNullable<Core['emergency']>, ways: Candidate[], enough: () => boolean): Promise<boolean> {
    const gone = () => this.emergency !== e || this.status.state !== 'running'
    const won = await this.raceEmergency(ways, () => gone() || enough())
    if (!won) return false
    if (gone()) {
      await won.opened.stop()
      return false
    }
    const before = e.opened
    Object.assign(e, { way: won.way, opened: won.opened })
    e.port.switchTo(won.opened.port)
    this.failingSince = undefined
    this.openedWay = { hops: won.way.hops, failed: [] }
    this.log(`Emergency mode: moved to ${won.way.name} without disconnecting`)
    this.setStatus({ ...this.status, hops: won.way.hops, health: undefined, exit: undefined, switchedAt: Date.now() })
    void before.stop().catch(() => undefined)
    if (this.api) await this.setQuic(this.api, !(await refusesUdp(won.opened.port)))
    return true
  }

  /** Each server that is a tunnel of its own has its own settings file: the full test opens several at once. */
  private hopFile = 0

  private hopName(hop: Hop): string {
    return hop.kind === 'server' ? (this.findServer?.(hop.serverId ?? '')?.name ?? 'your server') : WAY_NAMES[hop.kind]
  }

  /** What carried the way in use, for the status: the tunnels really opened, and the relays that didn't answer before. */
  private openedWay?: { hops: Hop[]; failed: RelayKind[] }

  private wayStatus(): Pick<CoreStatus, 'hops' | 'relaysFailed'> {
    const way = this.openedWay
    return { hops: way?.hops, relaysFailed: way?.failed.length ? way.failed : undefined }
  }

  /**
   * Psiphon, Opera, VeePN, Tor, or the advanced connection: opens the tunnels in order and gives sing-box
   * the last one's port. A single one whose relay is automatic goes through openRelayed.
   */
  private async viaWay(server: ServerProfile, gen: number): Promise<ServerProfile> {
    const { relay } = server.way!
    // A single way whose relay was chosen by hand: that relay opens first, then the way inside it.
    const pinned = server.way!.hops.length === 1 ? relayHop(relay) : undefined
    const hops = pinned ? [pinned, server.way!.hops[0]] : server.way!.hops
    const cancelled = () => this.status.state !== 'starting' || gen !== this.startGen
    const watch = (name: string, opened: Opened) => {
      // A tunnel of a test's kind is the one in use now: stopping a test must leave it alone.
      if (opened.child) this.testChildren.delete(opened.child)
      // The health check then finds nothing answering, and Bridge connects again (see watchHealth in index.ts).
      opened.child?.once('exit', (code) => this.status.state === 'running' && gen === this.startGen && this.log(`${name} stopped unexpectedly (exit code ${code})`, 'error'))
    }
    if (hops.length === 1 && relay !== 'none' && !pinned) {
      const won = await this.openRelayed(hops[0], cancelled)
      this.checkCancelled(gen)
      if (won.outer) watch(this.hopName({ kind: won.relay as WayKind }), won.outer)
      watch(this.hopName(hops[0]), won.opened)
      return { ...server, outbound: socksOutbound(won.opened.port) }
    }
    let outer: { hop: Hop; opened: Opened } | undefined
    for (const hop of hops) {
      const name = this.hopName(hop)
      const inside = outer && this.hopName(outer.hop)
      this.log(`Connecting to ${name}${hop.location ? ` (${hop.location})` : ''}${inside ? ` through ${inside}` : ''}`)
      this.progress(inside ? `Connecting ${name} through ${inside}` : `Connecting to ${name}`, hops)
      const opened = await this.openHop(hop, { through: outer?.opened.port, inside: outer?.hop.kind, cancelled, progress: (text) => this.progress(text) }, () => this.openWarpApart(cancelled))
      this.checkCancelled(gen)
      this.log(`${name} connected (local SOCKS ${opened.port})`)
      watch(name, opened)
      outer = { hop, opened }
    }
    this.openedWay = { hops, failed: [] }
    return { ...server, outbound: socksOutbound(outer!.opened.port) }
  }

  /**
   * Opens `hop` through whichever relay gets it there: the computer's own line or another free way. The
   * next relay starts when one fails, or has been silent for a while; the first that carries a request
   * wins and the others are stopped. Bridge starts with it next time.
   */
  private async openRelayed(hop: Hop, cancelled: () => boolean, skip: RelayKind[] = []): Promise<{ relay: RelayKind; outer?: Opened; opened: Opened }> {
    const name = this.hopName(hop)
    const called = (r: RelayKind) => (r === 'none' ? 'your own internet' : this.hopName({ kind: r }))
    const dead = this.deadRelay && this.deadRelay.kind === hop.kind && Date.now() - this.deadRelay.at < RELAY_DEAD_MS ? this.deadRelay.relay : undefined
    const net = await this.network()
    const here = this.relayHere(hop.kind, net)
    const last = here ?? this.lastRelay(hop.kind)
    const order = relayOrder(hop.kind, last, dead, this.relaysSeen(hop.kind), here).filter((r) => !skip.includes(r))
    if (here && here !== 'none' && order[0] === here) this.log(`${name}: it connected through ${called(here)} on this network last time, so that goes first`)
    const failed: RelayKind[] = []
    const errors: string[] = []
    let won: { relay: RelayKind; outer?: Opened; opened: Opened } | undefined
    const halt = () => cancelled() || !!won
    let signingIn = false
    const attempt = async (relay: RelayKind): Promise<void> => {
      let outer: Opened | undefined
      let opened: Opened | undefined
      try {
        if (relay !== 'none') outer = await this.openHop({ kind: relay }, { cancelled: halt }, () => this.openWarpApart(halt))
        if (halt()) throw new Cancelled()
        const progress = relay === 'none' ? (text: string) => ((signingIn = true), this.progress(text)) : undefined
        opened = await this.openHop(hop, { through: outer?.port, inside: relay === 'none' ? undefined : relay, cancelled: halt, progress }, () => this.openWarpApart(halt))
        if ((await quickPing(opened.port, 8000)) === undefined && (await quickPing(opened.port, 8000)) === undefined) throw new Error('connected, but nothing got through')
        if (halt()) throw new Cancelled()
        won = { relay, outer, opened }
      } catch (e) {
        await opened?.stop()
        await outer?.stop()
        if (halt()) return
        failed.push(relay)
        errors.push(`${called(relay)}: ${e instanceof Error ? e.message : e}`)
        this.log(`${name}: no answer through ${called(relay)} (${e instanceof Error ? e.message : e})`, 'warn')
      }
    }
    const running: Promise<void>[] = []
    let before: RelayKind | undefined
    for (const relay of order) {
      if (halt()) break
      const trying: Hop[] = relay === 'none' ? [hop] : [{ kind: relay }, hop]
      if (before !== undefined) {
        this.log(`${name}: ${called(before)} doesn't answer${failed.includes(before) ? '' : ' yet'}, so Bridge tries ${called(relay)}`)
        this.progress(relay === 'none' ? `Connecting to ${name}` : `Switching the relay: connecting ${name} through ${called(relay)}`, trying)
      } else {
        this.log(`Connecting to ${name}${hop.location ? ` (${hop.location})` : ''}${relay === 'none' ? '' : ` through ${called(relay)}`}`)
        this.progress(relay === 'none' ? `Connecting to ${name}` : `Connecting ${name} through ${called(relay)}`, trying)
      }
      before = relay
      const one = attempt(relay)
      running.push(one)
      // Firefox VPN has a single program, so its relays take turns.
      const slow = hop.kind === 'tor' || relay === 'tor'
      const helped = relay === 'none' && !!last && last !== 'none'
      const patience = hop.kind === 'firefox' ? Infinity : helped ? (slow ? RELAY_OWN_LINE_TOR_MS : RELAY_OWN_LINE_MS) : slow ? RELAY_NEXT_TOR_MS : RELAY_NEXT_MS
      await Promise.race([one, pauseUntil(patience, halt)])
      if (relay === 'none' && signingIn && hop.kind !== 'tor') await Promise.race([one, pauseUntil(RELAY_SIGN_IN_MS, halt)])
    }
    const all = Promise.all(running)
    await Promise.race([all, pauseUntil(Infinity, halt)])
    if (cancelled()) {
      const open = won as { outer?: Opened; opened: Opened } | undefined
      await open?.opened.stop()
      await open?.outer?.stop()
      throw new Cancelled()
    }
    if (!won) throw new Error(`${name} could not connect through any relay: ${errors.join('; ')}`)
    const { relay, opened } = won as { relay: RelayKind; opened: Opened }
    this.log(`${name} connected${relay === 'none' ? '' : ` through ${called(relay)}`} (local SOCKS ${opened.port})`)
    this.rememberRelay(hop.kind, relay, net)
    this.openedWay = { hops: relay === 'none' ? [hop] : [{ kind: relay }, hop], failed }
    return won
  }

  // ---------- "Auto connection", and the free way the user's own configs go through ----------

  /** A free way's saved choices (its location, and whether it may use a relay), from its entry on the Servers page (index.ts). */
  savedWay?: (kind: WayKind) => { location?: string; relay?: Relay } | undefined

  private get autoFile(): string {
    return join(this.paths.dataDir, 'free-auto.json')
  }
  /** The free way "Auto connection" connected through last: it is tried first next time. */
  /** What Auto connection remembers: the way that connected last anywhere, and what it saw on each network. */
  private readAuto(): { last?: WayKind; networks?: Record<string, AutoSeen> } {
    try {
      return JSON.parse(readFileSync(this.autoFile, 'utf8')) as { last?: WayKind; networks?: Record<string, AutoSeen> }
    } catch {
      return {}
    }
  }
  /** Notes on this network (when it is known) that `kind` connected or didn't; `last` is the one that connected last anywhere. */
  private noteAuto(kind: WayKind, ok: boolean, net: string | undefined): void {
    const all = this.readAuto()
    const networks = { ...(all.networks ?? {}) }
    if (net) {
      const seen = { ...(networks[net] ?? {}) }
      const was = seen[kind]
      seen[kind] = ok ? { ...was, ok: Date.now(), n: 0 } : { ...was, fail: Date.now(), n: (was?.n ?? 0) + 1 }
      networks[net] = seen
      // Only the networks seen most lately are kept: a laptop meets many cafés.
      const newest = (s: AutoSeen) => Math.max(0, ...Object.values(s).flatMap((x) => [x?.ok ?? 0, x?.fail ?? 0]))
      for (const old of Object.keys(networks).sort((a, b) => newest(networks[b]) - newest(networks[a])).slice(AUTO_NETWORKS_KEPT)) delete networks[old]
    }
    try {
      writeFileSync(this.autoFile, JSON.stringify({ last: ok ? kind : all.last, networks }))
    } catch {
      // Only an order to try them in; the next connect writes it again.
    }
  }

  /** Whether this copy of Bridge has the program a free way needs. */
  private wayInstalled(kind: WayKind): boolean {
    const has = (p?: string) => !!p && existsSync(p)
    if (kind === 'warp') return has(this.paths.aether)
    if (kind === 'psiphon') return has(this.paths.psiphon) && has(this.paths.aether)
    if (kind === 'firefox') return this.firefox.installed
    // Proton VPN is there only with the user's own account signed in.
    if (kind === 'proton') return this.proton.installed && !!this.proton.user
    return (FREE_KINDS as readonly string[]).includes(kind) && this.free.installed(kind as Exclude<FreeKind, 'psiphon' | 'proton'>)
  }

  /**
   * A tunnel only for Proton VPN's API (signing in, the server list, this computer's key), where Proton's site
   * is blocked: Bridge's own connection while it is on, else one of the user's own servers, WARP, Psiphon,
   * Lantern or Tor. WireGuard itself still goes straight. Undefined when none of them reached the internet.
   */
  private async protonRoute(halt: () => boolean, onVia?: (name: string) => void, skip: Set<string> = new Set(), only?: string): Promise<(Opened & { via?: string }) | undefined> {
    const works = async (port: number) => (await quickPing(port, 12_000)) !== undefined
    // Connected already: the way in use reaches Proton's site, and nothing more has to open.
    const running = this.status.state === 'running' ? this.status.proxyPort : undefined
    if (running && !only && !skip.has('connection') && !halt() && (await works(running))) {
      this.log('Proton VPN: reaching its API through the connection in use')
      return { port: running, stop: async () => undefined, via: 'connection' }
    }
    this.log("Proton VPN: its site may be filtered here, so Bridge reaches it through another of its ways")
    const tries: { key?: string; name: string; open: () => Promise<Opened> }[] = [
      // WARP first: it carries Proton's check page (a heavy one) fast; the user's own servers next, then the slower ways.
      ...(['warp'] as const)
        .filter((k) => this.wayInstalled(k))
        .map((k) => ({
          key: k as string,
          name: WAY_NAMES[k],
          open: () => (k === 'warp' ? this.openWarpApart(halt) : this.openHop({ kind: k }, { cancelled: halt, inside: 'proton-api', apart: 'sign-in-proton' }, () => this.openWarpApart(halt)))
        })),
      ...(this.emergencyServers?.() ?? [])
        .filter((s) => !!this.findServer?.(s.id))
        .slice(0, 2)
        .map((s) => ({ key: `server:${s.id}`, name: s.name, open: () => this.openHop({ kind: 'server', serverId: s.id }, { cancelled: halt }, () => this.openWarpApart(halt)) })),
      ...(['psiphon', 'lantern', 'tor'] as const)
        .filter((k) => this.wayInstalled(k))
        .map((k) => ({
          key: k as string,
          name: WAY_NAMES[k],
          open: () => (this.openHop({ kind: k }, { cancelled: halt, inside: 'proton-api', apart: 'sign-in-proton' }, () => this.openWarpApart(halt)))
        }))
    ]
    // One of the user's own configs picked for the sign-in, even one not among the first two above.
    const picked = only?.startsWith('server:') ? this.findServer?.(only.slice(7)) : undefined
    if (picked && !tries.some((x) => x.key === only)) tries.push({ key: only, name: picked.name, open: () => this.openHop({ kind: 'server', serverId: picked.id }, { cancelled: halt }, () => this.openWarpApart(halt)) })
    if (only) this.log(`Proton VPN: signing in only through the way chosen (${tries.find((x) => x.key === only)?.name ?? only})`)
    for (const t of tries.filter((x) => !skip.has(x.name) && (!only || x.key === only))) {
      if (halt()) return undefined
      onVia?.(t.name)
      this.log(`Proton VPN: trying to reach its API through ${t.name}`)
      const opened = await t.open().catch((e: unknown) => {
        this.log(`Proton VPN: ${t.name} didn't open (${e instanceof Error ? e.message : e})`, 'warn')
        return undefined
      })
      if (!opened) continue
      if (opened.child) this.testChildren.delete(opened.child)
      if (!halt() && (await works(opened.port))) {
        this.log(`Proton VPN: reaching its API through ${t.name}`)
        return Object.assign(opened, { via: t.name })
      }
      await opened.stop().catch(() => undefined)
    }
    if (!halt()) this.log("Proton VPN: none of Bridge's ways reached its API; asking it straight", 'warn')
    return undefined
  }

  /** A tunnel that ends by itself while connected: the health check then finds nothing answering, and Bridge connects again. */
  private watchOpened(name: string, opened: Opened, gen: number): void {
    if (opened.child) this.testChildren.delete(opened.child)
    opened.child?.once('exit', (code) => this.status.state === 'running' && gen === this.startGen && this.log(`${name} stopped unexpectedly (exit code ${code})`, 'error'))
  }

  /**
   * Opens one free way by itself, as picking it on the Servers page does: with its own location, and through
   * its relays (the own line first, then other free ways) unless they are off for it. WARP and Firefox VPN
   * open as they do inside a combined tunnel. Returns the local SOCKS port.
   */
  private async openFreeAlone(kind: WayKind, cancelled: () => boolean, gen: number): Promise<number> {
    const saved = this.savedWay?.(kind)
    const hop: Hop = { kind, location: saved?.location }
    const name = WAY_NAMES[kind as Exclude<WayKind, 'server'>] ?? kind
    // Its relay chosen by hand: that one opens first, then the way inside it.
    const pinned = kind === 'warp' || kind === 'firefox' ? undefined : relayHop(saved?.relay)
    if (pinned) {
      const outer = await this.openHop(pinned, { cancelled, progress: (text) => this.progress(text) }, () => this.openWarpApart(cancelled))
      try {
        if (cancelled()) throw new Cancelled()
        this.log(`${this.hopName(pinned)} connected (local SOCKS ${outer.port}); opening ${name} through it`)
        const opened = await this.openHop(hop, { through: outer.port, inside: pinned.kind, cancelled, progress: (text) => this.progress(text) }, () => this.openWarpApart(cancelled))
        if (cancelled()) {
          await opened.stop()
          throw new Cancelled()
        }
        this.watchOpened(this.hopName(pinned), outer, gen)
        this.watchOpened(name, opened, gen)
        this.openedWay = { hops: [pinned, hop], failed: [] }
        return opened.port
      } catch (e) {
        await outer.stop().catch(() => undefined)
        throw e
      }
    }
    if (kind === 'warp' || kind === 'firefox' || saved?.relay === 'none') {
      const opened = await this.openHop(hop, { cancelled, progress: (text) => this.progress(text) }, () => this.openWarpApart(cancelled))
      if (cancelled()) {
        await opened.stop()
        throw new Cancelled()
      }
      this.watchOpened(name, opened, gen)
      this.openedWay = { hops: [hop], failed: [] }
      return opened.port
    }
    const won = await this.openRelayed(hop, cancelled)
    if (won.outer) this.watchOpened(this.hopName({ kind: won.relay as WayKind }), won.outer, gen)
    this.watchOpened(name, won.opened, gen)
    return won.opened.port
  }

  /** "Auto connection": the installed free ways in turn (AUTO_FREE_ORDER, the one that worked last first) until one connects. */
  private async openAutoFree(cancelled: () => boolean, gen: number, carrying = false): Promise<{ kind: WayKind; port: number }> {
    // Proton VPN carries nothing but its own line, so not when the user's own configs go through Auto.
    // This network's own record first; a network not seen yet starts with the way that connected last anywhere.
    const net = await this.network()
    const memory = this.readAuto()
    const seen = net ? memory.networks?.[net] : undefined
    const order = (seen ? autoOrderOn(seen, Date.now(), memory.last) : autoOrder(memory.last)).filter((k) => this.wayInstalled(k) && !(carrying && k === 'proton'))
    if (!order.length) throw new Error('No free way is installed; reinstall Bridge')
    if (seen && order[0] && seen[order[0]]?.ok) this.log(`Auto: ${WAY_NAMES[order[0] as Exclude<WayKind, 'server'>]} connected on this network before, so it goes first`)
    const missed: string[] = []
    // Failures are written only once another way connects: when none does, the network itself is down
    // (or moving), and that says nothing about the ways, so it mustn't wipe out what was learned.
    const failedHere: WayKind[] = []
    this.autoConnected = undefined
    for (const kind of order) {
      if (cancelled()) throw new Cancelled()
      const name = WAY_NAMES[kind as Exclude<WayKind, 'server'>]
      this.log(`Auto: trying ${name}`)
      this.progress(`Auto: trying ${name}`, [{ kind }])
      try {
        const port = await this.openFreeAlone(kind, cancelled, gen)
        this.log(`Auto: connected through ${name}`)
        for (const f of failedHere) this.noteAuto(f, false, net)
        this.noteAuto(kind, true, net)
        this.autoConnected = { kind, net }
        return { kind, port }
      } catch (e) {
        if (cancelled() || e instanceof Cancelled) throw e
        this.log(`Auto: ${name} didn't connect (${e instanceof Error ? e.message : e})`, 'warn')
        failedHere.push(kind)
        missed.push(name)
      }
    }
    throw new Error(`None of the free ways connected (${missed.join(', ')})`)
  }

  private async viaAutoFree(server: ServerProfile, gen: number): Promise<ServerProfile> {
    const { port } = await this.openAutoFree(() => this.status.state !== 'starting' || gen !== this.startGen, gen)
    this.checkCancelled(gen)
    return { ...server, outbound: socksOutbound(port) }
  }

  /** The local SOCKS port of the free way the user's own configs go through on this connection (Settings.through), if they do. */
  private throughPort?: number
  /** What the connection's config goes through, as throughOf gave it ('' straight). */
  private throughFor = ''

  /**
   * Opens the free way the user's own configs go through. If it doesn't connect, connecting stops there:
   * the config never goes straight instead, which the user chose against.
   */
  private async openThrough(kind: Exclude<Through, ''> | `server:${string}`, gen: number): Promise<{ hops: Hop[]; port: number }> {
    const cancelled = () => this.status.state !== 'starting' || gen !== this.startGen
    const own: Hop | undefined = kind.startsWith('server:') ? { kind: 'server', serverId: kind.slice(7) } : undefined
    const name = own ? this.hopName(own) : kind === 'auto' ? 'Auto connection' : WAY_NAMES[kind as Exclude<Through, '' | 'auto'>]
    this.log(`Your config goes through ${name}: opening it first`)
    this.progress(`Opening ${name} for your config`, kind === 'auto' ? undefined : [own ?? { kind: kind as WayKind }])
    try {
      let port: number
      if (own) {
        // Another of the user's own configs carries this one: it opens on a local port of its own, straight.
        const opened = await this.openHop(own, { cancelled }, () => this.openWarpApart(cancelled))
        if (cancelled()) {
          await opened.stop()
          throw new Cancelled()
        }
        this.watchOpened(name, opened, gen)
        this.openedWay = { hops: [own], failed: [] }
        port = opened.port
      } else if (kind === 'auto') port = (await this.openAutoFree(cancelled, gen, true)).port
      else {
        if (!this.wayInstalled(kind as WayKind)) throw new Error(`${name} is not installed`)
        port = await this.openFreeAlone(kind as WayKind, cancelled, gen)
      }
      this.checkCancelled(gen)
      // What really carries it (a relay too, when it needed one), for the path on the Dashboard.
      return { hops: this.openedWay?.hops ?? [], port }
    } catch (e) {
      if (cancelled() || e instanceof Cancelled) throw e
      this.log(`${name} didn't connect (${e instanceof Error ? e.message : e}), so your configs couldn't go through it`, 'error')
      throw new Error(`${name} didn't connect, so your configs couldn't go through it. Pick another way, or Straight.`)
    }
  }

  /** The relay that stopped carrying traffic while connected: the next connect leaves it for last. */
  private deadRelay?: { kind: WayKind; relay: RelayKind; at: number }

  /** Told by the app shell when the way in use went silent and Bridge is about to connect it again. */
  /** The way Auto connection connected through on this connection, and on which network: noted as failed there if it stops carrying traffic. */
  private autoConnected?: { kind: WayKind; net: string | undefined }

  relayDied(): void {
    if (this.autoConnected) {
      const { kind, net } = this.autoConnected
      this.autoConnected = undefined
      // Connected and then stopped carrying: next time the other ways that work here go first. Not when the
      // computer moved to another network meanwhile: the tunnel died with the move, not because of the old network.
      void currentNetwork(this.paths.hello).then((now) => {
        if (now !== net) return
        this.noteAuto(kind, false, net)
        this.log(`Auto: ${WAY_NAMES[kind as Exclude<WayKind, 'server'>]} stopped carrying traffic on this network, so it goes after the others that work here next time`)
      })
    }
    // Free WARP on the own line: twice lately, and the next connects leave the own line alone for a while.
    if (this.status.warp && !this.warpRelayed && !this.status.warpFirefox) {
      this.warpOwnDeaths = [...this.warpOwnDeaths.filter((t) => Date.now() - t < WARP_OWN_DEAD_MS), Date.now()]
      return
    }
    if (this.status.warp && this.warpRelayed) {
      this.deadRelay = { kind: 'warp', relay: this.warpRelayed.relay, at: Date.now() }
      return
    }
    const hops = this.status.hops
    if (!this.relayAuto || !hops?.length) return
    this.deadRelay = { kind: hops[hops.length - 1].kind, relay: hops.length > 1 ? hops[0].kind : 'none', at: Date.now() }
  }
  private relayAuto = false

  private get relayFile(): string {
    return join(this.paths.dataDir, 'relays.json')
  }
  /** The relay each way connected through last (by kind), and on each network (`kind@network`). */
  private readRelays(): Record<string, { relay: RelayKind; at: number } | undefined> {
    try {
      return JSON.parse(readFileSync(this.relayFile, 'utf8')) as Record<string, { relay: RelayKind; at: number } | undefined>
    } catch {
      return {}
    }
  }
  /** What `kind` connected through on this network last time, if that isn't long ago. */
  private relayHere(kind: WayKind, net: string | undefined): RelayKind | undefined {
    const here = net ? this.readRelays()[`${kind}@${net}`] : undefined
    return here && Date.now() - here.at < RELAY_HERE_REMEMBER_MS ? here.relay : undefined
  }
  private netSeen?: { net: string | undefined; at: number }
  /** The network this computer is on (hello.ts), asked at most every half minute: finding it takes up to a few seconds. */
  private async network(): Promise<string | undefined> {
    if (this.netSeen && Date.now() - this.netSeen.at < 30_000) return this.netSeen.net
    const moves = this.netMoves
    const net = await currentNetwork(this.paths.hello)
    // Moved again while it was being asked: this answer may be the old network's, so it isn't kept.
    if (moves === this.netMoves) this.netSeen = { net, at: Date.now() }
    return net
  }
  /** The computer moved to another network or woke up (index.ts): the network is asked again. */
  networkChanged(): void {
    this.netSeen = undefined
    this.netMoves++
  }
  private netMoves = 0
  private lastRelay(kind: WayKind): RelayKind | undefined {
    const last = this.readRelays()[kind]
    return last && Date.now() - last.at < (last.relay === 'tor' ? RELAY_REMEMBER_TOR_MS : RELAY_REMEMBER_MS) ? last.relay : undefined
  }
  /** Which relays carried this network in the last full test on record, when that isn't long ago. */
  private relaysSeen(kind: WayKind): Partial<Record<WayKind, boolean>> {
    const test = this.waysTested
    if (!test?.finishedAt || Date.now() - test.finishedAt > RELAY_REMEMBER_MS) return {}
    const tried = test.tries.filter((x) => x.hops.length === 2 && x.hops[1].kind === kind && ['ok', 'fail', 'cut'].includes(x.state))
    return Object.fromEntries(tried.map((x) => [x.hops[0].kind, x.state === 'ok']))
  }
  private rememberRelay(kind: WayKind, relay: RelayKind, net?: string): void {
    const all = this.readRelays()
    // Counted from when it was found, not from its last use: the faster ones get another chance in time.
    const next = { ...all }
    if (this.lastRelay(kind) !== relay) next[kind] = { relay, at: Date.now() }
    // On this network: from its last use, since it goes first here each time it still works.
    if (net) next[`${kind}@${net}`] = { relay, at: Date.now() }
    // Only the networks used most lately are kept.
    const perNet = Object.keys(next).filter((k) => k.includes('@')).sort((a, b) => (next[b]?.at ?? 0) - (next[a]?.at ?? 0))
    for (const old of perNet.slice(RELAY_HERE_KEPT)) delete next[old]
    try {
      writeFileSync(this.relayFile, JSON.stringify(next))
    } catch {
      // Only an order to try them in.
    }
  }

  // ---------- the full test ----------

  private wayTest?: WayTest
  private testingWays = false

  get waysTested(): WayTest | undefined {
    if (!this.wayTest) {
      try {
        const saved = JSON.parse(readFileSync(join(this.paths.dataDir, 'way-test.json'), 'utf8')) as WayTest
        // 0.9.0 also tested the user's own servers.
        if (!saved.tries.some((x) => x.hops.some((h) => h.kind === 'server'))) this.wayTest = saved
      } catch {
        return undefined
      }
    }
    return this.wayTest
  }

  /** Ends the full test at once: the programs it started go now, so nothing waits for a tunnel that is still opening. */
  stopWayTest(): void {
    if (!this.testingWays) return
    this.wayTestStop = true
    // It only runs while disconnected, so every program here is the test's. Not killProcess, which takes
    // off the listeners its tunnels wait on.
    void endTrees(this.warpChildren)
  }
  private wayTestStop = false

  /** Ends a running full test together with the programs it started; before Bridge quits. */
  async endWayTest(): Promise<void> {
    this.stopWayTest()
    for (let i = 0; i < 80 && this.testingWays; i++) await new Promise((r) => setTimeout(r, 100))
  }

  get testsWays(): boolean {
    return this.testingWays
  }

  /** Opens each of these ways with real traffic, checks and measures it, and says which is best (see runWayTest). */
  async testWays(ways: Hop[][], emit: (t: WayTest) => void): Promise<WayTest> {
    if (this.status.state !== 'stopped') throw new Error('Disconnect first: the full test opens each way on your own internet')
    if (this.scanningWarp || this.sideWay) throw new Error('Bridge is already running another test')
    const tries: WayTry[] = ways.map((hops) => ({ hops, state: 'waiting' }))
    const test: WayTest = { running: true, startedAt: Date.now(), tries }
    this.wayTest = test
    this.wayTestStop = false
    this.scanningWarp = true
    this.testingWays = true
    let ended = false
    const stopped = () => ended || this.wayTestStop
    const show = () => !ended && emit({ ...test, tries: tries.map((x) => ({ ...x })) })
    try {
      show()
      const account = this.ensureWarpAccount(stopped)
      const open = async (hop: Hop, o: OpenOptions): Promise<Opened> => {
        if (hop.kind === 'warp' && !o.through) await account
        const opened = await this.openHop(hop, o, () => this.openWarpApart(o.cancelled, o.patient))
        // Firefox VPN has one program: what the test left behind must not turn off what is in use after it.
        return hop.kind === 'firefox' ? { ...opened, stop: async () => void (!ended && (await opened.stop())) } : opened
      }
      const run = runWayTest(test, { open, name: (h) => this.hopName(h), log: (text, level) => !ended && this.log(text, level), show, stopped })
      // A stopped test ends now; what it was still opening closes by itself.
      await Promise.race([run, pauseUntil(Infinity, stopped).then(() => Promise.race([run, pauseUntil(3000, () => false)]))])
      run.catch(() => undefined)
    } finally {
      ended = true
      for (const x of tries) if (['connecting', 'measuring', 'holding'].includes(x.state)) x.state = 'waiting'
      test.running = false
      test.step = undefined
      test.finishedAt = Date.now()
      // Also what a stopped test had found by then.
      this.learnRelays(tries)
      await endTrees(this.warpChildren)
      await this.firefox.disconnect()
      this.scanningWarp = false
      this.testingWays = false
      writeFileSync(join(this.paths.dataDir, 'way-test.json'), JSON.stringify(test))
      emit(test)
    }
    return test
  }

  /** What the full test showed about relays: for each network, the best thing to reach it through. */
  private learnRelays(tries: WayTry[]): void {
    for (const kind of ['psiphon', 'lantern', 'opera', 'veepn', 'onevpn', 'vpngate', 'tor', 'warp'] as const) {
      const usable = relayOrder(kind)
      const worked = tries.flatMap((x) => {
        const relay: RelayKind = x.hops.length > 1 ? x.hops[0].kind : 'none'
        return x.hops[x.hops.length - 1].kind === kind && x.state === 'ok' && usable.includes(relay) ? [{ relay, score: wayScore(x) }] : []
      })
      const best = worked.find((w) => w.relay === 'none') ?? worked.sort((a, b) => b.score - a.score)[0]
      if (best) this.rememberRelay(kind, best.relay)
    }
  }

  /** Makes the WARP account, when there is none yet, for a WARP tunnel that isn't Free WARP's own connection. */
  private async ensureWarpAccount(stopped: () => boolean): Promise<void> {
    mkdirSync(this.warpDir, { recursive: true })
    if (existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) return
    await this.registerWarp(() => {
      if (stopped()) throw new Cancelled()
    }).catch((e) => this.log(e instanceof Error ? e.message : String(e), 'warn'))
  }

  /** The WARP way that last opened apart, for opening it again (see openWarpApart). */
  private apartWay?: WarpWay

  /**
   * Plain WARP for the full test or as a relay, opened the way connecting opens it: what is known to work on
   * this network goes first and by itself, and only then the ways Fastest tries, side by side. The first that
   * carries real traffic; one that only says it is connected is no use to what runs inside it. A `spare`
   * goes one by one, on a gateway of its own: a burst of tunnels beside the one in use gets both cut.
   * WireGuard starts a little later than the others unless it is what keeps working here: it wins nearly every race
   * and Iranian lines may then hold it back, which everything inside it feels.
   */
  private async openWarpApart(stopped: () => boolean, patient = false, spare = false): Promise<Opened> {
    if (!this.paths.aether || !existsSync(this.paths.aether)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    await this.ensureWarpAccount(stopped)
    const net = await currentNetwork(this.paths.hello)
    const state = this.readWarpState()
    const methods: WarpMethod[] = ['h2-hidden', 'h2', 'h3']
    const all = this.readyMethods([...methods, 'wireguard'])
    // Two hops are for an exit outside Iran, not for the fastest way.
    const known = [this.apartWay, fastWay(state, net), knownWay(state, net, all)].filter((w, i, ways) => !!w && all.includes(w.method) && !this.isChoked(w) && ways.findIndex((x) => x?.peer === w.peer && x?.method === w.method) === i) as WarpWay[]
    let won: WarpWinner | undefined
    const started: ChildProcess[] = []
    const halt = () => !!won || stopped()
    const opts: WarpLaunch = { fresh: true, timeoutMs: patient ? WARP_ATTEMPT_MS : WARP_APART_MS, halt, onChild: (c) => started.push(c) }
    const attempts: Promise<WarpWinner>[] = []
    const add = (launch: Promise<WarpWinner>): Promise<WarpWinner> => {
      const one = launch.then((w) => this.proven(w, halt))
      one.catch(() => undefined)
      attempts.push(one)
      return one
    }
    const watch = setInterval(() => {
      if (stopped() && !won) for (const c of started) c.kill()
    }, 300)
    try {
      if (spare) {
        const all: (() => Promise<WarpWinner>)[] = [
          ...methods.map((m) => async () => this.launchWarpApart(m, await freePort(), opts)),
          ...known.map((w) => async () => this.launchWarp(w.method, await freePort(), { ...opts, peer: w.peer, sni: w.name, style: w.style, timeoutMs: WARP_WAY_MS }))
        ]
        // The kind that works here first.
        const first = this.apartWay?.method
        const at = methods.findIndex((m) => m === first)
        if (at > 0) all.unshift(...all.splice(at, 1))
        for (const launch of all) {
          if (halt()) break
          won = await add(launch()).catch(() => undefined)
        }
        if (!won) throw new Error('no second tunnel opened')
      }
      for (const w of won ? [] : known.slice(0, 2)) {
        const one = add(this.launchWarp(w.method, await freePort(), { ...opts, peer: w.peer, sni: w.name, style: w.style, timeoutMs: WARP_WAY_MS }))
        let ended = false
        one.then((up) => (won ??= up), () => undefined).finally(() => (ended = true))
        await pauseUntil(WARP_HEAD_START_MS, () => ended || halt())
        if (halt()) break
      }
      if (!halt()) for (const method of methods) add(this.launchWarpApart(method, await freePort(), opts))
      if (!halt() && all.includes('wireguard')) add(pauseUntil(WARP_HEAD_START_MS, halt).then(async () => {
        if (halt()) throw new Cancelled()
        return this.launchWarpApart('wireguard', await freePort(), opts)
      }))
      won ??= await Promise.any(attempts)
    } catch (e) {
      const check = () => {
        if (stopped()) throw new Cancelled()
      }
      if (patient && !all.includes('wireguard') && !stopped()) won = await this.wireguardAtLast(this.ownWarpAccount, check, stopped, opts)
      if (!won) throw new Error(e instanceof AggregateError ? e.errors.map((x) => (x instanceof Error ? x.message : x)).join('; ') : String(e))
    } finally {
      clearInterval(watch)
      for (const c of started) if (c !== won?.child) void killProcess(c)
    }
    const up = won as WarpWinner
    const { child, port, method, peer, name, style } = up
    if (peer && !spare) this.apartWay = { method, peer, name, style, at: Date.now() } as WarpWay
    return {
      port,
      via: warpLabel(method),
      child,
      stalled: () => !!up.stalled,
      stop: async () => {
        // The firewall cut it: not the one to open again.
        if (up.stalled && this.apartWay?.peer === peer) this.apartWay = undefined
        this.warpChildren.delete(child)
        await killProcess(child)
      }
    }
  }

  /** The tunnels that have another standing by (see steady.ts): WARP wherever it carries another tunnel or runs inside one. */
  private steady = new Set<SteadyTunnel>()

  /** `open`'s tunnel on a port of its own that another tunnel of the same kind can take over, for as long as Bridge is connected. */
  private async steadyTunnel(name: string, cancelled: () => boolean, open: (halt: () => boolean, spare: boolean) => Promise<Opened>, through?: number): Promise<Opened> {
    const first = await open(cancelled, false)
    const keep = (t: Opened): Opened => {
      // Opened as a test's tunnel is, but it is in use: stopping a test must leave it alone.
      if (t.child) this.testChildren.delete(t.child)
      return t
    }
    const tunnel = new SteadyTunnel(keep(first), {
      name,
      open: (halt, spare) => open(halt, spare).then(keep),
      answers,
      // Inside another tunnel a second one would only take from the same connection.
      noSpare: !!through,
      carrier: async () => (through ? answers(through, 5000) : this.status.health?.internet?.ok !== false),
      inUse: () => this.status.state === 'running',
      log: (text, level) => this.log(text, level)
    })
    const { port, via, stop } = await tunnel.start()
    this.steady.add(tunnel)
    return {
      port,
      via,
      stop: async () => {
        this.steady.delete(tunnel)
        await stop()
      }
    }
  }

  /** How Psiphon inside Firefox VPN went, for the status: undefined when it isn't chosen. */
  private foxPsiphon?: CoreStatus['firefoxPsiphon']

  /**
   * Psiphon carried by Firefox VPN, without WARP: filtering sees neither Psiphon nor Cloudflare. Returns
   * its local SOCKS port, or undefined when it doesn't connect; Firefox VPN is then used alone.
   * `choice` is 'auto' or a country.
   */
  private async psiphonInFirefox(choice: string, proxyPort: number, gen: number): Promise<number | undefined> {
    this.foxPsiphon = 'failed'
    const alone = (why: string): undefined => {
      this.log(`Firefox VPN: ${why}, so Bridge uses Firefox VPN alone`, 'warn')
      return undefined
    }
    const bin = this.paths.psiphon
    if (!bin || !existsSync(bin) || !this.paths.aether || !existsSync(this.paths.aether)) return alone('Psiphon (psiphon-tunnel-core.exe) is missing; reinstall Bridge')
    mkdirSync(this.warpDir, { recursive: true })
    const port = await freePort()
    this.log(`Firefox VPN: connecting Psiphon through it${choice === 'auto' ? '' : `, asking for an exit in ${choice}`}`)
    this.progress('Connecting Psiphon through Firefox VPN')
    const child = this.spawnAether(psiphonArgs(port, proxyPort, join(this.warpDir, 'firefox-psiphon'), bin, choice === 'auto' ? undefined : choice), 'psiphon')
    const alive = () => child.exitCode === null && child.signalCode === null
    const deadline = Date.now() + PSIPHON_READY_MS
    while (alive() && Date.now() < deadline) {
      this.checkCancelled(gen)
      const exit = await quickExit(port).catch(() => undefined)
      if (exit) {
        this.log(`Firefox VPN: Psiphon connected, exit ${exit} (local SOCKS ${port})`)
        this.foxPsiphon = 'on'
        // The health check then finds nothing answering, and Bridge connects again (see watchHealth in index.ts).
        child.once('exit', (code) => this.status.state === 'running' && this.warpChildren.has(child) && this.log(`Psiphon stopped unexpectedly (exit code ${code})`, 'error'))
        return port
      }
      await new Promise((r) => setTimeout(r, 1000))
    }
    this.checkCancelled(gen)
    const ended = !alive()
    this.warpChildren.delete(child)
    await killProcess(child)
    return alone(ended ? 'Psiphon could not start (see the [psiphon] lines above)' : `Psiphon didn't connect through it within ${PSIPHON_READY_MS / 1000} s`)
  }

  private async viaWarp(server: ServerProfile, gen: number): Promise<ServerProfile> {
    // Free WARP itself has no method to choose any more, only a location: it races the fast ways.
    // A saved config keeps the method it was found with.
    if (!server.warp?.peer) server = { ...server, warp: { ...server.warp, method: 'auto' } }
    // '' is Fastest and 'IR' Iran: both WARP alone. Anything else is Psiphon inside WARP.
    const choice = this.settings?.warpPsiphon
    const fullSpeed = warpFullSpeedRegion(choice)
    if (fullSpeed) return this.viaWarpFullSpeed(server, gen, fullSpeed)
    if (choice === WARP_FIREFOX) return this.viaWarpAlone(server, gen, true)
    if (!choice || choice === 'IR') return this.viaWarpChecked(server, gen, !choice)
    const bin = this.paths.psiphon
    if (!bin || !existsSync(bin)) throw new Error('Psiphon (psiphon-tunnel-core.exe) not found; reinstall Bridge')
    this.psiphonChain = { bin, region: choice === 'auto' ? undefined : choice }
    let tunnel: ServerProfile
    try {
      // Psiphon is there for the exit, so a second WARP hop would only cost speed.
      const single = warpMethods(server.warp).filter((m) => !prefersForeignExit(m))
      tunnel = await this.viaWarpAlone(single.length ? server : { ...server, warp: { method: 'auto' } }, gen)
    } finally {
      this.psiphonChain = undefined
    }
    // Psiphon doesn't get through on some networks at some times. WARP itself is up by then, so
    // Bridge connects with it alone, as Fastest would, instead of failing.
    // When Psiphon fails to start, Aether stops with it, so WARP then starts again on its own.
    const won = this.wonWarp
    const alive = () => !!won && won.child.exitCode === null && won.child.signalCode === null
    const fastest = async (why: string): Promise<ServerProfile> => {
      this.log(`Free WARP: ${why}, so Bridge connects with Fastest (WARP alone) instead`, 'warn')
      if (alive()) return tunnel
      this.checkCancelled(gen)
      return this.viaWarpAlone(server, gen)
    }
    const port = won?.psiphonPort
    if (!port) return fastest('Psiphon did not start inside WARP')
    this.log(`Free WARP: connecting Psiphon through WARP${choice === 'auto' ? '' : `, asking for an exit in ${choice}`}`)
    this.progress('Connecting Psiphon through WARP for an exit outside Iran')
    const deadline = Date.now() + PSIPHON_READY_MS
    while (Date.now() < deadline) {
      this.checkCancelled(gen)
      if (!alive()) return fastest('Psiphon could not start, and the WARP core stopped with it (see the [warp] lines above)')
      const exit = await quickExit(port).catch(() => undefined)
      if (exit) {
        this.log(`Free WARP: Psiphon connected, exit ${exit} (local SOCKS ${port})`)
        if (this.wonWarp) this.wonWarp.exit = exit
        return { ...tunnel, outbound: socksOutbound(port) }
      }
      await new Promise((r) => setTimeout(r, 2000))
    }
    return fastest(`Psiphon didn't connect through WARP within ${PSIPHON_READY_MS / 1000} s`)
  }

  /** Set while connecting with Psiphon inside WARP: every WARP attempt then carries it. */
  private psiphonChain?: Omit<PsiphonChain, 'port'>

  /**
   * An exit in `region` at full speed: HTTP/3 alone, whose handshake Aether makes through Psiphon
   * there before moving the tunnel to this line (see WARP_FULL_SPEED). Where UDP is blocked or
   * Psiphon doesn't start, Bridge connects with Fastest instead, as with Psiphon inside WARP.
   */
  private async viaWarpFullSpeed(server: ServerProfile, gen: number, region: string, fallback = true): Promise<ServerProfile> {
    const bin = this.paths.psiphon
    if (!bin || !existsSync(bin)) throw new Error('Psiphon (psiphon-tunnel-core.exe) not found; reinstall Bridge')
    this.log(`Free WARP: exit in ${region} at full speed. Only the HTTP/3 handshake goes through Psiphon in ${region}; then the tunnel moves to your own line`)
    this.handoff = { bin, region }
    try {
      // A saved gateway may be one of another method's, so HTTP/3 scans for its own.
      return await this.viaWarpAlone({ ...server, warp: { ...server.warp, method: 'h3', peer: undefined } }, gen)
    } catch (e) {
      if (e instanceof Cancelled || !fallback) throw e
      this.checkCancelled(gen)
      this.log(`Free WARP: no exit in ${region} at full speed on this network now (${e instanceof Error ? e.message : e}), so Bridge connects with Fastest (WARP alone) instead`, 'warn')
      this.progress('Connecting with Fastest instead')
    } finally {
      this.handoff = undefined
    }
    return this.viaWarpAlone(server, gen)
  }

  /**
   * Free WARP with no country: WARP alone, as long as a real request gets through it. WARP can connect and
   * still carry nothing (the filter lets its handshake through and then chokes it), so then Bridge tries
   * Germany at full speed (Fastest only), then WARP through the other free ways, as Psiphon or Opera picked
   * alone do (see openRelayed). When WARP alone went silent twice lately (see relayDied) Germany goes first,
   * but WARP alone still gets its turn before the other ways. Firefox VPN only when chosen under Location.
   */
  private async viaWarpChecked(server: ServerProfile, gen: number, fastest: boolean): Promise<ServerProfile> {
    const recent = this.warpOwnDeaths.filter((t) => Date.now() - t < WARP_OWN_DEAD_MS)
    const cut = recent.length >= WARP_OWN_DEATHS
    const region = WARP_FULL_SPEED_REGIONS[0]
    const own = async (): Promise<ServerProfile | undefined> => {
      try {
        const tunnel = await this.viaWarpAlone(server, gen)
        if (this.wonWarp?.proven || (await this.carries(this.wonWarp?.port, 'WARP'))) return tunnel
        this.log('Free WARP: WARP connected, but nothing got through it', 'warn')
        await this.dropWonWarp()
      } catch (e) {
        if (e instanceof Cancelled) throw e
        this.log(`Free WARP: WARP didn't connect on your own internet (${e instanceof Error ? e.message : e})`, 'warn')
      }
      return undefined
    }
    const germany = async (): Promise<ServerProfile | undefined> => {
      this.progress(cut ? `Connecting with an exit in ${region} at full speed` : "WARP isn't carrying traffic; trying Germany at full speed")
      this.handoffMs = WARP_HANDOFF_STANDIN_MS
      try {
        const tunnel = await this.viaWarpFullSpeed(server, gen, region, false)
        if (this.wonWarp?.proven || (await this.carries(this.wonWarp?.port, `the exit in ${region}`))) return tunnel
        this.log(`Free WARP: the exit in ${region} connected, but nothing got through it`, 'warn')
        await this.dropWonWarp()
      } catch (e) {
        if (e instanceof Cancelled) throw e
        this.log(`Free WARP: no exit in ${region} at full speed within ${WARP_HANDOFF_STANDIN_MS / 1000} s (${e instanceof Error ? e.message : e})`, 'warn')
      } finally {
        this.handoffMs = undefined
      }
      return undefined
    }
    if (cut) this.log(`Free WARP: WARP on your own internet stopped carrying traffic ${recent.length} times in the last ${WARP_OWN_DEAD_MS / 60_000} minutes, so ${fastest ? `an exit in ${region} at full speed goes first, then WARP alone` : 'WARP alone goes once more'}, then WARP through another free way`, 'warn')
    for (const step of fastest ? (cut ? [germany, own] : [own, germany]) : [own]) {
      const tunnel = await step()
      this.checkCancelled(gen)
      if (tunnel) return tunnel
    }
    this.log('Free WARP: trying WARP through another free way', 'warn')
    const cancelled = () => this.status.state !== 'starting' || gen !== this.startGen
    const won = await this.openRelayed({ kind: 'warp' }, cancelled, ['none'])
    this.checkCancelled(gen)
    this.warpRelayed = won
    return { ...server, outbound: socksOutbound(won.opened.port) }
  }

  /**
   * A real request through this local port gets an answer within WARP_CARRY_MS: Google's and Cloudflare's
   * at once, again and again, and either one is enough. A tunnel on a slow line may take a while for its
   * first one; only a tunnel that answers neither in all that time is given up, and the log says so.
   */
  private async carries(port: number | undefined, what: string): Promise<boolean> {
    if (!port) return false
    if (await answers(port, WARP_CARRY_MS)) return true
    this.log(`Free WARP: neither www.google.com nor www.cloudflare.com answered through ${what} in ${WARP_CARRY_MS / 1000} s`, 'warn')
    return false
  }

  /** Stops the WARP tunnel that connected but carries nothing, so the next try starts clean. */
  private async dropWonWarp(): Promise<void> {
    const won = this.wonWarp
    if (!won) return
    this.wonWarp = undefined
    this.warpChildren.delete(won.child)
    await killProcess(won.child)
  }

  /** When Free WARP on the computer's own line went silent while connected (see relayDied). */
  private warpOwnDeaths: number[] = []
  /** Free WARP inside another free way, when the own line didn't carry it. */
  private warpRelayed?: { relay: RelayKind; outer?: Opened; opened: Opened }

  /** Set while connecting with a full-speed exit abroad: the HTTP/3 attempt then carries it. */
  private handoff?: WarpHandoff
  /** How long that attempt may take, when not the usual WARP_HANDOFF_MS. */
  private handoffMs?: number

  /** Firefox VPN's local SOCKS port while Free WARP uses it, or is connecting it. */
  private warpFirefox?: Promise<number | undefined>
  private firefoxFailedAt = 0
  /** When a tunnel that only started through Firefox VPN was cut soon after connecting: the next runs inside it. */
  private startCutAt = 0
  private get firefoxUsable(): boolean {
    return this.firefox.installed && !!this.hasFirefox?.() && Date.now() - this.firefoxFailedAt >= WARP_FIREFOX_REST_MS
  }

  /**
   * Connects Firefox VPN for Free WARP and returns its local SOCKS port, or undefined when the user
   * doesn't have it, isn't signed in, or it doesn't connect. Kept on until leaveFirefox.
   */
  private async firefoxForWarp(cancelled: () => boolean): Promise<number | undefined> {
    const open = this.warpFirefox
    if (open) {
      const port = await open
      if (port !== undefined && (await quickPing(port, 6000)) !== undefined) return port
      if (this.warpFirefox === open) this.warpFirefox = undefined
      if (cancelled()) return undefined
    }
    if (!this.firefoxUsable) return undefined
    const run = this.connectFirefoxForWarp(cancelled)
    this.warpFirefox = run
    const port = await run
    if (port === undefined && this.warpFirefox === run) this.leaveFirefox()
    return port
  }

  private async connectFirefoxForWarp(cancelled: () => boolean): Promise<number | undefined> {
    for (const country of [WARP_FIREFOX_COUNTRY, undefined]) {
      try {
        this.log(`Free WARP: connecting Firefox VPN${country ? ` in ${country}` : ' in the recommended location'} to go through it`)
        const port = await this.firefox.connect(country, async (p) => (await quickPing(p, 6000)) !== undefined, cancelled, WARP_FIREFOX_CONNECT_MS)
        this.log(`Free WARP: Firefox VPN is connected (local SOCKS ${port})`)
        return port
      } catch (e) {
        if (cancelled()) return undefined
        const why = e instanceof Error ? e.message : String(e)
        this.log(`Free WARP: can't go through Firefox VPN: ${why}`, 'warn')
        if (why === FIREFOX_SIGN_IN) break
      }
    }
    this.firefoxFailedAt = Date.now()
    return undefined
  }

  /** Turns Firefox VPN off once no WARP tunnel needs it. */
  private leaveFirefox(): void {
    if (!this.warpFirefox) return
    this.warpFirefox = undefined
    void this.firefox.disconnect()
  }

  private leaveFirefoxIfUnused(): void {
    if (!this.wonWarp?.firefox && !this.spareWarp?.firefox && this.warpSlots?.spare === undefined) this.leaveFirefox()
  }

  /** One way through Firefox VPN after the other, on a fixed local port. */
  private async launchWarpFirefox(port: number, uses: WarpFirefox[], opts: WarpLaunch): Promise<WarpWinner> {
    const halted = () => !!opts.halt?.()
    const proxy = await this.firefoxForWarp(halted)
    if (halted()) throw new Cancelled()
    if (!proxy) throw new Error('Firefox VPN did not connect')
    let last: unknown
    for (const use of uses) {
      for (const peer of use === 'start' ? WARP_FIREFOX_PEERS : [takeGateway(this.gatewaysUsed), takeGateway(this.gatewaysUsed)]) {
        try {
          return await this.launchWarp(use === 'start' ? 'h3' : 'h2', port, { ...opts, peer, timeoutMs: WARP_FIREFOX_TUNNEL_MS, firefox: { use, port: proxy } }).then((w) => this.proven(w, halted))
        } catch (e) {
          if (halted()) throw e
          last = e
        }
      }
    }
    throw last
  }

  /**
   * WARP through Firefox VPN, so the firewall never sees WARP's handshake or its server name. A tunnel
   * that only starts there (HTTP/3) is as fast as plain WARP and uses hardly any of the Mozilla
   * account's monthly data, so it gets the first word; where UDP is blocked the whole tunnel runs inside.
   * Only when the user chose it under Location: plain Free WARP never goes through Firefox VPN.
   */
  private async raceWarpFirefox(account: WarpAccount, halt: () => boolean): Promise<WarpWinner> {
    const uses: WarpFirefox[] = Date.now() - this.startCutAt < WARP_CUTS_WINDOW_MS ? ['all'] : ['start', 'all']
    if (uses.length === 1) return this.launchWarpFirefox(await freePort(), uses, { account, halt })
    if (!(await this.firefoxForWarp(halt))) throw new Error('Firefox VPN did not connect')
    let done = false
    const opts = { account, halt: () => done || halt() }
    const proxy = (await this.warpFirefox)!
    const starts = WARP_FIREFOX_PEERS.map(async (peer) => this.launchWarp('h3', await freePort(), { ...opts, peer, timeoutMs: WARP_FIREFOX_TUNNEL_MS, firefox: { use: 'start', port: proxy } }).then((w) => this.proven(w, opts.halt)))
    const inside = freePort().then((port) => this.launchWarpFirefox(port, ['all'], opts))
    inside.catch(() => undefined)
    try {
      return await Promise.any(starts).catch((e: AggregateError) => {
        if (!halt()) this.log(`Free WARP: starting through Firefox VPN didn't work here (${e.errors.map((x) => (x instanceof Error ? x.message : x)).join('; ')}), so the whole tunnel goes through it`)
        return inside
      })
    } finally {
      done = true
    }
  }

  /** `viaFirefox`: go through Firefox VPN without trying the other ways first. */
  private async viaWarpAlone(server: ServerProfile, gen: number, viaFirefox = false): Promise<ServerProfile> {
    const exe = this.paths.aether
    if (!exe || !existsSync(exe)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    mkdirSync(this.warpDir, { recursive: true })
    const shared = !!server.warp?.shared
    // A received config brings its own account. Otherwise one account for every attempt, made
    // once and kept: Cloudflare limits new sign-ups.
    const account = shared ? this.sharedWarpAccount(server) : this.ownWarpAccount
    if (!shared && !existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) await this.registerWarp(() => this.checkCancelled(gen))
    const methods = this.readyMethods(warpMethods(server.warp), shared)
    const peer = server.warp?.peer
    let winner: WarpWinner | undefined
    if (viaFirefox) {
      // Chosen by hand, so it is tried again at once after a failure.
      this.firefoxFailedAt = 0
      this.log('Free WARP: going through Firefox VPN, as chosen under Location')
      this.progress('Connecting WARP through Firefox VPN')
      winner = await this.raceWarpFirefox(account, () => this.status.state !== 'starting' || gen !== this.startGen).catch((e) => {
        this.checkCancelled(gen)
        this.log(`Free WARP: no way through Firefox VPN now (${e instanceof Error ? e.message : e}), so Bridge tries the other ways`, 'warn')
        this.progress("Firefox VPN didn't work; looking for another way")
        this.firefoxFailedAt = Date.now()
        return undefined
      })
      this.checkCancelled(gen)
    }
    if (!winner && peer && methods.length === 1) {
      this.log(`Free WARP: connecting with ${warpLabel(methods[0])} on the saved gateway ${peer}`)
      this.progress('Connecting to the saved WARP config')
      winner = await this.launchWarp(methods[0], await freePort(), { peer, timeoutMs: WARP_PEER_MS, account }).catch((e) => {
        this.checkCancelled(gen)
        this.log(`Free WARP: the saved gateway didn't answer (${e instanceof Error ? e.message : e}); scanning for another`, 'warn')
        this.progress("The saved config didn't answer; looking for another way")
        return undefined
      })
      this.checkCancelled(gen)
    }
    // Fastest starts with the way the speed finder measured fastest, on its gateway, and races
    // every way only if that doesn't answer.
    const own = !shared && !peer && !this.handoff
    const net = own ? await currentNetwork(this.paths.hello) : undefined
    this.checkCancelled(gen)
    const halt = () => this.status.state !== 'starting' || gen !== this.startGen
    const fast = own ? fastWay(this.readWarpState(), net) : undefined
    if (fast && !winner && !this.isChoked(fast)) {
      this.log(`Free WARP: connecting the fastest way the speed finder found, ${warpLabel(fast.method)}${showsServerName(fast.method) ? ` with ${fast.name}` : ''} via ${fast.peer}`)
      this.progress('Connecting the fastest way the speed finder found')
      winner = await this.launchWarp(fast.method, await freePort(), { peer: fast.peer, timeoutMs: WARP_PEER_MS, account, sni: fast.name }).then((w) => this.proven(w, halt)).catch((e) => {
        this.checkCancelled(gen)
        // Its gateway answers but its traffic is held back now: that passes, so it is only left out for a while.
        if (this.isChoked(fast)) return undefined
        // A gateway that stopped answering would only slow every connect down: race from now on.
        const state = this.readWarpState()
        this.writeWarpState({ ...state, fast: undefined })
        this.log(`Free WARP: the speed finder's way didn't answer (${e instanceof Error ? e.message : e}); racing every way, and from now on too. Run the speed finder again to find a new one.`, 'warn')
        this.progress("The fastest way didn't answer; looking for another")
        return undefined
      })
      this.checkCancelled(gen)
    }
    // Then the way that last kept working on this internet connection.
    const known = own && !winner ? knownWay(this.readWarpState(), net, methods) : undefined
    if (known && !(fast && fast.peer === known.peer)) {
      this.log(`Free WARP: connecting the way that last worked on this network, ${warpLabel(known.method)}${showsServerName(known.method) ? ` with ${known.name}` : ''} via ${known.peer}`)
      this.progress('Connecting the way that worked last time on this network')
      winner = await this.launchWarp(known.method, await freePort(), { peer: known.peer, timeoutMs: WARP_WAY_MS, account, sni: known.name, style: known.style, halt }).then((w) => this.proven(w, halt)).catch((e) => {
        this.checkCancelled(gen)
        this.writeWarpState(forgetWay(this.readWarpState(), net))
        this.log(`Free WARP: that way didn't answer this time (${e instanceof Error ? e.message : e}); racing every way`, 'warn')
        this.progress("Last time's way didn't answer; looking for another")
        return undefined
      })
      this.checkCancelled(gen)
    }
    // What worked on the sender's network may not work on this one, so a received config may
    // change its method too.
    if (!winner) {
      const race = shared && !this.handoff ? this.readyMethods(warpMethods({ method: 'auto' }), true) : methods
      try {
        winner = await this.raceWarpMethods(race, gen, account, halt)
      } catch (e) {
        if (shared || this.handoff || race.length < 2 || race.includes('wireguard') || halt()) throw e
        winner = await this.wireguardAtLast(account, () => this.checkCancelled(gen), halt)
        if (!winner) throw e
      }
    }
    if (peer && !winner.firefox && winner.peer && winner.peer !== peer) this.onWarpPeer?.(server.id, winner.peer, winner.method)
    // Stop the attempts that lost the race.
    const won = winner
    const losers = [...this.warpChildren].filter((c) => c !== won.child)
    for (const c of losers) this.warpChildren.delete(c)
    await Promise.all(losers.map((c) => killProcess(c)))
    this.checkCancelled(gen)
    this.watchWarp(won)
    won.inUseAt = Date.now()
    this.wonWarp = won
    this.leaveFirefoxIfUnused()
    this.log(`Free WARP connected with ${warpLabel(won.method)}${won.exit ? `, exit ${won.exit}` : ''}${won.peer ? ` via ${won.peer}` : ''}${won.firefox ? (won.firefox === 'start' ? ', started through Firefox VPN' : ', all of it through Firefox VPN') : won.method === 'h2-hidden' ? ', server name hidden' : won.sni ? `, server name ${won.sni}` : ''} (local SOCKS ${won.port})`)
    if (won.exit === 'IR') {
      this.log(
        'Free WARP: Cloudflare registers this exit address in Iran. Filtering is still bypassed (the traffic leaves abroad), but sites that block Iranian users may refuse. If one does, choose another country under Location on the Free WARP card.',
        'warn'
      )
    }
    return { ...server, outbound: socksOutbound(won.port) }
  }

  /**
   * A few seconds after connecting through Firefox VPN, measures every location again (the core can
   * only do that through its tunnel) and sends the result to the window; the pings are kept for
   * the next time (see FirefoxVpn.withSavedPings).
   */
  private pingFirefoxSoon(gen: number): void {
    setTimeout(() => {
      if (this.status.state !== 'running' || gen !== this.startGen) return
      void this.pingFirefox(false).catch(() => undefined)
    }, FIREFOX_PING_AFTER_MS)
  }

  /**
   * Measures every Firefox VPN location, connected or not (see FirefoxVpn.pingLocations), and
   * sends the window that it started and the result.
   */
  pingFirefox(fresh: boolean): Promise<FirefoxInfo> {
    const joining = this.firefox.pinging
    const run = this.firefox.pingLocations(fresh)
    if (!joining) {
      this.log(`Firefox VPN: measuring the ping of every location${this.status.state === 'stopped' ? ' (without connecting)' : ''}`)
      void this.firefox.info().then(
        (info) => this.emit('firefoxInfo', info),
        () => undefined
      )
      void run.then(
        (info) => {
          const measured = info.locations.filter((l) => l.pingMs !== undefined && l.pingMs >= 0).length
          this.log(`Firefox VPN: ${measured} of ${info.locations.length} locations answered`)
          this.emit('firefoxInfo', info)
        },
        (e) => {
          this.log(`Firefox VPN: could not measure the locations (${e instanceof Error ? e.message : e})`, 'warn')
          void this.firefox.info().then(
            (info) => this.emit('firefoxInfo', info),
            () => undefined
          )
        }
      )
    }
    return run
  }

  /** Opening the Firefox VPN card measures the locations by itself, without connecting, when the last measurement is old. */
  async pingFirefoxIfOld(): Promise<void> {
    if (await this.firefox.wantsPing().catch(() => false)) void this.pingFirefox(false).catch(() => undefined)
  }

  /** When the tunnel in use goes away by itself (not one that another took over from), the spare takes over, or else Bridge disconnects. */
  private watchWarp(won: WarpWinner): void {
    won.child.once('exit', async (code) => {
      if (this.spareWarp === won) return this.dropSpare('its program stopped', false)
      if (this.status.state !== 'running' || this.wonWarp !== won) return
      this.log(`WARP core stopped unexpectedly (exit code ${code})`, 'error')
      if ((await this.moveToSpare('its program stopped', false)) || this.status.state !== 'running' || this.wonWarp !== won) return
      void this.stop().then(() => this.setStatus({ state: 'stopped', error: 'WARP core stopped unexpectedly, see Logs' }))
    })
  }

  /**
   * Moves Free WARP to another tunnel while staying connected: a new one, on another gateway and with
   * the server name `name` if it shows one, starts on a spare port the running config already has
   * (see WarpSlots). Only connections that went through the old tunnel are closed; the adapter and
   * everything else stay as they are. If it doesn't work, Bridge's health check connects again.
   */
  private async swapWarp(old: WarpWinner, name: string): Promise<void> {
    const slots = this.warpSlots
    if (!slots || slots.racing || !old.swappable || this.swappingWarp || this.status.state !== 'running') return
    this.swappingWarp = true
    const gen = this.startGen
    const to = slots.ports.findIndex((_, i) => i !== slots.active && i !== slots.spare)
    const where = old.method === 'h2-hidden' || old.firefox ? 'another gateway' : `the server name ${name}`
    const halt = () => this.status.state !== 'running' || gen !== this.startGen || this.wonWarp !== old
    try {
      this.log(`Free WARP: moving to ${where} without disconnecting`)
      const opts = { sni: name, account: old.account, timeoutMs: SPARE_CONNECT_MS, halt }
      const w = old.firefox ? await this.launchWarpFirefox(slots.ports[to], old.firefox === 'start' ? ['start', 'all'] : ['all'], opts) : await this.launchWarpApart(old.method, slots.ports[to], opts).then((x) => this.proven(x, halt))
      if (halt()) {
        this.warpChildren.delete(w.child)
        await killProcess(w.child)
        return
      }
      this.watchWarp(w)
      await this.useWarpTunnel(w, old, to)
    } catch (e) {
      this.log(`Free WARP: could not move to ${where} without disconnecting (${e instanceof Error ? e.message : e}); if the tunnel stays down, Bridge connects again`, 'warn')
    } finally {
      this.swappingWarp = false
    }
    void this.keepSniReserve()
  }

  /** Puts apps on the tunnel `w`, which is up on slot `to`, and ends the one they were on. */
  private async useWarpTunnel(w: WarpWinner, old: WarpWinner, to: number): Promise<void> {
    const slots = this.warpSlots
    const api = this.api
    if (!slots || !api) throw new Error('not connected')
    await clashPut(api, '/proxies/proxy', { name: slots.tags[to] })
    slots.active = to
    w.inUseAt = Date.now()
    w.exit ??= old.exit
    this.wonWarp = w
    this.failingSince = undefined
    this.warpChildren.delete(old.child)
    await killProcess(old.child)
    this.log(`Free WARP: now on ${warpLabel(w.method)}${w.sni ? ` with ${w.sni}` : ''}${w.peer ? ` via ${w.peer}` : ''}${firefoxNote(w)} (local SOCKS ${w.port}); the VPN stayed connected`)
    // Through Firefox VPN the exit is in another country, so it is looked up again.
    if (w.firefox !== old.firefox) this.setStatus({ ...this.status, warpFirefox: w.firefox, exit: undefined, switchedAt: Date.now() })
    this.leaveFirefoxIfUnused()
    void this.checkHealth()
    if (!this.spareWarp) this.planSpare(SPARE_AFTER_MS)
  }

  /** Free WARP's local ports in the running config, for swapWarp and the spare tunnel. */
  private warpSlots?: WarpSlots
  private swappingWarp = false
  /** True while Free WARP moves to another tunnel; reconnecting then would only get in its way. */
  get warpSwapping(): boolean {
    return this.swappingWarp
  }

  /** A second tunnel kept up while connected, that apps move to the moment the one in use fails. */
  private spareWarp?: WarpWinner
  /** What the Free WARP server in use is set to. */
  private warpOptions?: ServerProfile['warp']
  private spareTimer?: NodeJS.Timeout
  private spareFails = 0
  /** When tunnels of each method were cut soon after connecting (see steadyFirst). */
  private methodCuts = new Map<string, number[]>()
  /** Spares cut in a row soon after they connected. */
  private spareCuts = 0

  /** True while the tunnel in use has failed and another is being started for it: connecting all over would only take longer. */
  get warpRescuing(): boolean {
    if ([...this.steady].some((t) => t.rescuing)) return true
    return this.failingSince !== undefined && this.warpSlots?.spare !== undefined && !this.spareWarp && Date.now() - this.failingSince < WARP_RESCUE_MS
  }
  /** Since when the tunnel in use has missed every health check. */
  private failingSince?: number

  private planSpare(ms: number): void {
    clearTimeout(this.spareTimer)
    this.spareTimer = setTimeout(() => void this.tendSpare().catch((e) => this.log(`Free WARP: spare tunnel: ${e instanceof Error ? e.message : e}`, 'warn')), ms)
  }

  /** Waits longer after each failure in a row. */
  private planSpareLater(): void {
    this.planSpare(Math.min(SPARE_CHECK_MS * 2 ** this.spareFails++, SPARE_WAIT_MAX_MS))
  }

  private dropSpare(why: string, blame = true): void {
    const spare = this.spareWarp
    if (!spare) return
    this.spareWarp = undefined
    if (this.warpSlots) this.warpSlots.spare = undefined
    this.warpChildren.delete(spare.child)
    void killProcess(spare.child)
    if (this.status.state !== 'running') return
    if (blame) this.blameWarpWay(spare)
    this.leaveFirefoxIfUnused()
    // One that was up and got cut: the tunnel in use may be next, so another is opened at once. Cut
    // again and again, the wait grows, but never past a minute.
    if (Date.now() - spare.wonAt >= WARP_EARLY_DEATH_MS) this.spareCuts = 0
    const wait = Math.min(SPARE_AGAIN_MS * 2 ** this.spareCuts++, SPARE_CHECK_MS)
    this.log(`Free WARP: the spare tunnel is gone (${why}); Bridge opens another in ${wait / 1000} s`)
    this.planSpare(wait)
  }

  /** Checks the spare tunnel, or opens one when there is none. */
  private async tendSpare(): Promise<void> {
    const won = this.wonWarp
    const slots = this.warpSlots
    if (!won?.swappable || !slots || this.status.state !== 'running' || prefersForeignExit(won.method)) return
    const spare = this.spareWarp
    if (spare) {
      const up = (await quickPing(spare.port)) ?? (await quickPing(spare.port))
      if (this.spareWarp !== spare) return
      // With the computer's own internet down neither tunnel answers, and that is not the spare's fault.
      if (up === undefined && this.status.health?.internet?.ok !== false) return this.dropSpare("it doesn't answer")
      if (up !== undefined) {
        this.spareFails = 0
        void this.keepSniReserve()
      }
      return this.planSpare(SPARE_CHECK_MS)
    }
    // One is being opened already.
    if (slots.spare !== undefined) return
    // The tunnel in use has failed: apps wait for this one.
    const urgent = this.failingSince !== undefined
    // A name search may be running: it has ports and gateways of its own, and the spare matters more.
    if (this.swappingWarp || this.status.health?.internet?.ok === false) return this.planSpare(urgent ? SPARE_AGAIN_MS : SPARE_CHECK_MS)
    const gen = this.startGen
    const free = slots.ports.map((_, i) => i).filter((i) => i !== slots.active)
    slots.spare = free[0]
    const halt = () => this.status.state !== 'running' || gen !== this.startGen || !this.wonWarp || this.warpSlots !== slots
    const state = this.readWarpState()
    const allowed = this.readyMethods(warpMethods(this.warpOptions), won.account.verify)
    const used = won.firefox ? 'h2' : won.method
    const usual = spareMethods(used, allowed)
    // Either way of hiding the name didn't connect here: the other method first from now on.
    if (this.spareFails >= 2) usual.reverse()
    // Where tunnels of every usual method keep being cut, the remaining ones get their chance too.
    const every = urgent || usual.every((m) => cutOften(m, this.methodCuts))
    const ways: (WarpMethod | WarpFirefox)[] = steadyFirst(every ? rescueMethods(used, allowed) : usual, this.methodCuts)
    // With Firefox VPN chosen under Location, that comes first. Not the same way through it as the
    // tunnel in use, so one cut doesn't take both.
    if (this.settings?.warpPsiphon === WARP_FIREFOX && (this.firefoxUsable || this.warpFirefox)) {
      ways.unshift(...(['start', 'all'] as const).filter((use) => use !== won.firefox && !(use === 'start' && Date.now() - this.startCutAt < WARP_CUTS_WINDOW_MS)))
    }
    let done = false
    /** The first of `these` that connects, on one port. */
    const open = async (slot: number, these: typeof ways): Promise<{ w: WarpWinner; slot: number }> => {
      const started: ChildProcess[] = []
      const stopped = () => done || halt()
      for (const way of these) {
        if (stopped()) break
        const use = way === 'start' || way === 'all' ? way : undefined
        const method = use ? 'h2' : (way as WarpMethod)
        // The other clean name, so a name the firewall learns doesn't take both.
        const name = method === 'h2-hidden' || state.sniChosen || !won.sni ? won.name : nextMasqueSni(won.sni, state)
        const opts: WarpLaunch = { sni: name, account: won.account, timeoutMs: urgent ? SPARE_RESCUE_MS : SPARE_CONNECT_MS, halt: stopped, onChild: (c) => (started.push(c), stopped() && c.kill()) }
        losers.push(() => started.filter((c) => c.exitCode === null && c.signalCode === null))
        const w = await (use ? this.launchWarpFirefox(slots.ports[slot], [use], opts) : this.launchWarpApart(method, slots.ports[slot], opts).then((x) => this.proven(x, stopped))).catch((e) => {
          if (!stopped()) this.log(`Free WARP: no ${urgent ? 'other' : 'spare'} tunnel yet: ${e instanceof Error ? e.message : e}`)
          return undefined
        })
        if (w) return { w, slot }
      }
      throw new Error('no way through')
    }
    const losers: (() => ChildProcess[])[] = []
    // Two at once when apps are waiting, each on a port of its own.
    const race = urgent && ways.length > 1 && free.length > 1
    if (race) slots.racing = true
    const runs = race ? [open(free[0], ways.slice(0, 1)), open(free[1], ways.slice(1))] : [open(free[0], ways)]
    const first = await Promise.any(runs).catch(() => undefined)
    done = true
    const stop = new Set(losers.flatMap((l) => l()).filter((c) => halt() || c !== first?.w.child))
    for (const c of stop) this.warpChildren.delete(c)
    await Promise.all([...stop].map((c) => killProcess(c)))
    if (race) slots.racing = false
    if (halt()) return
    if (first) {
      const { w } = first
      slots.spare = first.slot
      this.spareWarp = w
      this.watchWarp(w)
      this.log(`Free WARP: a spare tunnel is ready (${warpLabel(w.method)}${w.sni ? ` with ${w.sni}` : ''}${w.peer ? ` via ${w.peer}` : ''}${firefoxNote(w)}); if this one is cut, apps move to it at once`)
      this.planSpare(SPARE_FIRST_CHECK_MS)
      // Apps are waiting for it, unless the tunnel in use came back meanwhile.
      if (this.failingSince !== undefined) void this.tunnelFailing()
      return
    }
    slots.spare = undefined
    this.leaveFirefoxIfUnused()
    this.planSpareLater()
    void this.keepSniReserve()
  }

  /** Moves apps to the spare tunnel, if there is one and it still carries traffic. `blame`: the network did it (see blameWarpWay). */
  private async moveToSpare(why: string, blame = true): Promise<boolean> {
    const old = this.wonWarp
    const spare = this.spareWarp
    const slots = this.warpSlots
    if (!old || !spare || slots?.spare === undefined || this.swappingWarp || this.status.state !== 'running') return false
    this.swappingWarp = true
    try {
      const up = await quickPing(spare.port, 4000)
      if (this.spareWarp !== spare || this.wonWarp !== old || this.status.state !== 'running') return false
      // Neither answers: the line itself may be down, so the spare stays; its own check decides.
      if (up === undefined) return false
      this.log(`Free WARP: ${why}, so apps move to the spare tunnel`, 'warn')
      const to = slots.spare
      this.spareWarp = undefined
      slots.spare = undefined
      // The line is fine, so what failed is this tunnel: its way isn't the one to start with next time.
      if (blame) this.blameWarpWay(old)
      await this.useWarpTunnel(spare, old, to)
      return true
    } catch (e) {
      this.log(`Free WARP: could not move to the spare tunnel (${e instanceof Error ? e.message : e})`, 'warn')
      return false
    } finally {
      this.swappingWarp = false
    }
  }

  /** Aether says a tunnel's traffic is dropped; `often` once it has several times in a short while. */
  private async warpStalled(won: WarpWinner, often: boolean): Promise<void> {
    if (won === this.spareWarp) return this.dropSpare('its traffic is dropped')
    if (won === this.wonWarp && (await this.moveToSpare("the tunnel's traffic is dropped"))) return
    if (won === this.wonWarp && this.warpSlots && this.warpSlots.spare === undefined && !this.swappingWarp) {
      // No spare to move to: one is opened now, before apps notice.
      this.failingSince ??= Date.now()
      this.planSpare(0)
    }
    if (!often || (this.wonWarp && this.wonWarp !== won)) return
    const next = won.sni ? this.switchMasqueSni(won.sni) : won.name
    if (!won.sni) this.blameWarpWay(won)
    // The tunnel in use moves on in place, and the VPN stays connected.
    if (next && this.wonWarp === won) void this.swapWarp(won, next)
  }

  /** A tunnel that died soon after connecting: its server name, or its way of hiding it, gives way to the next. */
  private blameWarpWay(won: WarpWinner): void {
    if (nameCutTunnel(won)) this.switchMasqueSni(won.sni!)
    if (won.method === 'h2-hidden' && Date.now() - won.wonAt < WARP_EARLY_DEATH_MS) this.writeWarpState({ ...this.readWarpState(), helloStyle: won.style === 0 ? 1 : 0 })
    if (Date.now() - won.wonAt >= WARP_EARLY_DEATH_MS) return
    if (!won.firefox) this.methodCuts.set(won.method, [...(this.methodCuts.get(won.method) ?? []).slice(-4), Date.now()])
    if (won.firefox === 'start') this.startCutAt = Date.now()
    // Where a tunnel with this way was remembered, another is raced for next time.
    const state = this.readWarpState()
    const net = Object.entries(state.networks ?? {}).find(([, way]) => way.method === won.method && way.peer === won.peer)?.[0]
    if (net) this.writeWarpState(forgetWay(state, net))
  }

  /** Once the tunnel in use has lasted, its way is the first to try next time on this network. */
  private async rememberWarpWay(): Promise<void> {
    const won = this.wonWarp
    // Firefox VPN is used because the user chose it, which says nothing about what else works here.
    if (won?.firefox) return
    if (!won?.inUseAt || won.remembered || won.indirect || won.account.verify || !won.peer || prefersForeignExit(won.method) || Date.now() - won.inUseAt < WARP_WAY_PROVEN_MS) return
    won.remembered = true
    // Asked again: the computer may have changed networks since it connected.
    const net = await currentNetwork(this.paths.hello)
    if (!net || this.wonWarp !== won) return
    const state = this.readWarpState()
    this.writeWarpState({ ...rememberWay(state, net, { method: won.method, peer: won.peer, name: won.name, style: won.style, at: Date.now() }), ...(won.style !== undefined ? { helloStyle: won.style } : {}) })
    this.log(`Free WARP: ${warpLabel(won.method)} via ${won.peer}${firefoxNote(won)} keeps working here, so Bridge starts with it next time on this network`)
  }

  /** When the background name search last ran. */
  private sniSearchAt = 0

  /**
   * When few clean names are left (SNI_RESERVE), runs the SNI finder in the background, at most every
   * SNI_SEARCH_EVERY_MS, while the VPN stays connected. If the tunnel in use has a name that was
   * cut, it then moves to the best name found.
   */
  private async keepSniReserve(): Promise<void> {
    // With a hidden name working here, clean ones hardly matter.
    if ([this.wonWarp, this.spareWarp].some((w) => w && !showsServerName(w.method))) return
    const state = this.readWarpState()
    const left = cleanMasqueSnis(state)
    if (left.length > SNI_RESERVE || this.scanningWarp || this.status.state !== 'running' || this.failingSince !== undefined) return
    if (Date.now() - this.sniSearchAt < SNI_SEARCH_EVERY_MS) return
    this.sniSearchAt = Date.now()
    this.log(`Free WARP: ${left.length ? `only ${left.join(', ')} is left` : 'every server name was cut'}, so Bridge looks for new names in the background; the VPN stays connected`)
    const d = await this.diagnoseWarp(undefined, (x) => this.emit('warpDiagnosis', x), true, true).catch(() => undefined)
    if (d?.hopeless) this.sniSearchAt = Date.now() + SNI_HOPELESS_WAIT_MS - SNI_SEARCH_EVERY_MS
    const won = this.wonWarp
    if (!d || d.error || !won?.sni || this.status.state !== 'running') return
    const now = this.readWarpState()
    const best = masqueSni(now)
    if (best !== won.sni && sniRecentlyCut(now, won.sni)) void this.swapWarp(won, best)
  }

  /**
   * After Free WARP found no way through, the SNI finder runs by itself on the user's own network
   * (not again within a few minutes). True when it found at least one name that carried a tunnel.
   */
  async findWarpNamesAfterFailure(): Promise<boolean> {
    if (this.scanningWarp || this.status.state !== 'stopped') return false
    if (Date.now() - this.sniSearchAt < SNI_AFTER_FAILURE_MS) return false
    this.sniSearchAt = Date.now()
    this.log('Free WARP could not connect, so Bridge looks for server names that get through on your network (Tools, SNI finder)')
    const d = await this.diagnoseWarp(undefined, (x) => this.emit('warpDiagnosis', x), true, true).catch(() => undefined)
    return !!d && !d.error && (d.names.some((n) => n.state === 'works') || d.checks.some((c) => c.id === 'hidden' && c.state === 'ok'))
  }

  /** Races `methods` (each on its own port) and returns the winner; see raceWarp. */
  private async raceWarpMethods(methods: WarpMethod[], gen: number, account = this.ownWarpAccount, halt = () => this.status.state !== 'starting' || gen !== this.startGen): Promise<WarpWinner> {
    this.log(`Free WARP: looking for a way through (${methods.map(warpLabel).join(', ')})`)
    this.progress(this.handoff ? (this.handoffMs ? `Connecting with an exit in ${this.handoff.region} at full speed` : `Starting Psiphon in ${this.handoff.region} for the handshake (up to three minutes)`) : methods.length > 1 ? `Finding a way through your network (trying ${methods.length} at once)` : `Connecting with ${warpLabel(methods[0])}`)
    const attempts = await Promise.all(methods.map(async (method) => ({ method, port: await freePort() })))
    const state = this.readWarpState()
    // Which method is worth a short wait: Gool in "exit outside Iran", otherwise HTTP/3, the fastest.
    const prefer = methods.length < 2 ? undefined : (methods.find(prefersForeignExit) ?? methods.find((m) => m === 'h3'))
    const foreign = !!prefer && prefersForeignExit(prefer)
    const wait = !!prefer && (foreign ? waitForGool(state) : waitForH3(state))
    if (prefer && !wait) this.log(`Free WARP: ${foreign ? 'Gool' : 'HTTP/3 or WireGuard'} didn't get through recently, so Bridge takes the first way that works (it gets waited for again after ${GOOL_RETRY_MS / 3_600_000} h)`)
    let winner: WarpWinner
    try {
      winner = await this.raceWarp(attempts, wait ? prefer : undefined, account, halt)
    } catch (e) {
      this.checkCancelled(gen)
      const reasons = e instanceof AggregateError ? e.errors.map((x) => (x instanceof Error ? x.message : String(x))) : [String(e)]
      throw new Error(`${WARP_NO_WAY} ${reasons.join('; ')}`)
    }
    const missedKey = foreign ? 'goolMissedAt' : 'h3MissedAt'
    if (prefer && (foreign ? prefersForeignExit(winner.method) : FAST_WARP_METHODS.includes(winner.method))) this.writeWarpState({ ...state, [missedKey]: undefined })
    else if (wait) this.writeWarpState({ ...state, [missedKey]: Date.now() })
    return winner
  }

  /**
   * "Find configs": runs every method at once on the real network (Bridge must be disconnected)
   * and keeps each one that carries traffic, with the gateway it used and its measured speed.
   * Then it looks for further gateways on the methods that work, so there are several to choose
   * from. Each tunnel is stopped as soon as it has been measured.
   */
  async findWarpConfigs(): Promise<WarpFound[]> {
    if (this.status.state !== 'stopped') throw new Error('Disconnect first: configs are tested on your own network, not through the VPN')
    if (this.scanningWarp) throw new Error('Already finding WARP configs')
    const exe = this.paths.aether
    if (!exe || !existsSync(exe)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    this.scanningWarp = true
    this.ownSearch = false
    this.diagnosisState = 'stopped'
    try {
      mkdirSync(this.warpDir, { recursive: true })
      const stopped = () => {
        if (this.status.state !== 'stopped') throw new Cancelled()
      }
      if (!existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) await this.registerWarp(stopped)
      const methods = this.readyMethods(WARP_FIND_METHODS)
      const found = new Map<string, WarpFound>()
      // One speed test at a time, or the tunnels would compete for the line and every number would be wrong.
      let speedTurn: Promise<unknown> = Promise.resolve()
      const tryMethod = async (method: WarpMethod, timeoutMs?: number): Promise<void> => {
        const w = await this.launchWarpApart(method, await freePort(), { fresh: true, timeoutMs, halt: () => this.status.state !== 'stopped' })
        try {
          // Give the exit-country line, printed just after the tunnel is up, a moment.
          for (let i = 0; i < 25 && !w.exit; i++) await new Promise((r) => setTimeout(r, 200))
          if (!w.peer) throw new Error(`${warpLabel(method)}: no gateway in the log`)
          const key = `${method}@${w.peer}`
          // Another look can land on a gateway it already has.
          if (found.has(key) || found.size >= WARP_FIND_MAX) return
          const entry: WarpFound = { method, peer: w.peer, exit: w.exit, readyMs: w.readyMs }
          found.set(key, entry)
          const speed = speedTurn.then(() => quickSpeed(w.port))
          speedTurn = speed.catch(() => undefined)
          Object.assign(entry, await speed)
          entry.exit ??= w.exit
          this.log(`Free WARP: ${warpLabel(method)} works on ${w.peer}${w.exit ? `, exit ${w.exit}` : ''} (${(w.readyMs / 1000).toFixed(1)} s, down ${entry.downMbps ?? '?'} / up ${entry.upMbps ?? '?'} Mbps)`)
        } finally {
          this.warpChildren.delete(w.child)
          await killProcess(w.child)
        }
      }
      this.log(`Free WARP: finding configs (${methods.map(warpLabel).join(', ')})`)
      const first = await Promise.allSettled(methods.map((m) => tryMethod(m)))
      for (const r of first) if (r.status === 'rejected') this.log(`Free WARP: ${r.reason instanceof Error ? r.reason.message : r.reason}`)
      stopped()
      const working = methods.filter((_, i) => first[i].status === 'fulfilled')
      // Gool's second account now exists, so Gool over HTTP/3 can't race it to make one.
      if (working.includes('gool') && working.includes('h3')) working.push('gool-h3')
      if (working.includes('mim-h2') && working.includes('h3')) working.push('mim')
      const deadline = Date.now() + WARP_FIND_MORE_MS
      for (let round = 0; round < WARP_FIND_ROUNDS && working.length && found.size < WARP_FIND_MAX && Date.now() < deadline; round++) {
        await Promise.allSettled(working.map((m) => tryMethod(m, WARP_FIND_ATTEMPT_MS)))
        stopped()
      }
      this.log(`Free WARP: ${found.size} config${found.size === 1 ? '' : 's'} found`)
      return [...found.values()]
    } finally {
      this.scanningWarp = false
    }
  }

  /** A local SOCKS port whose traffic always goes through the VPN, while connected. */
  get vpnPort(): number | undefined {
    return this.status.state === 'running' ? this.probePort || undefined : undefined
  }

  /** Calls Cloudflare's account API: through the VPN if connected, otherwise directly, then through a temporary WARP tunnel. */
  private async overWarpApi<T>(use: (port?: number) => Promise<T>): Promise<T> {
    if (this.status.state === 'running' && this.probePort) return use(this.probePort)
    try {
      return await use()
    } catch (e) {
      if (e instanceof WarpApiError || this.status.state !== 'stopped') throw e
      this.log(`Free WARP: Cloudflare's account service can't be reached directly (${e instanceof Error ? e.message : e}), trying through WARP`)
      return this.withWarpProxy((port) => use(port))
    }
  }

  /**
   * Binds the user's own WARP+ key to the account Free WARP uses. Cloudflare has a known bug where
   * an account that has already connected doesn't become WARP+, so if that happens the key goes on
   * a new account, which then replaces the old one. Throws if the account doesn't end up WARP+.
   */
  async setWarpKey(key: string): Promise<WarpAccountInfo> {
    if (!isWarpKey(key)) throw new Error("That doesn't look like a WARP+ key. It has three groups of eight letters and digits, like AAAAAAAA-BBBBBBBB-CCCCCCCC")
    const exe = this.paths.aether
    if (!exe || !existsSync(exe)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    mkdirSync(this.warpDir, { recursive: true })
    const identity = join(this.warpDir, WARP_IDENTITY_FILE)
    if (!existsSync(identity)) await this.registerWarp(() => undefined)
    const cred = warpCredentials(readFileSync(identity, 'utf8'))
    const refused = (e: unknown) => (e instanceof WarpApiError ? new Error(`Cloudflare refused this key: ${e.message.split(key).join('(key)')}`) : e)
    return this.overWarpApi(async (port) => {
      const before = await getWarpAccount(cred, port)
      await putWarpLicense(cred, key, port).catch((e) => {
        throw refused(e)
      })
      const after = await getWarpAccount(cred, port)
      if (after.plus) {
        // The account's own free key is what removing WARP+ goes back to.
        const state = this.readWarpState()
        this.writeWarpState({ ...state, plusOriginalLicense: state.plusOriginalLicense ?? before.license })
        this.log('Free WARP: WARP+ key added to the account')
        return after
      }
      // What Cloudflare says about the key's account. Never the key itself.
      this.log(`Free WARP: after adding the key, Cloudflare reports account type "${after.accountType}" with ${Math.round(after.premiumData / 1e9)} GB of WARP+ data`)
      // Each account left on the key would take one of its five places.
      const putBack = async (c: WarpCredentials, license?: string) => {
        if (license) await putWarpLicense(c, license, port).catch((e) => this.log(`Free WARP: could not take the key off the account again (${e instanceof Error ? e.message : e})`, 'warn'))
      }
      await putBack(cred, before.license)
      this.log('Free WARP: the account did not become WARP+, trying the key on a new account')
      const dir = join(this.warpDir, `plus-${randomUUID()}`)
      mkdirSync(dir, { recursive: true })
      try {
        await this.registerWarp(() => undefined, dir)
        const fresh = readFileSync(join(dir, WARP_IDENTITY_FILE), 'utf8')
        const freshCred = warpCredentials(fresh)
        const freshBefore = await getWarpAccount(freshCred, port)
        await putWarpLicense(freshCred, key, port).catch((e) => {
          throw refused(e)
        })
        const freshAfter = await getWarpAccount(freshCred, port)
        if (!freshAfter.plus) {
          await putBack(freshCred, freshBefore.license)
          throw new Error("This key has no WARP+ on it: Cloudflare accepted it, but its account has no WARP+ data. Every 1.1.1.1 account has a key, even a free one. Your Free WARP account hasn't changed")
        }
        writeFileSync(identity, fresh)
        this.writeWarpState({ ...this.readWarpState(), plusOriginalLicense: freshBefore.license })
        this.log('Free WARP: WARP+ key added on a new account')
        return freshAfter
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })
  }

  /** Takes the WARP+ key off the account, which frees its place among the key's five devices. */
  async clearWarpKey(): Promise<void> {
    const identity = join(this.warpDir, WARP_IDENTITY_FILE)
    const state = this.readWarpState()
    if (!existsSync(identity) || !state.plusOriginalLicense) return
    const cred = warpCredentials(readFileSync(identity, 'utf8'))
    await this.overWarpApi((port) => putWarpLicense(cred, state.plusOriginalLicense!, port))
    this.writeWarpState({ ...state, plusOriginalLicense: undefined })
    this.log('Free WARP: WARP+ key removed from the account')
  }

  /** Runs `use` with the local port of a temporary WARP tunnel, to reach what the network blocks. Only while disconnected. */
  async withWarpProxy<T>(use: (port: number) => Promise<T>): Promise<T> {
    if (this.status.state !== 'stopped') throw new Error('Bridge is connected')
    if (this.scanningWarp) throw new Error('Already finding WARP configs')
    const exe = this.paths.aether
    if (!exe || !existsSync(exe)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    mkdirSync(this.warpDir, { recursive: true })
    const gen = this.startGen
    if (!existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) await this.registerWarp(() => this.checkCancelled(gen))
    const won = await this.raceWarpMethods(this.readyMethods(warpMethods({ method: 'auto' })), gen)
    const losers = [...this.warpChildren].filter((c) => c !== won.child)
    for (const c of losers) this.warpChildren.delete(c)
    await Promise.all(losers.map((c) => killProcess(c)))
    try {
      return await use(won.port)
    } finally {
      this.warpChildren.delete(won.child)
      await killProcess(won.child)
    }
  }

  /** Drops configs whose name doesn't resolve, or leads to the user's own network as an address could. */
  private async publicOutsideOwnNetwork(candidates: ServerProfile[]): Promise<ServerProfile[]> {
    const queue = [...candidates]
    const usable: ServerProfile[] = []
    const check = async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const host = s.engine === 'xray' && s.xray ? xrayServer(s.xray as XrayOutbound).host : String(s.outbound.server)
        const r = host ? await this.resolver.resolve(host).catch(() => undefined) : undefined
        if (r && !isPrivateAddress(r.ip)) usable.push(s)
      }
    }
    await Promise.all(Array.from({ length: 16 }, check))
    return usable
  }

  /** A quick try of real traffic through each, a few at a time. The speeds are only rough, because they share the line. */
  private async samplePublic(servers: ServerProfile[], workers: number): Promise<PublicSample[]> {
    const sampled: PublicSample[] = []
    const queue = [...servers]
    const sample = async (slot: number) => {
      for (let server = queue.shift(); server; server = queue.shift()) {
        const current = server
        await this.withLocalProxy(current, `public-test-proxy-${slot}`, async (port) => {
          const exit = await quickExit(port)
          // No answer: it doesn't really carry traffic, or it tampers with HTTPS. In Iran: filtered there too.
          if (exit && exit !== 'IR') sampled.push({ server: current, exit, rough: await quickDown(port, PUBLIC_SAMPLE_BYTES, PUBLIC_SAMPLE_MS) })
        }).catch((e) => this.log(`Public configs: one couldn't be started (${e instanceof Error ? e.message : e})`))
      }
    }
    await Promise.all(Array.from({ length: workers }, (_, slot) => sample(slot)))
    return sampled
  }

  /** The daily list: every config that answers and carries real HTTPS, up to `max`, fastest first. */
  async checkPublicConfigs(candidates: ServerProfile[], testUrl: string, max: number): Promise<PublicSample[]> {
    const usable = await this.publicOutsideOwnNetwork(candidates)
    const latency = await this.testLatency(usable, testUrl, { workers: 64, timeoutMs: 5000, name: 'public-test', quiet: true, tries: 1 })
    const answering = usable.filter((s) => (latency.get(s.id) ?? -1) >= 0).sort((a, b) => latency.get(a.id)! - latency.get(b.id)!)
    this.log(`Public configs: ${answering.length} of ${usable.length} answer`)
    const sampled = await this.samplePublic(spreadOut(answering, max), 8)
    this.log(`Public configs: ${sampled.length} carry real HTTPS outside Iran`)
    return sampled.sort((a, b) => (b.rough ?? 0) - (a.rough ?? 0))
  }

  /**
   * Tests configs from public lists on the real network: which answer at all, then which of those
   * really carry HTTPS with valid certificates, leave outside Iran and move data quickly, and
   * finally, for the best, whether they stay steady, which blocked sites open and how fast they
   * are. Returns those it would keep, best first.
   */
  async findPublicConfigs(candidates: ServerProfile[], testUrl: string, progress: (step: 'test' | 'measure' | 'speed', n: number) => void): Promise<PublicFound[]> {
    const usable = await this.publicOutsideOwnNetwork(candidates)
    progress('test', usable.length)
    const latency = await this.testLatency(usable, testUrl, { workers: 40, timeoutMs: 5000, name: 'public-test', quiet: true, tries: 1 })
    const answering = usable.filter((s) => (latency.get(s.id) ?? -1) >= 0).sort((a, b) => latency.get(a.id)! - latency.get(b.id)!)
    this.log(`Public configs: ${answering.length} of ${usable.length} answer on this network`)

    const shortlist = pickSample(answering, latency, PUBLIC_SAMPLE_MAX)
    progress('measure', shortlist.length)
    const sampled = await this.samplePublic(shortlist, PUBLIC_SAMPLE_WORKERS)
    sampled.sort((a, b) => (b.rough ?? 0) - (a.rough ?? 0) || latency.get(a.server.id)! - latency.get(b.server.id)!)
    const finalists = sampled.slice(0, PUBLIC_MEASURE_MAX)

    // The best ones get two more pings, so one lucky answer doesn't count for much.
    progress('speed', finalists.length)
    const servers = finalists.map((f) => f.server)
    const rounds = [latency]
    for (let round = 0; round < 2 && servers.length; round++) rounds.push(await this.testLatency(servers, testUrl, { workers: 12, timeoutMs: 5000, name: 'public-test', quiet: true, tries: 1 }))

    // Then they are watched for a while, several at once: requests one after another, and the sites people connect for.
    const steady: PublicFound[] = []
    const queue = [...finalists]
    const watch = async (slot: number) => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { server, exit, rough } = next
        const pings = rounds.map((r) => r.get(server.id) ?? -1).filter((ms) => ms >= 0)
        // Answered only once out of three: too unsteady to hand to anyone.
        if (pings.length < 2) continue
        await this.withLocalProxy(server, `public-test-proxy-${slot}`, async (port) => {
          const [held, sites] = await Promise.all([watchTunnel(port, Date.now() + PUBLIC_WATCH_MS, 800, () => false), checkSites(port)])
          const probes = held.times.length + held.lost
          const ok = sites.filter((s) => s.state === 'ok').length
          if (held.cut || held.lost / probes > PUBLIC_LOST_MAX || !sites.some((s) => s.state !== 'dead')) return
          steady.push({ server, exit, latency: middleOf(pings), downMbps: rough, jitterMs: jitterOf(held.times), probes, lost: held.lost, sites: { ok, of: sites.length } })
        }).catch(() => undefined)
      }
    }
    await Promise.all(Array.from({ length: PUBLIC_WATCH_WORKERS }, (_, slot) => watch(slot)))
    this.log(`Public configs: ${steady.length} of ${finalists.length} stay steady and open blocked sites`)

    // And the line to themselves for a proper reading of the speed.
    const found: PublicFound[] = []
    for (const f of steady) {
      const measured = await this.withLocalProxy(f.server, 'public-test-proxy-0', async (port) => ({
        down: await quickDown(port, PUBLIC_MEASURE_BYTES, PUBLIC_MEASURE_MS),
        // Iran's firewall lets many connections download while it holds their upload back, and no ping shows that.
        up: await quickUp(port, PUBLIC_UP_BYTES, PUBLIC_UP_MS)
      })).catch(() => undefined)
      found.push({ ...f, downMbps: measured?.down ?? f.downMbps, upMbps: measured?.up })
    }
    const kept = rankPublic(found).slice(0, PUBLIC_KEEP)
    this.log(`Public configs: ${kept.length} kept, ${kept.map((f) => `${f.downMbps ?? '?'} Mbps down / ${f.upMbps ?? '?'} up / ${f.latency} ms / ${f.sites?.ok} sites${f.lost ? ` / ${f.lost} lost` : ''}`).join(', ')}`)
    return kept
  }

  private readWarpState(): WarpState {
    try {
      return JSON.parse(readFileSync(join(this.warpDir, WARP_STATE_FILE), 'utf8')) as WarpState
    } catch {
      return {}
    }
  }

  private writeWarpState(state: WarpState): void {
    try {
      writeFileSync(join(this.warpDir, WARP_STATE_FILE), JSON.stringify(state))
    } catch {
      // Only a speed-up for the next connect; not worth failing over.
    }
  }

  /**
   * The tunnel in use stopped carrying traffic, and Bridge is about to connect again. When it died
   * soon after connecting, its server name is to blame, so the new connection uses the next one
   * (if Bridge has already moved on, that one stays).
   */
  markDeadWarpName(): void {
    const won = this.wonWarp
    if (won) this.blameWarpWay(won)
  }

  /**
   * The tunnel keeps losing its traffic right after connecting, which is how Iran's firewall
   * treats a MASQUE server name it has learned: the next connect uses the next name. Bridge's
   * health check connects again by itself (see recoverWarp in index.ts).
   */
  private switchMasqueSni(sni: string): string | undefined {
    const state = this.readWarpState()
    const marked = { ...state, sniCut: markSnis(state, [sni]) }
    // Bridge already moved on (another tunnel, or a test found better names): follow it.
    if (masqueSni(state) !== sni) {
      this.writeWarpState(marked)
      return masqueSni(state)
    }
    const next = nextMasqueSni(sni, marked)
    if (next === sni) {
      this.writeWarpState(marked)
      return
    }
    // Even a name the user picked: a connection that works matters more.
    this.writeWarpState({ ...marked, sni: next, sniChosen: undefined })
    this.log(`Free WARP: the network keeps dropping the tunnel's traffic, as Iran's firewall does with a server name it has learned; moving to ${next} instead of ${sni}`, 'warn')
    return next
  }

  /** The server name Free WARP uses now, and the last network test. */
  warpNames(): WarpNames {
    const state = this.readWarpState()
    return { current: masqueSni(state), chosen: !!state.sniChosen, last: this.lastDiagnosis, working: state.sniWorking ?? [], fast: fastWay(state) }
  }

  /** Free WARP races every way again instead of starting with the speed finder's. */
  forgetWarpSpeed(): WarpNames {
    const state = this.readWarpState()
    if (state.fast) {
      this.writeWarpState({ ...state, fast: undefined })
      this.log('Free WARP: forgot the speed finder\'s fastest way; Fastest races every way again')
    }
    return this.warpNames()
  }

  lastSpeedFind?: WarpSpeedFind
  private speedAbort?: AbortController

  /**
   * The WARP speed finder, on the real network (Bridge must be disconnected): for each of the best
   * clean names, a WARP tunnel over HTTP/2, over HTTP/2 with a split ClientHello and (once) over
   * HTTP/3, each on the gateway a fresh scan finds; then a download through it, and pings until it
   * has held for half a minute. The best way of that round is tried on two more gateways. The
   * fastest that held is saved, and Fastest connects with it, on that gateway, before racing.
   */
  async findWarpSpeed(onUpdate: (f: WarpSpeedFind) => void): Promise<WarpSpeedFind> {
    if (this.status.state !== 'stopped') throw new Error('Disconnect first: the test runs on your own network, not through the VPN')
    if (this.scanningWarp) throw new Error('Already testing or finding WARP configs')
    const exe = this.paths.aether
    if (!exe || !existsSync(exe)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    this.scanningWarp = true
    this.ownSearch = false
    this.diagnosisStopped = false
    this.diagnosisState = 'stopped'
    this.speedAbort = new AbortController()
    const f: WarpSpeedFind = { running: true, startedAt: Date.now(), tries: speedFindTries(masqueSniOrder(this.readWarpState()), this.readyMethods(['h3', 'wireguard']).includes('wireguard')) }
    const emit = () => {
      this.lastSpeedFind = structuredClone(f)
      onUpdate(this.lastSpeedFind)
    }
    const show = (x: WarpSpeedTry) =>
      `${warpLabel(x.method)} + ${x.name}${x.again ? ' (another gateway)' : ''}: ${x.state === 'ok' || x.state === 'cut' ? `${x.mbps ?? 0} Mbps${x.pingMs ? `, ${x.pingMs} ms` : ''}${x.state === 'cut' ? ', then cut' : ''}` : x.state}${x.peer ? ` via ${x.peer}` : ''}`
    try {
      emit()
      this.log(`WARP speed finder: ${f.tries.length} ways`)
      mkdirSync(this.warpDir, { recursive: true })
      if (!existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) await this.registerWarp(() => {
        if (this.diagnosisHalted) throw new Cancelled()
      })
      if ((await directPing(8000).catch(() => undefined)) === undefined) throw new Error("Your own internet doesn't work right now, so WARP can't be tested")
      // One at a time: tunnels measured together would share the line and each look slower.
      const runAll = async () => {
        for (const x of f.tries) {
          if (this.diagnosisHalted) throw new Cancelled()
          if (x.state !== 'waiting') continue
          x.state = 'running'
          emit()
          await this.measureWarpWay(x, emit)
          if (this.diagnosisHalted) throw new Cancelled()
          this.log(`WARP speed finder: ${show(x)}`)
          emit()
        }
      }
      await runAll()
      const first = fastestTry(f.tries)
      if (first) {
        f.tries.push(...Array.from({ length: SPEED_FIND_AGAIN }, (): WarpSpeedTry => ({ method: first.method, name: first.name, state: 'waiting', again: true })))
        emit()
        await runAll()
      }
      const best = fastestTry(f.tries)
      if (!best) throw new Error('No way into WARP carried traffic for half a minute on this network. Run the SNI finder for other clean names, or try Firefox VPN.')
      f.best = { method: best.method, name: best.name, peer: best.peer!, mbps: best.mbps!, at: Date.now(), net: await currentNetwork(this.paths.hello) }
      const state = this.readWarpState()
      // Its name becomes the one in use, as Bridge's own choice: the firewall may still learn it.
      this.writeWarpState({ ...state, fast: f.best, sni: best.name, sniChosen: undefined })
      this.log(`WARP speed finder: fastest is ${warpLabel(best.method)} with ${best.name} via ${best.peer} (${best.mbps} Mbps); Fastest connects with it from now on`)
    } catch (e) {
      f.error = e instanceof Cancelled || this.speedAbort.signal.aborted ? 'Stopped' : e instanceof Error ? e.message : String(e)
      for (const x of f.tries) if (x.state === 'running') x.state = 'waiting'
    } finally {
      this.scanningWarp = false
      this.speedAbort = undefined
      f.running = false
      f.finishedAt = Date.now()
      emit()
    }
    return this.lastSpeedFind!
  }

  /** One way: a fresh tunnel, a download through it, then pings until it has held SPEED_FIND_HOLD_MS. */
  private async measureWarpWay(x: WarpSpeedTry, emit: () => void): Promise<void> {
    let w: WarpWinner
    try {
      w = await this.launchWarpApart(x.method, await freePort(), { fresh: true, timeoutMs: FAST_WARP_METHODS.includes(x.method) ? WARP_TEST_UDP_MS : WARP_TEST_NAME_MS, sni: x.name, halt: () => this.diagnosisHalted })
    } catch {
      x.state = this.diagnosisHalted ? 'waiting' : 'no-tunnel'
      return
    }
    try {
      x.peer = w.peer
      x.readyMs = w.readyMs
      const t0 = Date.now()
      x.pingMs = await quickPing(w.port, 5000)
      emit()
      const got = await measure(socksDialer(w.port), false, SPEED_FIND_MEASURE, {
        signal: this.speedAbort?.signal,
        onMbps: (m) => {
          x.mbps = Math.round(m * 10) / 10
          emit()
        }
      }).catch(() => undefined)
      x.mbps = got ? Math.round(got.mbps * 10) / 10 : 0
      emit()
      let held = !!got && got.mbps > 0 && !w.stalled
      while (held && Date.now() - t0 < SPEED_FIND_HOLD_MS && !this.diagnosisHalted) {
        await this.testPause(5000)
        const ms = await quickPing(w.port, 5000)
        if (ms === undefined || w.stalled) held = false
        else x.pingMs = Math.min(x.pingMs ?? ms, ms)
      }
      if (this.diagnosisHalted) return void (x.state = 'waiting')
      x.state = held ? 'ok' : 'cut'
    } finally {
      this.warpChildren.delete(w.child)
      await killProcess(w.child)
    }
  }

  /** Drops a name from the clean ones; if Free WARP was using it, Bridge picks the next. */
  forgetWarpName(name: string): WarpNames {
    const n = name.trim().toLowerCase()
    const state = this.readWarpState()
    const using = masqueSni(state) === n
    this.writeWarpState({ ...state, sniWorking: (state.sniWorking ?? []).filter((x) => x !== n), ...(using ? { sni: undefined, sniChosen: undefined } : {}) })
    this.log(`Free WARP: ${n} removed from the clean server names${using ? `; now using ${masqueSni(this.readWarpState())}` : ''}`)
    return this.warpNames()
  }

  /** Makes Free WARP use `name`; empty goes back to Bridge choosing. Takes effect on the next connect. */
  setWarpName(name: string): WarpNames {
    const n = name.trim().toLowerCase()
    if (n && !isHostName(n)) throw new Error(`"${name}" is not a server name. It looks like chatgpt.com`)
    const state = this.readWarpState()
    mkdirSync(this.warpDir, { recursive: true })
    this.writeWarpState({ ...state, sni: n || undefined, sniChosen: n ? true : undefined })
    this.log(n ? `Free WARP: server name set to ${n}` : `Free WARP: Bridge chooses the server name again (${masqueSni({ ...state, sni: undefined })})`)
    return this.warpNames()
  }

  private lastDiagnosis?: WarpDiagnosis
  /** The name test that runs now was started by Bridge itself, not by the user. */
  private ownSearch = false
  private diagnosisStopped = false

  stopWarpDiagnosis(): void {
    this.diagnosisStopped = true
    this.speedAbort?.abort()
    // The test tunnels go at once: otherwise one still connecting holds Stop up for up to 45 s.
    // While disconnected every WARP core running belongs to a test; while connected, only these.
    if (this.scanningWarp) {
      const tests = this.status.state === 'stopped' ? [...this.warpChildren] : [...this.testChildren]
      for (const c of tests) {
        this.warpChildren.delete(c)
        void killProcess(c)
      }
    }
  }

  /** Waits `ms`, or less once the test is stopped. */
  private async testPause(ms: number): Promise<void> {
    const until = Date.now() + ms
    while (Date.now() < until && !this.diagnosisHalted) await new Promise((r) => setTimeout(r, Math.min(250, until - Date.now())))
  }

  /**
   * Stopped by the user, or Bridge connected or disconnected since the test began: its tunnels and
   * checks were set up for the state it began in.
   */
  private get diagnosisHalted(): boolean {
    return this.diagnosisStopped || this.status.state !== this.diagnosisState
  }
  /** Whether the test began while disconnected or while connected. */
  private diagnosisState: CoreStatus['state'] = 'stopped'

  /**
   * The network test, on the real network (Bridge must be disconnected): the internet itself, a
   * WARP address, UDP (HTTP/3), then a real WARP tunnel over HTTP/2 (over IPv4, and over IPv6 where
   * the network has it, since the firewall treats them apart) with each server name, kept
   * busy for half a minute, since the firewall lets a tunnel with a name it has learned connect and
   * cuts it seconds later. The best name that works becomes the one Free WARP uses, unless the user
   * picked one that still works. With `only`, tests just those names.
   *
   * With `find` it is the SNI finder: a quick TLS check of the online list plus `only` (the
   * user's own names), and a real tunnel for each name that passes, as soon as it passes (see
   * sniFinderNames). The user's names and Bridge's own get a tunnel whatever the TLS check says: it
   * asks a single WARP address, and Aether knows many more. The clean names are kept even when the
   * user stops it halfway.
   */
  async diagnoseWarp(only: string[] | undefined, onUpdate: (d: WarpDiagnosis) => void, find = false, background = false): Promise<WarpDiagnosis> {
    // While connected it still tests your own network: aether.exe is kept out of the VPN, and
    // Bridge's own checks leave from the real adapter (directSource).
    const connected = this.status.state === 'running'
    if (!connected && this.status.state !== 'stopped') throw new Error('Wait until Bridge has finished connecting or disconnecting, then test')
    if (this.scanningWarp) throw new Error('Already testing or finding WARP configs')
    const exe = this.paths.aether
    if (!exe || !existsSync(exe)) throw new Error('WARP core (aether.exe) not found; reinstall Bridge')
    const own = [...new Set((only ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean))]
    const bad = own.find((n) => !isHostName(n))
    const finderNames = () => sniFinderNames(this.readWarpState(), this.sniList?.names() ?? [], own)
    let names = find ? finderNames() : own.length ? own : WARP_SNI_CANDIDATES
    if (bad) throw new Error(`"${bad}" is not a server name. It looks like chatgpt.com`)
    // Only some names: what the last full test found stays, with these added.
    const partial = find || !!only?.length
    this.scanningWarp = true
    this.ownSearch = background
    this.diagnosisStopped = false
    this.diagnosisState = this.status.state
    const local = connected ? this.directSource : undefined
    const local6 = internetIpv6(connected ? this.realAdapter : undefined)
    const ways: SniWay[] = local6 ? ['h2', 'h2-ipv6'] : ['h2']
    const tally: SniTally = { h2: { ok: 0, bad: 0 }, 'h2-ipv6': { ok: 0, bad: 0 } }
    /** The ways the TLS check left for a name, when it left only some. */
    const passedWays = new Map<string, SniWay[]>()
    const d: WarpDiagnosis = {
      running: true,
      startedAt: Date.now(),
      checks: find ? (['internet', 'udp', 'hidden'] as const).map((id) => ({ id, state: 'waiting' })) : only?.length ? [] : (['internet', 'address', 'udp', 'hidden'] as const).map((id) => ({ id, state: 'waiting' })),
      names: find ? [] : names.map((name) => ({ name, state: 'waiting' })),
      current: masqueSni(this.readWarpState()),
      ...(find ? { finder: { total: names.length, checked: 0, passed: 0 } } : {}),
      ...(background ? { background } : {})
    }
    /** Shares the line with the apps that are on the VPN. */
    const gentle = background && connected
    let screening = find
    /** The finder's names that didn't pass the TLS check. */
    const unanswered: string[] = []
    const emit = () => {
      this.lastDiagnosis = structuredClone(d)
      onUpdate(this.lastDiagnosis)
    }
    const check = async (id: WarpCheck['id'], test: () => Promise<number | undefined>) => {
      const c = d.checks.find((x) => x.id === id)
      if (!c) return
      c.state = 'running'
      emit()
      const ms = await test().catch(() => undefined)
      // A check cut short by Stop has no verdict.
      Object.assign(c, ms === undefined ? { state: this.diagnosisHalted ? 'skipped' : 'fail' } : { state: 'ok', ms })
      emit()
    }
    // Keeps the names that worked, best first (the most answers, then the quickest to connect).
    const save = () => {
      const tested = d.names.filter((n) => n.state !== 'waiting' && n.state !== 'running').map((n) => n.name)
      const working = d.names
        .filter((n) => n.state === 'works')
        .sort((a, b) => (b.okProbes ?? 0) - (a.okProbes ?? 0) || (a.readyMs ?? 0) - (b.readyMs ?? 0))
        .map((n) => n.name)
      const cutNow = d.names.filter((n) => n.state === 'cut').map((n) => n.name)
      const read = this.readWarpState()
      // Names a tunnel just carried are clean again; the ones it saw cut are passed over for a while.
      // When nothing passed the TLS check, the network is to blame, not the names.
      const failed = find && d.finder!.passed ? [...unanswered, ...d.names.filter((n) => n.state === 'no-tunnel').map((n) => n.name)] : []
      const state = { ...read, sniCut: markSnis(read, cutNow, working), sniFailed: markFailedSnis(read, failed, working) }
      this.writeWarpState(state)
      if (working.length) {
        // A test of some names only adds to what earlier tests found; names it found cut are dropped.
        const known = partial ? (state.sniWorking ?? []).filter((n) => !tested.includes(n)) : []
        const cur = masqueSni(state)
        // The name in use stays if it still works (or wasn't tested) and the user picked it, or this
        // test was of a few names only; otherwise the best that works takes over.
        const keep = (!tested.includes(cur) || working.includes(cur)) && (!!state.sniChosen || partial)
        const sni = keep ? cur : working[0]
        this.writeWarpState({ ...state, sniWorking: [...working, ...known], sni, sniChosen: (keep && state.sniChosen) || undefined })
      } else if (partial && state.sniWorking?.some((n) => tested.includes(n))) {
        this.writeWarpState({ ...state, sniWorking: state.sniWorking.filter((n) => !tested.includes(n)) })
      }
      d.current = masqueSni(this.readWarpState())
    }
    try {
      emit()
      // The list's newest version first, if the copy is a day old; Stop doesn't wait for it.
      if (find && this.sniList) {
        await Promise.race([this.sniList.refresh(), this.testPause(SNI_LIST_WAIT_MS)])
        names = finderNames()
        d.finder!.total = names.length
        emit()
      }
      this.log(
        (find
          ? `SNI finder${background ? ' (in the background)' : ''}: ${names.length} server names`
          : `Free WARP network test: ${only?.length ? names.join(', ') : `internet, WARP address, UDP and ${names.length} server names`}`) +
          (local6 ? ', over IPv4 and IPv6' : ', over IPv4 (this network has no IPv6)') +
          (connected ? ' (while connected; the tests go past the VPN, on your own network)' : '')
      )
      mkdirSync(this.warpDir, { recursive: true })
      if (!existsSync(join(this.warpDir, WARP_IDENTITY_FILE))) await this.registerWarp(() => {
        if (this.diagnosisHalted) throw new Cancelled()
      })
      // While connected, the internet check is the one the connection itself makes, past the VPN.
      const api = this.api
      await check('internet', async () => (connected && api ? ((h) => (h.ok ? h.latency : undefined))(await this.probeDirect(api)) : directPing(8000)))
      await check('address', async () => {
        const v4 = await tcpPing(WARP_TEST_ADDRESS, 443, 5000, local).catch(() => undefined)
        if (v4 !== undefined || !local6) return v4
        const v6 = await tcpPing(WARP_TEST_ADDRESS6, 443, 5000, connected ? local6 : undefined)
        d.checks.find((c) => c.id === 'address')!.ipv6 = true
        return v6
      })
      if (d.checks.find((c) => c.id === 'internet')?.state === 'fail') throw new Error("Your own internet doesn't work right now, so WARP can't be tested")
      // HTTP/3 alongside the names: it only needs UDP to get through.
      const udp = check('udp', async () => {
        const w = await this.launchWarp('h3', await freePort(), { fresh: true, timeoutMs: WARP_TEST_UDP_MS })
        try {
          return (await quickPing(w.port)) !== undefined ? w.readyMs : undefined
        } finally {
          this.warpChildren.delete(w.child)
          await killProcess(w.child)
        }
      })
      // A hidden name, either way of hiding it: if one holds, Free WARP needs no clean name here.
      const hidden = check('hidden', async () => {
        const first = this.helloStyle
        for (const style of [first, first === 0 ? 1 : 0] as HelloStyle[]) {
          if (this.diagnosisHalted) return undefined
          const w = await this.launchWarp('h2-hidden', await freePort(), { fresh: true, style, peer: takeGateway(this.gatewaysUsed), timeoutMs: WARP_TEST_HIDDEN_MS, halt: () => this.diagnosisHalted }).catch(() => undefined)
          if (!w) continue
          try {
            if (sniVerdict((await this.holdTunnel(w)).map((x) => x.ok)) !== 'works' || w.stalled || this.diagnosisHalted) continue
            this.writeWarpState({ ...this.readWarpState(), helloStyle: style })
            return w.readyMs
          } finally {
            this.warpChildren.delete(w.child)
            await killProcess(w.child)
          }
        }
        return undefined
      })
      // The finder's quick check: each name that passes joins the list the tunnels work through.
      const screen = async () => {
        let i = 0
        const one = async () => {
          while (i < names.length && !this.diagnosisHalted && !enough() && !timeUp() && !hopeless()) {
            const name = names[i++]
            const always = own.includes(name) || MASQUE_SNIS.includes(name)
            if (always) d.names.push({ name, state: 'waiting' })
            // Over IPv6 any certificate will do: the list only has names Cloudflare serves.
            const [v4, v6] = await Promise.all([
              tlsScreen(WARP_TEST_ADDRESS, 443, name, SNI_SCREEN_MS, local),
              local6 ? tlsScreen(WARP_TEST_ADDRESS6, 443, name, SNI_SCREEN_MS, connected ? local6 : undefined, true) : undefined
            ])
            d.finder!.checked++
            if (v4 !== undefined || v6 !== undefined) {
              d.finder!.passed++
              if (!always) {
                passedWays.set(name, [...(v4 !== undefined ? (['h2'] as const) : []), ...(v6 !== undefined ? (['h2-ipv6'] as const) : [])])
                d.names.push({ name, state: 'waiting' })
              }
              // A check cut short by Stop has no verdict.
            } else if (!this.diagnosisHalted && !always) unanswered.push(name)
            emit()
          }
        }
        await Promise.all(Array.from({ length: gentle ? SNI_BACKGROUND_SCREEN : SNI_SCREEN_PARALLEL }, one))
        screening = false
      }
      // The finder stops once it has enough clean names; the network test goes through its whole list.
      // One Bridge started by itself also stops when a hidden name works: no clean one is needed then.
      const enough = () => find && (d.names.filter((n) => n.state === 'works').length >= SNI_FINDER_ENOUGH || (background && d.checks.some((c) => c.id === 'hidden' && c.state === 'ok')))
      const timeUp = () => find && Date.now() - d.startedAt > SNI_FINDER_MS
      /** While connected, names that all fail are not worth what the search costs the apps. */
      const hopeless = () => gentle && !d.names.some((n) => n.state === 'works') && d.names.filter((n) => n.state === 'cut' || n.state === 'no-tunnel').length >= SNI_HOPELESS_AFTER
      let next = 0
      const worker = async () => {
        while (!this.diagnosisHalted && !enough() && !timeUp() && !hopeless()) {
          if (next >= d.names.length) {
            if (!screening) return
            await new Promise((r) => setTimeout(r, 300))
            continue
          }
          const n = d.names[next++]
          n.state = 'running'
          emit()
          await this.testWarpName(n, emit, find ? SNI_FINDER_NAME_MS : WARP_TEST_NAME_MS, passedWays.get(n.name) ?? ways, tally)
          emit()
        }
      }
      await Promise.all([udp, hidden, ...(find ? [screen()] : []), ...Array.from({ length: gentle ? SNI_BACKGROUND_PARALLEL : find ? SNI_FINDER_PARALLEL : WARP_TEST_PARALLEL }, worker)])
      // Names left when the finder had enough clean ones were simply not needed; the ones left
      // when its time was up get their turn in the next run.
      if (hopeless()) {
        d.hopeless = true
        this.log('SNI finder: every name tried here was cut or did not connect, so Bridge leaves it for now')
      }
      if (enough() || timeUp() || d.hopeless) d.names = d.names.filter((n) => n.state !== 'waiting')
      if (this.diagnosisHalted) throw new Cancelled()
      save()
      const show = (n: WarpNameResult) => `${n.name} ${n.state}${n.ipv6 ? ' over IPv6' : ''}${n.state === 'cut' && n.cutAfterS !== undefined ? ` after ${n.cutAfterS} s` : ''}`
      this.log(
        `${find ? `SNI finder: ${d.finder!.passed} of ${names.length} passed the TLS check` : `Free WARP network test: ${d.checks.map((c) => `${c.id} ${c.state}`).join(', ')}`}${d.checks.length || find ? '; ' : ''}${d.names.map(show).join(', ')}${find ? `; HTTP/3 ${d.checks.find((c) => c.id === 'udp')?.state}, hidden name ${d.checks.find((c) => c.id === 'hidden')?.state}` : ''}. Server name now: ${d.current}`
      )
    } catch (e) {
      d.error = e instanceof Cancelled ? 'Stopped' : e instanceof Error ? e.message : String(e)
      // The finder keeps what it found before it was stopped.
      if (find) save()
      // Names the test didn't get to stay "waiting", shown as not tested.
      for (const n of d.names) if (n.state === 'running') n.state = 'waiting'
      for (const c of d.checks) if (c.state === 'waiting' || c.state === 'running') c.state = 'skipped'
    } finally {
      this.scanningWarp = false
      d.running = false
      d.finishedAt = Date.now()
      emit()
    }
    return this.lastDiagnosis!
  }

  /** One name, each way in turn until one carries it; otherwise what the way that got furthest did. */
  private async testWarpName(n: WarpNameResult, emit: () => void, connectMs: number, ways: SniWay[], tally: SniTally): Promise<void> {
    const left = new Set(ways)
    let best: WarpNameResult | undefined
    while (left.size && !this.diagnosisHalted) {
      // Asked again for each way: other names may have shown meanwhile which one gets through.
      const way = orderSniWays([...left], tally)[0]
      left.delete(way)
      const r: WarpNameResult = { name: n.name, state: 'running', ipv6: way === 'h2-ipv6' || undefined }
      const show = () => {
        Object.assign(n, { readyMs: undefined, probes: undefined, okProbes: undefined, cutAfterS: undefined, ...r })
        emit()
      }
      show()
      await this.testWarpNameOver(way, r, show, connectMs)
      if (this.diagnosisHalted) break
      tally[way][r.state === 'works' ? 'ok' : 'bad']++
      if (!best || r.state === 'works' || (r.state === 'cut' && best.state === 'no-tunnel')) best = r
      if (r.state === 'works') break
      for (const w of left) if (!orderSniWays(ways, tally).includes(w)) left.delete(w)
    }
    Object.assign(n, { readyMs: undefined, probes: undefined, okProbes: undefined, cutAfterS: undefined, ipv6: undefined }, this.diagnosisHalted && best?.state !== 'works' ? { state: 'waiting' } : best)
  }

  /** Keeps a test tunnel busy for half a minute with a small request every few seconds. */
  private async holdTunnel(w: WarpWinner, onAnswer?: (ok: boolean) => void): Promise<{ ok: boolean; atMs: number }[]> {
    const answers: { ok: boolean; atMs: number }[] = []
    const t0 = Date.now()
    // Aether connects a cut tunnel again by itself, which would make a cut name look clean: the first cut decides.
    while (Date.now() - t0 < WARP_TEST_PROBE_MS && !w.stalled && !this.diagnosisHalted) {
      const at = Date.now()
      const ok = (await quickPing(w.port, 5000)) !== undefined
      answers.push({ ok, atMs: Date.now() - t0 })
      onAnswer?.(ok)
      await this.testPause(Math.max(0, WARP_TEST_PROBE_EVERY_MS - (Date.now() - at)))
    }
    return answers
  }

  /** One name in a real tunnel: connects, then sends a small request every few seconds for half a minute. */
  private async testWarpNameOver(way: SniWay, n: WarpNameResult, emit: () => void, connectMs: number): Promise<void> {
    let w: WarpWinner
    try {
      w = await this.launchWarpApart(way, await freePort(), { fresh: true, quiet: true, timeoutMs: connectMs, sni: n.name, halt: () => this.diagnosisHalted })
    } catch {
      n.state = this.diagnosisHalted ? 'waiting' : 'no-tunnel'
      return
    }
    try {
      n.readyMs = w.readyMs
      n.probes = 0
      n.okProbes = 0
      const answers = await this.holdTunnel(w, (ok) => {
        n.probes!++
        if (ok) n.okProbes!++
        emit()
      })
      // Stopped halfway: no verdict on a name that hasn't had its half minute.
      if (this.diagnosisHalted) return void (n.state = 'waiting')
      n.state = w.stalled ? 'cut' : sniVerdict(answers.map((x) => x.ok))
      if (n.state === 'cut') n.cutAfterS = Math.round((answers.filter((x) => x.ok).pop()?.atMs ?? 0) / 1000)
    } finally {
      this.warpChildren.delete(w.child)
      await killProcess(w.child)
    }
  }

  /**
   * Runs the WARP attempts at the same time. The first that works wins, unless `prefer` is still
   * running: then it gets a little longer (Gool WARP_PREFER_WAIT_MS, HTTP/3 WARP_PREFER_H3_MS),
   * wins outright if it makes it, and the first one is used if it doesn't.
   */
  private raceWarp(attempts: { method: WarpMethod; port: number }[], prefer: WarpMethod | undefined, account: WarpAccount, stopped: () => boolean): Promise<WarpWinner> {
    return new Promise((resolve, reject) => {
      // With a foreign exit in mind, any method with two hops will do.
      const foreign = !!prefer && prefersForeignExit(prefer)
      const wanted = new Set(attempts.map((a) => a.method).filter((m) => !!prefer && (foreign ? prefersForeignExit(m) : FAST_WARP_METHODS.includes(m))))
      const errors: unknown[] = []
      let settled = 0
      let fallback: WarpWinner | undefined
      let wait: NodeJS.Timeout | undefined
      let done = false
      const finish = (w: WarpWinner) => {
        if (done) return
        done = true
        clearTimeout(wait)
        resolve(w)
      }
      for (const a of attempts) {
        // Plain HTTP/2 goes the usual way, through Aether's scan and its last gateway; the others that
        // use TCP keep off those addresses.
        const opts = { account, halt: () => done || stopped() }
        const launch = a.method === 'h2' ? this.launchWarp(a.method, a.port, opts) : this.launchWarpApart(a.method, a.port, opts)
        launch.then((w) => this.proven(w, opts.halt)).then(
          (w) => {
            settled++
            if (wanted.has(a.method)) return finish(w)
            if (fallback) return
            fallback = w
            if (!wanted.size) return finish(w)
            const gool = foreign
            const ms = gool ? WARP_PREFER_WAIT_MS : WARP_PREFER_H3_MS
            this.log(`Free WARP: ${warpLabel(a.method)} works; waiting up to ${ms / 1000} s for ${gool ? 'a way with two hops, which exits outside Iran' : 'HTTP/3 or WireGuard, the fastest'}`)
            this.progress(gool ? 'Found a way. Waiting a little longer for an exit outside Iran' : 'Found a way. Giving HTTP/3 and WireGuard, the fastest, a few seconds')
            wait = setTimeout(() => finish(w), ms)
          },
          (e) => {
            settled++
            wanted.delete(a.method)
            errors.push(e)
            if (fallback && !wanted.size) return finish(fallback)
            if (settled === attempts.length && !fallback && !done) {
              done = true
              reject(new AggregateError(errors))
            }
          }
        )
      }
    })
  }

  log(text: string, level: LogLine['level'] = 'info'): void {
    const line: LogLine = { time: Date.now(), level, text }
    this.logs.push(line)
    if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS)
    this.emit('log', line)
  }

  private setStatus(s: CoreStatus): void {
    this.status = s
    this.emit('status', s)
  }

  /** While connecting, tells the window what Bridge is doing now, so a long connect isn't a mystery. */
  /** `hops`: the tunnels being tried now, for the picture on the Dashboard. */
  private progress(text: string, hops = this.status.hops): void {
    if (this.status.state === 'starting') this.setStatus({ ...this.status, progress: text, hops })
  }

  /** Warned this session that an app got a censored DNS answer (see coreLine). */
  private censoredDnsWarned = false
  private censoredDnsFlushedAt = 0
  /** For the Direct internet ping (see probeDirect): the real adapter's IP in TUN modes, and the test sites' IPs. */
  private directSource?: string
  private directIps: Record<string, string> = {}

  private directTimeoutFlushedAt = 0

  /**
   * An address timed out on the direct network: the DNS relay stops offering it, and the DNS caches
   * are cleared so apps ask again and get another one (at most every so often, because clearing
   * them makes the next lookups slower).
   */
  private onDirectTimeout(ip: string): void {
    if (!this.dnsRelay?.markUnreachable(ip)) return
    if (Date.now() - this.directTimeoutFlushedAt < DIRECT_TIMEOUT_FLUSH_MS) return
    this.directTimeoutFlushedAt = Date.now()
    if (this.api) void clashPost(this.api, '/cache/dns/flush').catch(() => undefined)
    void flushDns()
  }

  /** Whether sing-box's line for each connection is shown in the log: only with the Debug log level (see coreLine). */
  private showConnections = false

  private coreLine = (line: string, isErr: boolean) => {
    const level: LogLine['level'] = /\b(ERROR|FATAL)\b/.test(line) ? 'error' : /\bWARN\b/.test(line) ? 'warn' : isErr ? 'warn' : 'info'
    // sing-box prints ANSI colors; strip them for the UI.
    const text = line.replace(/\x1b\[[0-9;]*m/g, '')
    // A line for every connection an app opens is most of the log and hides what matters. They are still
    // read here (the censored-DNS check below needs them), only not shown, unless the log level is Debug.
    if (this.showConnections || level !== 'info' || !/\b(inbound|outbound)( packet)? connection\b/.test(text)) this.log(text, level)
    const timedOut = text.match(DIRECT_TIMEOUT)?.[1]
    if (timedOut) this.onDirectTimeout(timedOut)
    // 10.10.34.x is Iran's block page. Bridge's own DNS never answers with it, so an app
    // connecting there took the answer from the ISP's DNS (Windows asks every adapter's DNS
    // server, and without Strict mode the ISP's reply can win). Such an app can't reach the
    // site even on VPN, because the address itself is wrong.
    if (/inbound connection (from \S+ )?to 10\.10\.34\.\d+:/.test(text)) {
      // Clearing Windows' DNS cache makes the app ask again, now through Bridge (at most once a minute).
      if (Date.now() - this.censoredDnsFlushedAt > 60_000) {
        this.censoredDnsFlushedAt = Date.now()
        void flushDns()
      }
      if (!this.censoredDnsWarned) {
        this.censoredDnsWarned = true
        this.log('An app got a censored DNS answer from your ISP (10.10.34.x) instead of Bridge, so a blocked site may not open even on VPN. Bridge cleared the DNS cache so it asks again; if it keeps happening, turn on Strict mode in Settings.', 'warn')
      }
    }
  }

  /**
   * `alternates` are other servers to keep ready in the same config, so switching to one of them
   * later (switchServer) needs no restart: every server but WARP, with the tested ones first (Xray
   * ones through one shared xray.exe). If sing-box refuses one of them, it starts without them.
   */
  async start(server: ServerProfile, settings: Settings, appRules: AppRule[], alternates: ServerProfile[] = []): Promise<void> {
    this.showConnections = settings.logLevel === 'debug'
    // A search of Bridge's own, or a test begun while connected, gives way; one the user started while
    // disconnected is theirs to stop.
    let waited = false
    if (this.scanningWarp && (this.ownSearch || this.testingWays || this.diagnosisState === 'running')) {
      this.stopWayTest()
      this.stopWarpDiagnosis()
      // Shown at once, or Connect would look as if it did nothing until the test has ended.
      const waiting = this.status.state === 'stopped' ? ++this.startGen : undefined
      if (waiting) this.setStatus({ state: 'starting', mode: settings.mode, serverId: server.id, connectingAt: Date.now(), progress: 'Stopping the test first' })
      const left = () => !!waiting && (this.status.state !== 'starting' || waiting !== this.startGen)
      await pauseUntil(TEST_END_MS, () => !this.scanningWarp || left())
      if (left()) return
      waited = !!waiting
    }
    if (this.scanningWarp) {
      const error = 'Bridge is still finding WARP configs; connect when it is done'
      if (waited) this.setStatus({ state: 'stopped', error })
      throw new Error(error)
    }
    if (!waited && this.status.state !== 'stopped') await this.stop()
    if (!existsSync(this.paths.singBox)) throw new Error(`sing-box not found at ${this.paths.singBox}`)
    this.setStatus({ state: 'starting', mode: settings.mode, serverId: server.id, connectingAt: Date.now(), progress: 'Checking your network' })
    this.settings = settings
    this.censoredDnsWarned = false
    this.openedWay = undefined
    this.autoConnected = undefined
    this.throughPort = undefined
    this.warpRelayed = undefined
    this.endEmergency()
    this.relayAuto = server.way?.hops.length === 1 && server.way.relay !== 'none' && !relayHop(server.way.relay)
    const gen = ++this.startGen
    // A way opened for an update uses the same programs and folders; it ends now.
    if (this.sideWay) await Promise.race([this.sideWay, new Promise((r) => setTimeout(r, 8000))])
    // How long each step took, written to the log once connected.
    const began = Date.now()
    const steps: string[] = []
    const timed = async <T>(name: string, p: Promise<T>): Promise<T> => {
      const at = Date.now()
      try {
        return await p
      } finally {
        steps.push(`${name} ${((Date.now() - at) / 1000).toFixed(1)} s`)
      }
    }
    try {
      const api: ClashApi = { port: await freePort(), secret: randomUUID() }
      const probePort = await freePort()
      // Direct traffic must resolve with the real network's DNS; read it before TUN takes over.
      const log = (text: string, level?: 'info' | 'warn') => this.log(text, level)
      const usesWarp = isWarp(server)
      const usesFirefox = isFirefox(server)
      const usesWay = isWay(server)
      // Server names resolve while the network is read: neither waits for the other.
      const pinning = Promise.all([usesWarp || usesFirefox || usesWay ? Promise.resolve(server) : this.pinServer(server), this.pinAlternates(alternates)])
      pinning.catch(() => undefined)
      // Per-App hands only the chosen apps to Bridge through its driver when that is installed,
      // and falls back to the VPN adapter (which every app's traffic passes) when it isn't.
      const driverInstalled = settings.mode === 'per-app' && !!this.paths.perApp && (await perAppDriverReady(this.paths.perApp))
      const routeProblem = driverInstalled ? await perAppRouteProblem(this.paths.perApp!) : undefined
      const redirect = driverInstalled && !routeProblem
      if (settings.mode === 'per-app' && !driverInstalled && !LINUX) {
        this.log('The Per-App driver is not installed, so Per-App uses the VPN adapter; connecting and disconnecting can interrupt apps that are not on the VPN, such as games. Install it from the Apps page.', 'warn')
      }
      if (routeProblem) {
        this.log(`The Per-App driver can't work on this connection: ${routeProblem}. Per-App uses the VPN adapter this time, so connecting and disconnecting can interrupt apps that are not on the VPN. Turning off another VPN, or restarting Windows after installing the driver, may help.`, 'warn')
      }
      const tun = usesTun(settings.mode) && !redirect
      const tunHelper = LINUX && tun ? await this.paths.tunHelper?.() : undefined
      if (LINUX && tun && !tunHelper) throw new Error('Full VPN and Per-App need your permission once. Press Connect again and allow it.')
      // Both need Bridge's own clean DNS: TUN answers every app's lookups, and so does Per-App (see pointDnsHere).
      const ownDns = tun || redirect
      // The tunnels of a way open on local ports and need nothing of what is read below, which takes about 2 s.
      const ways = usesWay ? timed('tunnels', isEmergency(server) ? this.viaEmergency(server, gen) : isAutoFree(server) ? this.viaAutoFree(server, gen) : this.viaWay(server, gen)) : undefined
      ways?.catch(() => undefined)
      // One of the user's own configs, set to go through a free way (its own choice first, else Settings.through): that way opens first.
      const throughKind = !usesWarp && !usesFirefox && !usesWay ? throughOf(server, settings) : undefined
      this.throughFor = throughKind ?? ''
      const throughOpen = throughKind ? timed('free way first', this.openThrough(throughKind, gen)) : undefined
      throughOpen?.catch(() => undefined)
      const ownServer = throughOpen
        ? Promise.all([throughOpen, pinning]).then(([w, [m]]) => {
            this.throughPort = w.port
            this.openedWay = { hops: [...w.hops, { kind: 'server', serverId: server.id }], failed: [] }
            const via = w.hops.map((h) => this.hopName(h)).join(' → ') || wayNames(w.hops)
            this.log(`${server.name} connects through ${via} (local SOCKS ${w.port})`)
            this.progress(`Connecting your config through ${via}`, this.openedWay.hops)
            return m
          })
        : undefined
      const net: Awaited<ReturnType<typeof networkInfo>> = ownDns ? await timed('network', networkInfo()) : { dnsServers: [], otherTunnels: [], defaultRoutes: [], bindPhysical: false }
      if (tun && net.defaultRoutes.length) this.log(`Default routes before connecting: ${net.defaultRoutes.join(', ')}`)
      const [localDns, main, alternatesPinned] = await Promise.all([
        ownDns ? timed('DNS check', pickDirectDns(net.dnsServers, log)) : Promise.resolve(undefined),
        usesWarp ? timed('WARP', this.viaWarp(server, gen)) : usesFirefox ? timed('Firefox VPN', this.viaFirefox(server, gen)) : (ways ?? ownServer ?? pinning.then(([m]) => m)),
        timed('server addresses', pinning.then(([, a]) => a))
      ])
      this.checkCancelled(gen)
      // In TUN modes Xray goes straight out of the real adapter instead of looping through TUN.
      const { server: pinned, alternates: ready } = await timed('Xray', this.viaXray(main, alternatesPinned, tun ? net.interfaceAlias : undefined))
      this.checkCancelled(gen)
      // Free WARP gets spare ports in the config, so it can move to another tunnel without
      // reconnecting (see WarpSlots). Nothing listens there until it does.
      const wonWarp = usesWarp ? this.wonWarp : undefined
      const sparePorts = wonWarp?.swappable ? await Promise.all(Array.from({ length: WARP_EXTRA_SLOTS }, freePort)) : []
      const spares = sparePorts.map((port, i) => ({ ...pinned, id: `${pinned.id}${WARP_SPARE}${i + 1}`, name: `${pinned.name} (spare ${i + 1})`, outbound: socksOutbound(port) }))
      const dohDirect = localDns?.type === 'https' ? (localDns.working ?? [localDns.server]) : []
      if (dohDirect.length) this.log(`Direct apps resolve names with DNS-over-HTTPS ${dohDirect.join(', ')}`)
      else if (ownDns) {
        // The check before connecting is one try of a few seconds, and on some networks in Iran it
        // fails now and then. The network's own DNS would then answer blocked sites (Discord) with
        // the block page, so Bridge's clean DNS asks through the VPN instead.
        this.log(`DNS-over-HTTPS did not answer directly on this network, so Bridge's DNS asks it through the VPN${localDns ? ` (your network's DNS ${localDns.server} only as a last resort)` : ''}`, 'warn')
      }
      if (ownDns) {
        // Answers every app's lookups, so one stalled connection can't hold them all up (see dnsrelay.ts).
        this.dnsRelay = new DnsRelay({
          servers: (dohDirect.length ? dohDirect : DOH_SERVERS).map((host) => ({ host })),
          directDown: !dohDirect.length,
          plainDns: localDns?.type === 'udp' ? localDns.server : undefined,
          localAddress: adapterIpv4(net.interfaceAlias),
          proxyPort: () => this.probePort,
          log
        })
      }
      const dnsRelayPort = await this.dnsRelay?.start()
      this.realAdapter = tun ? net.interfaceAlias : undefined
      if (tun && settings.strictRoute && localDns?.type !== 'https') this.log('DNS-over-HTTPS is not reachable on this network, so Strict mode stays off for this connection', 'warn')
      // With other tunnels up, pin Bridge's own traffic to the real adapter so it never
      // leaves through (or fights with) another tool's tunnel.
      const defaultInterface = net.bindPhysical ? net.interfaceAlias : undefined
      if (net.otherTunnels.length) this.log(`Other tunnels are active: ${net.otherTunnels.join(', ')}. They may conflict with Bridge.`, 'warn')
      if (defaultInterface) this.log(`Bridge traffic is bound to "${defaultInterface}" to stay out of other tunnels`)
      // With the Per-App driver, apps set to "Other VPN" are simply left alone, so they keep the other tool's route.
      if (tun && net.otherInterface) this.log(`Apps set to "Other VPN" go through "${net.otherInterface}"`)
      else if (tun && appRules.some((r) => r.enabled && r.action === 'other')) this.log('No other VPN adapter found; apps set to "Other VPN" go direct', 'warn')
      const noIpv6 = tun && !hasInternetIpv6(net.interfaceAlias)
      if (noIpv6) this.log('This network has no IPv6, so the VPN adapter is IPv4 only')
      else if (tun) this.log(`"${net.interfaceAlias ?? 'A network adapter'}" has IPv6, so the VPN adapter keeps IPv6 too`)
      // One inbound per app on the VPN, plus spares, so apps added while connected get their own too.
      const slots = redirect ? Math.max(APP_SLOTS_MIN, appSlots(appRules, Infinity).length + APP_SLOTS_SPARE) : 0
      const redirectTo: PerAppOptions | undefined = redirect
        ? {
            ports: await Promise.all(Array.from({ length: slots }, () => freePort())),
            blockPort: await freePort(),
            sitesPort: await freePort(),
            user: randomUUID().slice(0, 8),
            password: randomUUID(),
            rules: appRules,
            exclude: this.ownPrograms()
          }
        : undefined
      // Pointing Windows' DNS at Bridge only helps with clean answers (the DNS relay, which asks by
      // address only, so Bridge's own lookups through Windows don't loop back). It can only be port 53.
      const cleanDns = !!dnsRelayPort
      const dnsAddress = redirect && cleanDns ? await freeDnsAddress() : undefined
      const dnsListen = dnsAddress ? { address: dnsAddress, port: 53 } : undefined
      if (redirect && !cleanDns) this.log("Bridge's DNS did not start, so apps on the VPN keep your normal DNS; blocked sites (such as Discord) may not open in them", 'warn')
      else if (redirect && !dnsListen) {
        const owners = await dnsPortOwners().catch(() => '')
        this.log(`Port 53 is in use by another program${owners ? ` (${owners})` : ''}, so apps on the VPN keep your normal DNS; blocked sites (such as Discord) may not open in them. Close that program or turn off its DNS, then reconnect.`, 'warn')
      } else if (dnsAddress && dnsAddress !== '127.0.0.1') this.log(`127.0.0.1:53 is taken, so Bridge answers Windows' DNS on ${dnsAddress}`)
      const lanListen = settings.lanShare ? (this.paths.lanListen ?? '0.0.0.0') : undefined
      // Taken by another program, it would keep sing-box, and so the whole connection, from starting.
      const lanFree = !!lanListen && (await portIsFree(lanPort(settings), lanListen))
      if (lanListen && !lanFree) this.log(`Sharing with other devices is off for now: port ${lanPort(settings)} is in use by another program. Choose another port under Settings, Local proxy.`, 'warn')
      const configWith = (others: ServerProfile[]) =>
        buildConfig({
          lanListen: lanFree ? lanListen : undefined,
          noIpv6,
          server: pinned,
          settings,
          appRules,
          clashApi: api,
          rulesDir: existsSync(join(this.paths.rulesDir, 'geosite-ir.srs')) ? this.paths.rulesDir : undefined,
          cacheFile: join(this.paths.dataDir, 'cache.db'),
          appRulesDir: this.appRulesDir,
          localDns,
          dnsRelayPort,
          // xray.exe's traffic (a safety net; it is bound to the real adapter) and aether.exe's
          // (which can't be bound on Windows, so it does reach TUN) must not loop back into the VPN.
          // bridge-hello.exe finds its own way past TUN (see dial in native/hello). aether.exe always: the network test and SNI finder run it while connected to any server.
          bypassProcesses: [...(this.xrayChild && this.paths.xray ? [this.paths.xray] : []), ...[this.paths.aether, this.paths.hello, ...(usesWarp || usesWay || throughKind || usesFirefox ? [this.paths.fox] : []), ...(usesWay || this.warpRelayed || throughKind ? [this.paths.psiphon, this.paths.free, this.own.googleExe, this.paths.tor, this.paths.lantern, this.paths.proton, ...(this.paths.tor ? [join(dirname(this.paths.tor), exeName('lyrebird'))] : [])] : [])].flatMap((p) => p ?? [])],
          dnsProcess: usesWay ? this.own.dnsExe : undefined,
          ownDirect: LINUX && tun ? { program: process.execPath, addresses: [adapterIpv4(net.interfaceAlias), internetIpv6(net.interfaceAlias)].filter((a): a is string => !!a) } : undefined,
          defaultInterface,
          otherInterface: tun ? net.otherInterface : undefined,
          probePort,
          alternates: [...others, ...spares],
          throughPort: this.throughPort,
          redirect: redirectTo,
          dnsListen,
          sites: siteDomains(this.sites)
        })
      const configFile = join(this.paths.dataDir, 'config.json')
      writeFileSync(configFile, JSON.stringify(configWith(ready), null, 2))
      const noQuic = await carriesTcpOnly(pinned)
      if (redirectTo) redirectTo.noQuic = noQuic
      if (noQuic) this.log(`${server.name} carries TCP only, so apps are told at once that QUIC does not pass; calls and games over UDP don't work through it`)
      this.log(`Starting sing-box: ${server.name} (${settings.mode})`)
      this.progress(tun ? 'Starting the VPN adapter' : 'Starting the VPN')

      // Every other server is kept ready, tested or not; if sing-box refuses one of them, it starts
      // with this server alone, and switching to another then reconnects.
      let kept = ready
      let child: ChildProcess
      try {
        child = await timed('sing-box', launch(this.paths.singBox, configFile, this.paths.dataDir, api, this.coreLine, tunHelper))
      } catch (e) {
        // Cancelled meanwhile: stop() is why sing-box went away, so don't start it again.
        this.checkCancelled(gen)
        if (!ready.length || e instanceof Cancelled) throw e
        this.log(`sing-box did not start with the other servers ready (${e instanceof Error ? e.message : e}); starting with this one only, so switching servers will reconnect`, 'warn')
        kept = []
        writeFileSync(configFile, JSON.stringify(configWith([]), null, 2))
        child = await timed('sing-box again', launch(this.paths.singBox, configFile, this.paths.dataDir, api, this.coreLine, tunHelper))
      }
      // Disconnected while sing-box was starting: stop() couldn't see this process yet.
      if (this.status.state !== 'starting' || gen !== this.startGen) {
        await killProcess(child)
        if (tun) await flushDns()
        throw new Cancelled()
      }
      this.child = child
      this.api = api
      this.probePort = probePort
      this.tunUp = tun
      this.selectable = new Set(kept.length ? [server.id, ...kept.map((s) => s.id)] : [])
      if (kept.length || spares.length) {
        // sing-box puts the selector back on the server it was last switched to (it keeps that in its
        // cache file) instead of the one asked for: a user who picked Free WARP stayed on a public config.
        await clashPut(api, '/proxies/proxy', { name: serverTag(server.id) })
        if (kept.length) this.log(`${kept.length} more server(s) ready; switching to them needs no reconnect`)
      }
      // Always said, not only when it is on: sing-box also remembers the mode it was in last.
      await this.setQuic(api, !noQuic)
      this.warpSlots = spares.length && wonWarp ? { tags: [serverTag(server.id), ...spares.map((s) => serverTag(s.id))], ports: [wonWarp.port, ...sparePorts], active: 0 } : undefined
      this.warpOptions = usesWarp ? server.warp : undefined
      this.child.once('exit', (code) => this.onUnexpectedExit(code))
      // Apps opened before connecting may have Iran's fake answer (10.10.34.x) for blocked
      // sites in Windows' DNS cache; drop it so they ask again through Bridge's clean DNS.
      if (tun) await flushDns()
      if (redirectTo) {
        this.watchdog = startWatchdog(process.pid)
        // Pointing Windows' DNS at Bridge and starting the driver don't depend on each other.
        if (dnsListen) this.dnsPointed = true
        const pointing = dnsListen
          ? timed('Windows DNS', pointDnsHere(dnsListen.address, net.dnsServers)).catch((e) => this.log(`Could not point Windows DNS at Bridge: ${e instanceof Error ? e.message : e}`, 'warn'))
          : Promise.resolve()
        this.progress('Starting the Per-App driver')
        this.redirect = redirectTo
        this.slotPaths = appSlots(appRules, redirectTo.ports.length).map((a) => a.path)
        const [, run] = await Promise.all([pointing, timed('Per-App driver', startPerApp(this.paths.perApp!, this.perAppConfig, redirectTo, log))])
        this.perAppRun = run
        this.checkCancelled(gen)
        this.log(`Per-App: ${appRules.filter((r) => r.enabled && r.action === 'proxy').length} app(s) go through the VPN; nothing else on this PC was changed`)
        if (this.sites.length && !dnsListen) this.log("Sites on the VPN need Bridge's DNS, which did not start; they keep your normal route", 'warn')
        else if (this.sites.length) this.log(`Per-App: ${this.sites.length} site(s) go through the VPN from every app: ${this.sites.join(', ')}`)
      }

      if (settings.mode === 'system-proxy' && this.paths.manageSystemProxy !== false) {
        await setSystemProxy(settings.mixedPort)
        this.proxyPort = settings.mixedPort
      }
      const lan = lanFree ? { addresses: lanAddresses(net.otherTunnels), port: lanPort(settings) } : undefined
      if (lan) {
        this.log(`Sharing with other devices on this network: ${lan.addresses.length ? lan.addresses.map((a) => `${a}:${lan.port}`).join(', ') : `port ${lan.port}, but this computer has no address on a local network now`} (HTTP and SOCKS5${settings.lanPassword ? ', with a password' : ''})`)
        // Not awaited: it takes a moment and only other devices wait for it.
        if (this.paths.manageSystemProxy !== false) void allowLan(this.paths.singBox).then((ok) => ok || this.log('Windows Firewall may stop other devices: allow sing-box if Windows asks, or restart Bridge as administrator', 'warn'))
      }
      // Cancelled during the last steps: don't report it connected.
      this.checkCancelled(gen)
      this.resetStats()
      // Only root may add routes on Linux, so sing-box carries those apps the whole way there.
      this.handoffIf = tun && !LINUX ? net.otherInterface : undefined
      this.directSource = tun ? adapterIpv4(net.interfaceAlias) : undefined
      this.directIps = {}
      this.statsTimer = setInterval(() => void this.pollStats(), 1000)
      this.setStatus({
        state: 'running',
        mode: settings.mode,
        serverId: server.id,
        startedAt: Date.now(),
        // Kept, so the window learns how long connecting took (and says so the next time).
        connectingAt: this.status.connectingAt,
        otherTunnels: net.otherTunnels.length ? net.otherTunnels : undefined,
        proxyPort: settings.mixedPort,
        lan,
        warp: usesWarp || undefined,
        warpFirefox: usesWarp ? this.wonWarp?.firefox : undefined,
        firefoxPsiphon: usesFirefox ? this.foxPsiphon : undefined,
        ...(usesWay || this.warpRelayed ? this.wayStatus() : {}),
        emergency: this.emergency ? this.status.emergency : undefined
      })
      this.log(`Connected in ${((Date.now() - began) / 1000).toFixed(1)} s (${steps.join(', ')})`)
      void this.checkHealth()
      this.healthTimer = setInterval(() => void this.checkHealth(), HEALTH_INTERVAL_MS)
      if (usesWarp && !server.warp?.shared) void this.replaceStarterAccount().then(() => this.addWireguardAccount()).catch((e) => this.log(`Free WARP: ${e instanceof Error ? e.message : e}`, 'warn'))
      // The spare tunnel shows first whether a hidden name works here; new clean ones may not be needed.
      if (this.warpSlots) this.planSpare(SPARE_AFTER_MS)
      else if (usesWarp) void this.keepSniReserve()
      if (usesFirefox) this.pingFirefoxSoon(gen)
    } catch (e) {
      // A step that failed after a cancel (stop() killed what it waited for) counts as cancelled,
      // so it neither shows an error nor cleans up what a newer connect has started meanwhile.
      if (e instanceof Cancelled || gen !== this.startGen || this.status.state !== 'starting') {
        // Disconnected while connecting: stop() already cleaned up and reported it. If a newer
        // start() is running, everything that is up now belongs to it, so touch nothing.
        if (gen === this.startGen && this.status.state !== 'starting') {
          await this.cleanup()
          this.setStatus({ state: 'stopped' })
        }
        return
      }
      await this.cleanup()
      const msg = e instanceof Error ? e.message : String(e)
      this.log(msg, 'error')
      this.setStatus({ state: 'stopped', error: msg })
      // No way through at all: look for server names that get through (see findWarpNamesAfterFailure).
      if (msg.startsWith(WARP_NO_WAY)) this.emit('warpFailed')
      throw e
    }
  }

  /**
   * The test's connections really must take the VPN adapter and leave through the VPN, or the
   * number would be about something else. They show in sing-box's list by their source port.
   */
  private async speedTestRoute(): Promise<string | undefined> {
    const api = this.api
    if (!api) return 'Disconnected during the test'
    const snap = await clashGet<{ connections: ClashConnection[] | null }>(api, '/connections')
    const ours = (snap.connections || []).filter((c) => {
      const port = Number(c.metadata.sourcePort)
      return port >= SPEED_TEST_PORTS.first && port <= SPEED_TEST_PORTS.last
    })
    if (!ours.length) return 'The test did not go through the VPN adapter, so another tool may be routing this traffic'
    return ours.every((c) => c.chains?.includes('proxy')) ? undefined : 'The test did not leave through the VPN server'
  }

  /** Measures the running server: first the way apps reach it (TUN modes), then skipping the adapter. */
  async speedTest(server: ServerProfile, onProgress: (path: SpeedPath, phase: 'download' | 'upload', mbps: number) => void, signal: AbortSignal): Promise<SpeedTestResult> {
    const settings = this.settings
    const probePort = this.probePort
    if (this.status.state !== 'running' || !settings || !probePort) throw new Error('Connect first, then run the speed test')
    const result: SpeedTestResult = { core: { usedBytes: 0 }, serverName: server.name, mode: settings.mode, tunStack: settings.tunStack, tunMtu: settings.tunMtu, at: Date.now() }
    if (this.tunUp) {
      const findAddress = async (host: string) => (await this.resolver.resolve(host))?.ip
      result.adapter = await runPath(adapterDialer(findAddress), (phase, mbps) => onProgress('adapter', phase, mbps), () => this.speedTestRoute().catch(() => undefined), signal)
      this.log(`Speed test through the VPN adapter (stack ${settings.tunStack}, MTU ${settings.tunMtu || 'auto'}): ${speedLine(result.adapter)}`)
    }
    result.core = await runPath(socksDialer(probePort), (phase, mbps) => onProgress('core', phase, mbps), undefined, signal)
    this.log(`Speed test skipping the adapter: ${speedLine(result.core)}`)
    return result
  }

  /** Finds the largest packet the network carries, toward the VPN server if it answers ping. */
  async findMtu(server?: ServerProfile): Promise<MtuResult> {
    const ip = server && !isWarp(server) ? (await this.resolver.resolve(server.server).catch(() => undefined))?.ip : undefined
    const running = this.status.state === 'running' && this.tunUp
    const result = await findPathMtu(ip ? [ip, ...MTU_TARGETS] : MTU_TARGETS, running ? (LINUX ? this.realAdapter : this.directSource) : undefined)
    this.log(`Largest packet on this network: ${result.pathMtu} bytes (tested against ${result.target === ip ? 'the VPN server' : result.target})`)
    return result
  }

  /** Runs a real request through one outbound ("proxy" = VPN server, "direct" = normal internet). */
  private async probe(api: ClashApi, outbound: string, testUrl: string): Promise<HealthCheck> {
    const checkedAt = Date.now()
    try {
      const r = await clashGet<{ delay: number }>(api, `/proxies/${outbound}/delay?timeout=5000&url=${encodeURIComponent(testUrl)}`, 7000)
      return { ok: true, latency: r.delay, checkedAt }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      // The request's own address has "timeout" in it, so only the answer is looked at.
      return { ok: false, error: /timed? ?out|aborted|HTTP (504|408)/i.test(msg.replace(/timeout=\d+/, '')) ? 'No response (timeout)' : msg.replace(/^Clash API [^:]+: /, ''), checkedAt }
    }
  }

  /**
   * Direct internet is checked against several Iranian sites at once and the fastest answer
   * counts: from Iran, foreign test URLs (gstatic) often fail or crawl without a VPN, which
   * made the check look broken while the connection was fine.
   */
  private async probeDirect(api: ClashApi): Promise<HealthCheck> {
    const checkedAt = Date.now()
    const times = await Promise.all(
      DIRECT_TEST_HOSTS.map(async (host) => {
        try {
          // Not Windows' DNS alone: a FakeIP answer (198.18.x) or Iran's block page (10.10.34.x) isn't the site.
          const found = this.directIps[host] ?? (await this.resolver.resolve(host))?.ip
          if (!found) throw new Error('no address')
          const ip = (this.directIps[host] = found)
          // The first connection can include waking the adapter or the router; take the faster of two.
          const first = await connectTime(ip, 443, this.directSource)
          return Math.min(first, await connectTime(ip, 443, this.directSource).catch(() => first))
        } catch {
          delete this.directIps[host]
          return undefined
        }
      })
    )
    const best = times.filter((t): t is number => t !== undefined).sort((a, b) => a - b)[0]
    if (best !== undefined) return { ok: true, latency: best, checkedAt }
    // No plain connection worked (e.g. the adapter's address changed): fall back to a web request through sing-box.
    const checks = await Promise.all(DIRECT_TEST_URLS.map((url) => this.probe(api, 'direct', url)))
    const ok = checks.filter((c) => c.ok).sort((a, b) => a.latency! - b.latency!)
    return ok[0] ?? checks[0]
  }

  /** Checks the VPN server and the normal internet, and reports the result in status.health. */
  async checkHealth(): Promise<void> {
    const api = this.api
    if (!api || this.status.state !== 'running' || this.checkingHealth) return
    this.checkingHealth = true
    try {
      await this.checkHealthOnce(api)
    } finally {
      this.checkingHealth = false
    }
  }

  private checkingHealth = false
  private missedChecks = 0

  private async checkHealthOnce(api: ClashApi): Promise<void> {
    const testUrl = this.settings?.testUrl || 'https://www.gstatic.com/generate_204'
    // The server every second; the direct line (several Iranian sites) every few seconds is plenty.
    const last = this.status.health?.internet
    const direct = !last || Date.now() - last.checkedAt >= DIRECT_CHECK_EVERY_MS || !last.ok
    const [server, internet] = await Promise.all([this.probe(api, 'proxy', testUrl), direct ? this.probeDirect(api) : Promise.resolve(last)])
    if (this.api !== api || this.status.state !== 'running') return
    const prev = this.status.health?.server
    // One lost check is often the test site, not the tunnel: the page shows "not responding" only after three in a row.
    this.missedChecks = server.ok ? 0 : this.missedChecks + 1
    const shown = !server.ok && prev?.ok && this.missedChecks < 3 ? prev : server
    if (prev && prev.ok !== shown.ok) {
      this.log(shown.ok ? `VPN server is responding again (${shown.latency} ms)` : `VPN server is not responding: ${shown.error}`, shown.ok ? 'info' : 'warn')
    }
    this.setStatus({ ...this.status, health: { server: shown, internet } })
    if (server.ok) for (const t of this.steady) t.heard()
    if (this.emergency) {
      if (server.ok) this.failingSince = undefined
      else {
        this.failingSince ??= Date.now()
        void this.emergencyFailing()
      }
    }
    if (!this.wonWarp) return
    if (server.ok) {
      this.failingSince = undefined
      void this.rememberWarpWay()
    } else {
      this.failingSince ??= Date.now()
      void this.tunnelFailing()
    }
  }

  /**
   * A health check through Free WARP got no answer. That can be the test site, so the tunnel is asked
   * once more by itself; if it is silent too, apps move to the spare, or one is opened at once.
   */
  private async tunnelFailing(): Promise<void> {
    const won = this.wonWarp
    if (!won || this.swappingWarp) return
    const sure = Date.now() - (this.failingSince ?? Date.now()) >= SPARE_AFTER_FAILING_MS
    if (!sure && (await quickPing(won.port, 2500)) !== undefined) return
    if (this.wonWarp !== won || this.status.state !== 'running' || this.failingSince === undefined) return
    // Apps come first: Bridge's own search for names leaves the line to the tunnels they need.
    if (this.scanningWarp && this.ownSearch) {
      this.log('SNI finder: stopped, because the tunnel in use is not answering')
      this.stopWarpDiagnosis()
    }
    const spare = this.spareWarp
    if (await this.moveToSpare('the tunnel stopped answering')) return
    // Both silent while the line itself works: they were cut together, so the spare is no use either.
    if (spare && this.spareWarp === spare && this.wonWarp === won && !this.swappingWarp && this.status.health?.internet?.ok) this.dropSpare("it doesn't answer either")
    if (this.wonWarp === won && !this.spareWarp && this.warpSlots && this.warpSlots.spare === undefined) this.planSpare(0)
  }

  private get appRulesDir(): string {
    return join(this.paths.dataDir, 'app-rules')
  }

  /**
   * Applies app rule changes to the running core without restarting it: sing-box
   * reloads the rule-set files on its own. Open connections of the affected apps
   * are then closed so those apps reconnect through their new route; nothing else
   * on the system is interrupted.
   */
  async updateAppRules(rules: AppRule[], affectedPaths: string[]): Promise<boolean> {
    writeAppRuleSets(this.appRulesDir, rules)
    // bridge-perapp.exe reads its rules when it starts; restarting it only interrupts the apps it redirects.
    if (this.redirect && this.status.state === 'running') {
      // More apps on the VPN than inbounds: the caller reconnects, which makes enough of them.
      if (appSlots(rules, Infinity).length > this.redirect.ports.length) return true
      const log = (text: string, level?: 'info' | 'warn') => this.log(text, level)
      await this.perAppRun?.stop()
      this.perAppRun = undefined
      await startPerApp(this.paths.perApp!, this.perAppConfig, { ...this.redirect, rules }, log).then(
        (run) => {
          this.perAppRun = run
          this.slotPaths = appSlots(rules, this.redirect?.ports.length ?? 1).map((a) => a.path)
          this.log('App list applied to the Per-App driver')
        },
        (e) => this.log(`Per-App: could not apply the app list: ${e instanceof Error ? e.message : e}`, 'error')
      )
      return false
    }
    const api = this.api
    if (this.status.state !== 'running' || !api || !affectedPaths.length) return false
    await new Promise((r) => setTimeout(r, RULE_RELOAD_DELAY_MS))
    // Same matching as the rules themselves (version folders match any version).
    const affected = affectedPaths.map((p) => new RegExp(processPathRegex(p).replace('(?i)', ''), 'i'))
    try {
      const snap = await clashGet<{ connections: ClashConnection[] | null }>(api, '/connections')
      const targets = (snap.connections || []).filter((c) => affected.some((re) => re.test(c.metadata.processPath || '')))
      await Promise.all(targets.map((c) => clashDelete(api, `/connections/${encodeURIComponent(c.id)}`)))
      if (targets.length) this.log(`App rules updated, reconnecting ${targets.length} connection(s)`)
    } catch (e) {
      this.log(`Could not reset app connections: ${e instanceof Error ? e.message : e}`, 'warn')
    }
    return false
  }

  /**
   * Sets the sites on the VPN. While connected in Per-App mode they apply at once: sing-box reloads
   * the rule-set file, and Windows forgets the addresses it had for them, so apps look them up
   * again (a browser with its own cache may need its tab reopened).
   */
  async setSites(sites: string[]): Promise<void> {
    const before = this.sites.join(',')
    this.sites = sites
    writeSiteRuleSet(this.appRulesDir, siteDomains(sites))
    if (before === sites.join(',') || this.status.state !== 'running' || this.status.mode !== 'per-app') return
    await new Promise((r) => setTimeout(r, RULE_RELOAD_DELAY_MS))
    await flushDns()
    this.log(sites.length ? `Sites on the VPN: ${sites.join(', ')}` : 'No sites on the VPN')
  }

  /** Bridge's own programs, which the Per-App driver must never hand back to Bridge. */
  private ownPrograms(): string[] {
    return [process.execPath, this.paths.singBox, this.paths.xray, this.paths.aether, this.paths.psiphon, this.paths.perApp, this.paths.hello, this.paths.free, this.paths.tor, this.paths.lantern, this.paths.proton, this.paths.tor && join(dirname(this.paths.tor), exeName('lyrebird'))].filter((p): p is string => !!p)
  }

  /** The rules bridge-perapp.exe reads. */
  private get perAppConfig(): string {
    return join(this.paths.dataDir, 'perapp.json')
  }

  /**
   * Resolves the alternates' server names the same careful way as the server in use (never
   * through the VPN itself). Servers that don't resolve within a few seconds are left out.
   */
  private async pinAlternates(servers: ServerProfile[]): Promise<ServerProfile[]> {
    if (!servers.length) return []
    const deadline = new Promise<undefined>((r) => setTimeout(() => r(undefined), 4000))
    const pinned = await Promise.all(servers.map((s) => Promise.race([this.pinServer(s, true).catch(() => undefined), deadline])))
    const address = (s: ServerProfile) => (s.engine === 'xray' ? xrayServer(s.xray as XrayOutbound).host : s.outbound.server)
    return pinned.filter((s): s is ServerProfile => !!s && typeof address(s) === 'string' && isIP(address(s) as string) !== 0)
  }

  /** Whether switchServer can move to this server without a restart. */
  canSwitchTo(id: string): boolean {
    return this.status.state === 'running' && this.selectable.has(id)
  }

  /**
   * Moves the VPN to another server that is already in the running config, like v2rayN does:
   * no restart, the adapter and every Direct connection stay as they are. Returns false when the
   * server isn't in the config, and the caller reconnects instead.
   */
  async switchServer(server: ServerProfile): Promise<boolean> {
    const api = this.api
    if (!api || !this.canSwitchTo(server.id)) return false
    if (this.status.serverId === server.id) return true
    // What this config goes through differs from what the running connection opened: connecting again opens the right one.
    if (this.settings && (throughOf(server, this.settings) ?? '') !== this.throughFor) return false
    await clashPut(api, '/proxies/proxy', { name: serverTag(server.id) })
    // A server kept ready may not work right now (its address changed, or it went down): then
    // connecting to it from scratch is the honest answer, instead of a VPN that silently carries nothing.
    const testUrl = this.settings?.testUrl || 'https://www.gstatic.com/generate_204'
    let check = await this.probe(api, serverTag(server.id), testUrl)
    if (!check.ok) check = await this.probe(api, serverTag(server.id), testUrl)
    if (this.api !== api || this.status.state !== 'running') return false
    if (!check.ok) {
      this.log(`${server.name} did not answer through the running connection (${check.error}), so Bridge connects to it again from the start`, 'warn')
      return false
    }
    this.wonWarp = undefined
    this.warpSlots = undefined
    clearTimeout(this.spareTimer)
    const spare = this.spareWarp
    this.spareWarp = undefined
    if (spare) {
      this.warpChildren.delete(spare.child)
      void killProcess(spare.child)
    }
    this.leaveFirefox()
    this.log(`Switched to ${server.name} without reconnecting (${check.latency} ms)`)
    await this.setQuic(api, !(await carriesTcpOnly(server)))
    // The servers kept ready are never Free WARP.
    this.setStatus({ ...this.status, serverId: server.id, health: undefined, exit: undefined, switchedAt: Date.now(), warp: undefined, warpFirefox: undefined, firefoxPsiphon: undefined, hops: undefined, relaysFailed: undefined })
    void this.checkHealth()
    return true
  }

  /** Lets QUIC reach the server in use, or has it refused at once when that carries TCP only. */
  private async setQuic(api: ClashApi, passes: boolean): Promise<void> {
    if (this.redirect) this.redirect.noQuic = !passes
    this.perAppRun?.setQuic(passes)
    await clashPatch(api, '/configs', { mode: passes ? NORMAL_MODE : TCP_ONLY_MODE }).catch((e) => this.log(`Could not tell sing-box whether QUIC passes: ${e instanceof Error ? e.message : e}`, 'warn'))
  }

  async stop(): Promise<void> {
    if (this.status.state === 'stopped') return
    this.setStatus({ ...this.status, state: 'stopping' })
    await this.cleanup()
    this.log('Disconnected')
    this.setStatus({ state: 'stopped' })
  }

  /** Adds the VPN's exit location to the status (looked up by the app shell). */
  setExit(exit: CoreStatus['exit']): void {
    if (this.status.state === 'running') this.setStatus({ ...this.status, exit })
  }

  private endEmergency(): void {
    const e = this.emergency
    this.emergency = undefined
    if (!e) return
    clearInterval(e.timer)
    e.port.close()
  }

  private async cleanup(): Promise<void> {
    this.endEmergency()
    const steady = [...this.steady]
    this.steady.clear()
    await Promise.all(steady.map((t) => t.close()))
    this.warpFirefox = undefined
    this.foxPsiphon = undefined
    this.throughPort = undefined
    this.throughFor = ''
    void this.firefox.disconnect()
    this.dnsRelay?.stop()
    this.dnsRelay = undefined
    this.realAdapter = undefined
    this.probePort = undefined
    this.wonWarp = undefined
    if (this.statsTimer) clearInterval(this.statsTimer)
    if (this.healthTimer) clearInterval(this.healthTimer)
    this.statsTimer = this.healthTimer = undefined
    const handoffIf = this.handoffIf
    const handedOff = [...this.handoffIps]
    this.handoffIf = undefined
    this.handoffIps.clear()
    if (handoffIf && handedOff.length) {
      await setHostRoutes(handedOff, handoffIf, false).catch((e) => this.log(`Could not remove the routes to "${handoffIf}": ${e}`, 'warn'))
    }
    const usedTun = !!this.child && this.tunUp
    this.tunUp = false
    this.selectable.clear()
    this.warpSlots = undefined
    clearTimeout(this.spareTimer)
    this.spareWarp = undefined
    this.spareFails = this.spareCuts = 0
    this.failingSince = undefined
    // Apps stop being handed to Bridge before sing-box goes away, so none is left pointing at a closed port.
    if (this.redirect) {
      this.redirect = undefined
      this.slotPaths = []
      const run = this.perAppRun
      this.perAppRun = undefined
      await run?.stop().catch((e) => this.log(`Could not stop the Per-App driver: ${e instanceof Error ? e.message : e}`, 'warn'))
    }
    if (this.dnsPointed) {
      this.dnsPointed = false
      await restoreDns().catch((e) => this.log(`Could not give Windows its own DNS back: ${e instanceof Error ? e.message : e}`, 'warn'))
    }
    // Everything it would undo is undone; it is Bridge's own child, so ending it by handle is safe.
    this.watchdog?.kill()
    this.watchdog = undefined
    if (this.proxyPort !== undefined) {
      await clearSystemProxy(this.proxyPort).catch((e) => this.log(`Could not clear system proxy: ${e}`, 'warn'))
      this.proxyPort = undefined
    }
    const xrayChild = this.xrayChild
    this.xrayChild = undefined
    this.xrayServers.clear()
    await killProcess(xrayChild)
    const warpChildren = [...this.warpChildren]
    this.warpChildren.clear()
    await Promise.all(warpChildren.map((c) => killProcess(c)))
    const child = this.child
    this.child = undefined
    this.api = undefined
    await killProcess(child)
    // Windows may have cached fake IPs (198.18.x.x) from the TUN DNS; drop them.
    if (usedTun) await flushDns()
  }

  private onUnexpectedExit(code: number | null): void {
    this.log(`sing-box stopped unexpectedly (exit code ${code})`, 'error')
    this.child = undefined
    if (this.tunUp) void flushDns()
    void this.cleanup().then(() => this.setStatus({ state: 'stopped', error: 'Core stopped unexpectedly, see Logs' }))
  }

  private resetStats(): void {
    this.lastTotals = { up: 0, down: 0, at: Date.now() }
    this.seenConns.clear()
    this.appTotals.clear()
  }

  private async pollStats(): Promise<void> {
    const api = this.api
    if (!api) return
    try {
      const snap = await clashGet<{ uploadTotal: number; downloadTotal: number; connections: ClashConnection[] | null }>(api, '/connections')
      const now = Date.now()
      const secs = Math.max((now - this.lastTotals.at) / 1000, 0.001)
      const upSpeed = Math.max(0, (snap.uploadTotal - this.lastTotals.up) / secs)
      const downSpeed = Math.max(0, (snap.downloadTotal - this.lastTotals.down) / secs)
      this.lastTotals = { up: snap.uploadTotal, down: snap.downloadTotal, at: now }

      const live = new Map<string, number>()
      const routes = new Map<string, Set<string>>()
      for (const c of snap.connections || []) {
        // Through the Per-App driver the program is always bridge-perapp.exe; the inbound says which app it is.
        const slot = c.metadata.type?.match(/\/apps-in-(\d+)$/)?.[1]
        const viaSites = c.metadata.type?.endsWith(`/${SITES_INBOUND}`)
        const path = viaSites ? SITES_TRAFFIC : (slot !== undefined && this.slotPaths[Number(slot)]) || c.metadata.processPath || ''
        // Through the selector the chain ends in the server's own tag; it is still the VPN.
        const outbound = c.chains?.includes('proxy') ? 'proxy' : c.chains?.[0]
        if (outbound) routes.set(path, (routes.get(path) || new Set()).add(outbound))
        const prev = this.seenConns.get(c.id) || { path, up: 0, down: 0 }
        let app = this.appTotals.get(path)
        if (!app) {
          // With the Per-App driver, every app on the VPN reaches sing-box through bridge-perapp.exe.
          const name = !path ? 'Other / system' : path === SITES_TRAFFIC ? 'Sites on VPN' : this.redirect && /\\bridge-perapp\.exe$/i.test(path) ? 'Apps on VPN (Per-App driver)' : fileName(path)
          app = { path, name, upload: 0, download: 0, connections: 0 }
          this.appTotals.set(path, app)
        }
        app.upload += Math.max(0, c.upload - prev.up)
        app.download += Math.max(0, c.download - prev.down)
        this.seenConns.set(c.id, { path, up: c.upload, down: c.download })
        live.set(path, (live.get(path) || 0) + 1)
      }
      if (this.handoffIf) this.handOff(snap.connections || [])
      const liveIds = new Set((snap.connections || []).map((c) => c.id))
      for (const id of this.seenConns.keys()) if (!liveIds.has(id)) this.seenConns.delete(id)
      for (const app of this.appTotals.values()) {
        app.connections = live.get(app.path) || 0
        // Keep the last known route when the app has no open connections right now.
        const r = routes.get(app.path)
        if (r) app.route = (r.size > 1 ? 'mixed' : r.has('proxy') ? 'vpn' : 'direct') as AppRoute
      }

      const stats: TrafficStats = {
        upSpeed,
        downSpeed,
        upTotal: snap.uploadTotal,
        downTotal: snap.downloadTotal,
        apps: [...this.appTotals.values()].sort((a, b) => b.upload + b.download - (a.upload + a.download))
      }
      this.emit('stats', stats)
    } catch {
      // The core may be restarting; the next poll will catch up.
    }
  }

  /** Routes new UDP destinations of "Other VPN" apps straight to the other tool's adapter. */
  private handOff(connections: ClashConnection[]): void {
    const adapter = this.handoffIf
    const ips = adapter ? handoffCandidates(connections, this.handoffIps) : []
    if (!adapter || !ips.length) return
    for (const ip of ips) this.handoffIps.add(ip)
    setHostRoutes(ips, adapter, true).then(
      () => this.log(`Handed ${ips.length} address(es) of "Other VPN" apps straight to "${adapter}": ${ips.join(', ')}`),
      (e) => this.log(`Could not add routes to "${adapter}": ${e}`, 'warn')
    )
  }

  /**
   * Real latency test: starts a separate sing-box with every server as an outbound
   * and asks each one to fetch the test URL. Returns ms per server id, -1 on failure.
   */
  async testLatency(servers: ServerProfile[], testUrl: string, opts: { workers?: number; timeoutMs?: number; name?: string; quiet?: boolean; tries?: number; onResult?: (id: string, ms: number) => void } = {}): Promise<Map<string, number>> {
    const { workers = 8, timeoutMs = 6000, name = 'latency-test', quiet = false, tries = 2, onResult } = opts
    const results = new Map<string, number>()
    // The free WARP server has no fixed address to ping; finding one is part of connecting.
    servers = servers.filter((s) => !isWarp(s) && !isWay(s))
    if (!servers.length) return results
    const configFile = join(this.paths.dataDir, `${name}.json`)
    const workDir = join(this.paths.dataDir, name)
    mkdirSync(workDir, { recursive: true })

    // If sing-box refuses one server ("initialize outbound[N]: ..."), mark it failed and retry without it.
    // Resolve each distinct server host once, safely, like a real connection does.
    const lookups = new Map<string, Promise<ServerProfile>>()
    const isXray = (s: ServerProfile) => s.engine === 'xray'
    for (const s of servers) if (isXray(s) && !s.xray) results.set(s.id, -1)
    let testable = await Promise.all(
      servers
        .filter((s) => !isXray(s) || s.xray)
        .map((s) => {
          if (isXray(s)) return s
          const key = String(s.outbound.server)
          if (!lookups.has(key)) lookups.set(key, this.pinAddress(s, true))
          return lookups.get(key)!.then((p) => ({ ...s, outbound: withServerIp(s.outbound, String(p.outbound.server)) }))
        })
    )

    // Servers run by Xray are tested through one extra xray.exe with a SOCKS port per server.
    let xrayTest: ChildProcess | undefined
    const xrayEntries: { id: string; port: number; outbound: XrayOutbound }[] = []
    for (const s of testable.filter(isXray)) xrayEntries.push({ id: s.id, port: await freePort(), outbound: await this.pinXray(s.xray as XrayOutbound, true) })
    if (xrayEntries.length) {
      try {
        // Bound to the real adapter while connected, or every test connection goes through TUN too.
        xrayTest = await this.launchXray(xrayEntries, `xray-${name}`, this.realAdapter)
        const ports = new Map(xrayEntries.map((e) => [e.id, e.port]))
        testable = testable.map((s) => (ports.has(s.id) ? { ...s, outbound: socksOutbound(ports.get(s.id)!) } : s))
      } catch (e) {
        this.log(`Latency test: Xray servers skipped (${e instanceof Error ? e.message : e})`, 'warn')
        for (const s of testable.filter(isXray)) results.set(s.id, -1)
        testable = testable.filter((s) => !isXray(s))
      }
    }

    let child: ChildProcess | undefined
    let api: ClashApi = { port: 0, secret: '' }
    while (!child && testable.length) {
      api = { port: await freePort(), secret: randomUUID() }
      writeFileSync(configFile, JSON.stringify(buildTestConfig(testable, api), null, 2))
      let fatal = ''
      try {
        child = await launch(this.paths.singBox, configFile, workDir, api, (line, isErr) => {
          if (/FATAL/.test(line)) fatal = line
          if (!quiet && isErr && /ERROR|FATAL/.test(line)) this.coreLine(line, true)
        })
      } catch (e) {
        // outbound[0] is "direct", so server i is outbound[i + 1].
        const index = Number(fatal.match(/outbound\[(\d+)\]/)?.[1]) - 1
        const bad = testable[index]
        if (!bad) throw e
        if (!quiet) this.log(`Latency test: skipping "${bad.name}" (${fatal.replace(/^.*?outbound\[\d+\]:\s*/, '')})`, 'warn')
        results.set(bad.id, -1)
        testable = testable.filter((s) => s !== bad)
      }
    }
    if (!child) {
      await killProcess(xrayTest)
      return results
    }

    try {
      const queue = [...testable]
      const worker = async () => {
        for (let s = queue.shift(); s; s = queue.shift()) {
          const id = s.id
          const once = () =>
            clashGet<{ delay: number }>(api, `/proxies/${encodeURIComponent(id)}/delay?timeout=${timeoutMs}&url=${encodeURIComponent(testUrl)}`, timeoutMs + 2000).then(
              (r) => r.delay,
              () => undefined
            )
          // The first request also pays for the handshake with the server (and often a slow first DNS
          // answer), so it reads high, and one lost packet made a working server look dead. A second
          // try counts too: the lower of the two is the server's delay, and only two misses fail it.
          const first = await once()
          const second = tries > 1 ? await once() : undefined
          const ok = [first, second].filter((ms): ms is number => ms !== undefined)
          results.set(id, ok.length ? Math.min(...ok) : -1)
          onResult?.(id, results.get(id)!)
        }
      }
      await Promise.all(Array.from({ length: Math.min(workers, testable.length) }, worker))
    } finally {
      await killProcess(child)
      await killProcess(xrayTest)
    }
    return results
  }
}
