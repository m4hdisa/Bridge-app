// Free configs from public lists on GitHub. Nobody vouches for these servers, so everything in a
// list is treated as hostile input: only ordinary proxy links are read, nothing that would leave
// the traffic readable on the way is kept, and the names in the lists are never shown.
import { isIP } from 'node:net'
import { extractLinks, parseLink } from './parser'
import { needsRelay, type XrayOutbound } from './xray'
import { publicScore, type PublicMeasured } from '../shared/publicscore'
import type { ServerProfile } from '../shared/types'

/** How many configs are tested on the user's network each time. */
export const PUBLIC_TEST_MAX = 400
/** How many of those that answer get a quick try of real traffic, a few at a time. */
export const PUBLIC_SAMPLE_MAX = 36
export const PUBLIC_SAMPLE_WORKERS = 5
export const PUBLIC_SAMPLE_BYTES = 1_000_000
export const PUBLIC_SAMPLE_MS = 2500
/** How many of those are watched for a while, several at once, and then get a proper reading with the line to themselves. */
export const PUBLIC_MEASURE_MAX = 16
export const PUBLIC_MEASURE_BYTES = 4_000_000
export const PUBLIC_MEASURE_MS = 4000
/** The upload each of those makes; one that can't send it in this time counts as held back. */
export const PUBLIC_UP_BYTES = 1_500_000
export const PUBLIC_UP_MS = 6000
export const PUBLIC_WATCH_WORKERS = 8
export const PUBLIC_WATCH_MS = 10_000
/** One that loses more of its requests than this isn't handed to anyone. */
export const PUBLIC_LOST_MAX = 0.3
/** How many are kept: public configs die by the day, so most of these are spares. */
export const PUBLIC_KEEP = 12
/** A ping worse than this makes pages crawl whatever the speed, so it isn't worth a try. */
const SLOW_PING_MS = 1500
/** Share of the tests that goes to TLS and Reality, which get through filtering most often. */
const STRONG_SHARE = 0.8
/** More than this from one list is ignored. */
const MAX_LINKS_PER_LIST = 5000

const SOURCES = [
  { repo: 'barry-far/V2ray-Config', path: 'Splitted-By-Protocol/vless.txt' },
  { repo: 'barry-far/V2ray-Config', path: 'Splitted-By-Protocol/trojan.txt' },
  { repo: 'Danialsamadi/v2go', path: 'Sub1.txt' },
  { repo: 'Rayan-Config/C-Sub', path: 'configs/proxy.txt' },
  // Gathered from Telegram channels.
  { repo: 'Surfboardv2ray/TGParse', path: 'splitted/mixed' },
  { repo: 'hamedcode/port-based-v2ray-configs', path: 'sub/vless.txt' },
  { repo: 'nyeinkokoaung404/V2ray-Configs', path: 'All_Configs_Sub.txt' },
  { repo: 'mahdibland/V2RayAggregator', branch: 'master', path: 'Eternity.txt' }
]

const where = ({ repo, branch = 'main', path }: { repo: string; branch?: string; path: string }) => [`https://raw.githubusercontent.com/${repo}/${branch}/${path}`, `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${path}`]

/** Where each list can be downloaded: GitHub, then a CDN for networks where GitHub's file host is filtered. */
export const PUBLIC_SOURCE_LISTS = SOURCES.map(where)
/** Bridge's own daily lists, already tested by the Bridge-configs repo. They still get tested on the user's network. */
export const PUBLIC_CLEAN_LIST = where({ repo: 'm4hdisa/Bridge-configs', path: 'clean.txt' })
/** Its configs behind Cloudflare's CDN, moved onto a Cloudflare address that answers from Iran (see cloudflarecdn.ts). */
export const PUBLIC_CLOUDFLARE_LIST = where({ repo: 'm4hdisa/Bridge-configs', path: 'cloudflare.txt' })
/**
 * The "Anonymous" list, which Hiddify offers too. It is tested several times over every few hours, but never for
 * speed, and it holds configs Bridge refuses, so it goes through the same filters and tests as the rest.
 */
export const PUBLIC_ANONYMOUS_LIST = where({ repo: '4n0nymou3/multi-proxy-config-fetcher', path: 'configs/proxy_configs_tested.txt' })

/**
 * More lists, only for the daily run in Bridge-configs: they are big, and Bridge itself shouldn't
 * download them all on a user's line. Most come from patterniha/Free-Configs' sources.
 */
export const COLLECTOR_EXTRA_LISTS = [
  'https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/verified/configs.txt',
  'https://raw.githubusercontent.com/itsyebekhe/PSG/main/subscriptions/xray/mix',
  // MahsaNG's free lists, one set per operator (MCI, MTN).
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mtn/sub_1.txt',
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mtn/sub_2.txt',
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mtn/sub_3.txt',
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mtn/sub_4.txt',
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mci/sub_1.txt',
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mci/sub_2.txt',
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mci/sub_3.txt',
  'https://raw.githubusercontent.com/mahsanet/MahsaFreeConfig/refs/heads/main/mci/sub_4.txt',
  // Lists Derafsh (MIT, Mehinator/Derafsh) found to work best from Iran, and its own tested list.
  'https://raw.githubusercontent.com/Mehinator/Derafsh/main/derafsh_servers.txt',
  'https://raw.githubusercontent.com/mhcfpTopic/config/main/xray_final.txt',
  'https://raw.githubusercontent.com/MohammadBahemmat/V2ray-Collector/main/Tested.txt',
  'https://raw.githubusercontent.com/MohammadBahemmat/V2ray-Collector/main/servers/vless_servers.txt',
  'https://raw.githubusercontent.com/MohammadBahemmat/V2ray-Collector/main/servers/trojan_servers.txt',
  'https://raw.githubusercontent.com/rzashakeri/v2ray-configs/main/configs/all.txt',
  'https://raw.githubusercontent.com/ALIILAPRO/v2rayNG-Config/main/sub.txt',
  'https://raw.githubusercontent.com/kfwle/sub/main/212.txt',
  'https://raw.githubusercontent.com/iampedii/whitedns-sub/refs/heads/main/base64.txt',
  'https://raw.githubusercontent.com/iampedii/whitedns-sub/refs/heads/main/cloudflare-base64.txt',
  'https://raw.githubusercontent.com/4n0nymou3/multi-proxy-config-fetcher/refs/heads/main/configs/proxy_configs_tested.txt',
  'https://raw.githubusercontent.com/roosterkid/openproxylist/main/V2RAY_RAW.txt',
  'https://raw.githubusercontent.com/zieng2/wl/main/vless_universal.txt',
  'https://raw.githubusercontent.com/v2FreeHub/v2hub-configs/refs/heads/main/Sub-AutoUpdate',
  'https://raw.githubusercontent.com/Mahdi0024/ProxyCollector/master/sub/proxies.txt',
  'https://raw.githubusercontent.com/luxxuria/harvester/refs/heads/main/speed_tested.txt',
  'https://raw.githubusercontent.com/barry-far/V2ray-Config/main/All_Configs_Sub.txt',
  'https://raw.githubusercontent.com/SoliSpirit/v2ray-configs/refs/heads/main/all_configs.txt',
  'https://raw.githubusercontent.com/ripaojiedian/freenode/main/sub',
  'https://raw.githubusercontent.com/Pawdroid/Free-servers/main/sub',
  'https://raw.githubusercontent.com/Leon406/SubCrawler/main/sub/share/vless',
  'https://raw.githubusercontent.com/ermaozi/get_subscribe/main/subscribe/v2ray.txt',
  'https://raw.githubusercontent.com/peasoft/NoMoreWalls/master/list.txt',
  'https://raw.githubusercontent.com/HnCgs/HomayounConfigs/refs/heads/main/configs.txt'
].map((url) => [url])

/**
 * What makes two configs the same server: the address and port, and behind a CDN also the Host and
 * path, since many different servers share one Cloudflare address.
 */
export function publicKey(s: ServerProfile): string {
  const t = (s.outbound as { transport?: { headers?: { Host?: string }; host?: string; path?: string; service_name?: string } }).transport
  const x = (s.xray as XrayOutbound | undefined)?.streamSettings
  const front = x?.wsSettings ?? x?.httpupgradeSettings ?? x?.xhttpSettings
  const host = t?.headers?.Host ?? t?.host ?? front?.host
  return host ? `${s.server}:${s.port}|${host}|${t?.path ?? t?.service_name ?? front?.path ?? ''}` : `${s.server}:${s.port}`
}

/** The middle value, which one odd reading can't move. */
export function middleOf(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]
}

/** Best first, by everything that was measured (see publicScore). */
export function rankPublic<T extends PublicMeasured & { latency: number }>(found: T[]): T[] {
  const score = (f: T) => publicScore({ latency: f.latency, publicConfig: f })
  return [...found].sort((a, b) => score(b) - score(a) || a.latency - b.latency)
}

/**
 * Which of the configs that answered (lowest ping first) get a try of real traffic: the ones already held,
 * then the lowest pings for half of the places, and for the other half an even pick from the rest. The
 * lowest pings are mostly servers behind a CDN that everyone uses, and those are often the slow ones.
 */
export function pickSample(answering: ServerProfile[], latency: Map<string, number>, max: number): ServerProfile[] {
  const held = answering.filter((s) => s.publicConfig).slice(0, Math.floor(max / 2))
  const others = answering.filter((s) => !held.includes(s))
  const near = spreadOut(others, Math.ceil((max - held.length) / 2))
  const far = others.filter((s) => !near.includes(s) && latency.get(s.id)! <= SLOW_PING_MS)
  const places = max - held.length - near.length
  const even = far.length <= places ? far : Array.from({ length: places }, (_, i) => far[Math.floor((i * far.length) / places)])
  const picked = [...held, ...near, ...even]
  return [...picked, ...others.filter((s) => !picked.includes(s))].slice(0, max)
}

/**
 * Downloads every list it can. A list that fails is skipped; no links at all means nothing got
 * through. `first` is what came from Bridge's own daily lists and from Anonymous, which get tested first.
 */
export async function fetchPublicLinks(get: (url: string) => Promise<string>, log: (text: string) => void, sources = [PUBLIC_CLEAN_LIST, PUBLIC_CLOUDFLARE_LIST, PUBLIC_ANONYMOUS_LIST, ...PUBLIC_SOURCE_LISTS]): Promise<{ links: string[]; first: string[][] }> {
  const lists = await Promise.all(
    sources.map(async (urls) => {
      for (const url of urls) {
        try {
          const links = extractLinks(await get(url))
          if (links.length) return links.slice(0, MAX_LINKS_PER_LIST)
        } catch (e) {
          log(`Public configs: ${new URL(url).hostname} didn't answer (${e instanceof Error ? e.message : e})`)
        }
      }
      return []
    })
  )
  const from = (...urls: string[][]) => [...new Set(urls.flatMap((u) => lists[sources.indexOf(u)] ?? []))]
  return { links: [...new Set(lists.flat())], first: [from(PUBLIC_CLEAN_LIST, PUBLIC_CLOUDFLARE_LIST), from(PUBLIC_ANONYMOUS_LIST)].filter((l) => l.length) }
}

/** Addresses on the user's own machine or network, which a list has no business pointing at. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) return /^(::1?$|f[cd]|fe[89ab]|::ffff:)/i.test(ip)
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
}

const LOCAL_HOST = /(^|\.)(localhost|local|lan|internal|home|ir)$/i

/** Why a config can't be used, or undefined if it can. */
export function publicRefusal(s: ServerProfile): string | undefined {
  if (s.warp) return 'a WARP config'
  const host = s.server.replace(/^\[|\]$/g, '')
  if (isIP(host) ? isPrivateAddress(host) : LOCAL_HOST.test(host) || !host.includes('.')) return 'a local or Iranian address'
  const o = s.outbound as { tls?: { enabled?: boolean; insecure?: boolean }; security?: string; method?: string }
  if (s.protocol === 'socks') return 'not encrypted'
  if (s.protocol === 'vmess' && /^(none|zero)$/.test(o.security ?? '')) return 'not encrypted'
  if (s.protocol === 'shadowsocks' && /^(none|plain)$/.test(o.method ?? '')) return 'not encrypted'
  const xray = s.xray as XrayOutbound | undefined
  if (o.tls?.insecure || xray?.streamSettings?.tlsSettings?.allowInsecure) return "doesn't check the server's certificate"
  // VLESS and Trojan encrypt nothing themselves: without TLS the network can read the traffic.
  if ((s.protocol === 'vless' || s.protocol === 'trojan') && !o.tls?.enabled && (!xray || needsRelay(xray))) return 'not encrypted'
  return undefined
}

/**
 * Takes the first `max` of `servers` (best first) while spreading them out: filtering often hits a
 * whole operator's address range or a whole protocol at once, and the fastest are often neighbours.
 * If that leaves too few, the rest fill up in order.
 */
export function spreadOut(servers: ServerProfile[], max: number): ServerProfile[] {
  const ranges = new Map<string, number>()
  const protocols = new Map<string, number>()
  const picked: ServerProfile[] = []
  for (const s of servers) {
    if (picked.length >= max) break
    const range = isIP(s.server) === 4 ? s.server.split('.').slice(0, 3).join('.') : s.server
    if ((ranges.get(range) ?? 0) >= 2 || (protocols.get(s.protocol) ?? 0) >= Math.ceil(max / 2)) continue
    ranges.set(range, (ranges.get(range) ?? 0) + 1)
    protocols.set(s.protocol, (protocols.get(s.protocol) ?? 0) + 1)
    picked.push(s)
  }
  return [...picked, ...servers.filter((s) => !picked.includes(s))].slice(0, max)
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** TLS or Reality, or a protocol built on QUIC. */
function isStrong(s: ServerProfile): boolean {
  return !!(s.outbound as { tls?: { enabled?: boolean } }).tls?.enabled || !!(s.xray as XrayOutbound | undefined)?.streamSettings?.security || s.protocol === 'hysteria2' || s.protocol === 'tuic'
}

/**
 * Picks which configs to test: one for each address, none that `publicRefusal` turns down and none
 * in `skip` (their publicKey, the ones already held), at random so that each try looks at different ones.
 * The lists in `first` take their places before the rest, in equal shares, but no more than half
 * together: filtering can kill a list that looked fine from abroad, and the others are the way out of that.
 */
export function choosePublicCandidates(links: string[], skip: Set<string>, max = PUBLIC_TEST_MAX, random: () => number = Math.random, first: string[][] = []): ServerProfile[] {
  if (first.length) {
    const chosen: ServerProfile[] = []
    const held = new Set(skip)
    for (const list of first) {
      for (const s of choosePublicCandidates(list, held, Math.floor(max / 2 / first.length), random)) {
        chosen.push(s)
        held.add(publicKey(s))
      }
    }
    return [...chosen, ...choosePublicCandidates(links, held, max - chosen.length, random)]
  }
  const seen = new Set(skip)
  const usable: ServerProfile[] = []
  for (const link of shuffled(links, random)) {
    if (!/^(vless|vmess|trojan|ss|hysteria2|hy2|tuic):\/\//i.test(link)) continue
    try {
      const s = parseLink(link)
      const key = publicKey(s)
      if (seen.has(key) || publicRefusal(s)) continue
      seen.add(key)
      usable.push(s)
    } catch {
      // Lists are full of links that don't parse.
    }
  }
  const strong = usable.filter(isStrong)
  const rest = usable.filter((s) => !isStrong(s))
  const leading = strong.slice(0, Math.ceil(max * STRONG_SHARE))
  const others = rest.slice(0, max - leading.length)
  return [...leading, ...others, ...strong.slice(leading.length)].slice(0, max)
}
