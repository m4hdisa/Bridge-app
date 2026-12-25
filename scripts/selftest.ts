// Offline self-test: parses sample links, builds configs for every mode and
// validates them with `sing-box check`. Does NOT start a VPN or touch the network.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { connect, createServer, type AddressInfo } from 'node:net'
import { tmpdir, type NetworkInterfaceInfo } from 'node:os'
import { join } from 'node:path'
import { describeLink, extractLinks, parseLink } from '../src/main/parser'
import { buildConfig, buildTestConfig, serverTag } from '../src/main/config'
import { appSlots, buildPerAppConfig, perAppName } from '../src/main/perapp'
import { usageFromNames } from '../src/main/subscription'
import { isNewer, linuxVersionOf, pickAsset } from '../src/shared/version'
import { processPathRegex } from '../src/main/config'
import { discordPipe } from '../src/main/discord'
import { parseDefaultRoutes, parseDnsServers, withoutMount } from '../src/main/linux'
import { execWords, parseMenuEntry } from '../src/main/linuxapps'
import { cleanupScript, proxyDesktop, restoreCommands, setCommands } from '../src/main/linuxproxy'
import { exeName, fileName, WINDOWS } from '../src/main/platform'
import { policy } from '../src/main/tunhelper'
import { normalizeSite, siteDomains } from '../src/shared/sites'
import { handoffCandidates, isPublicIPv4 } from '../src/main/handoff'
import { answerAddresses } from '../src/main/dnsrelay'
import { hasInternetIpv6, proxyCleanupCommand } from '../src/main/system'
import { findPathMtu, recommendMtu } from '../src/main/mtu'
import { adapterDialer, averageMbps } from '../src/main/speedtest'
import { lanAddresses } from '../src/main/lan'
import { fastestTry, fastWay, newWarpServer, speedFindTries } from '../src/main/warp'
import { Store } from '../src/main/store'
import { bridgeLines, newWayServer, torrc } from '../src/main/ways'
import { killProcess } from '../src/main/core'
import { SteadyTunnel, STEADY } from '../src/main/steady'
import { dnsFrom, dnsLink, dnsServerScript, friendFrom, scriptIds, WebOnlyPort } from '../src/main/ownways'
import { emergencyOrder, raceWays } from '../src/main/emergency'
import { readKit } from '../src/main/kit'
import { cloudLink, CloudflareError, hostName, makeCloudServer } from '../src/main/cloudflare'
import { downloadTo, sha256Of } from '../src/main/download'
import { bestWay, canNest, fitOther, hopsKey, relayChoices, relayOrder, wayScore, waysToTest, wayTitle, type WayTry } from '../src/shared/ways'
import { answering, type DirectDns } from '../src/main/resolve'
import type { AppRule, ConnectionMode, ServerProfile, Settings } from '../src/shared/types'

const root = join(__dirname, '..')
const singBox = join(root, 'resources', 'core', exeName('sing-box'))
const rulesDir = join(root, 'resources', 'rules')

const vmessJson = {
  v: '2', ps: 'vmess ws tls', add: 'vm.example.com', port: '443', id: 'b831381d-6324-4d53-ad4f-8cda48b30811',
  aid: '0', scy: 'auto', net: 'ws', type: 'none', host: 'cdn.example.com', path: '/ws?ed=2048', tls: 'tls', sni: 'cdn.example.com', fp: 'chrome'
}

const SAMPLES: Record<string, string> = {
  'vless reality vision':
    'vless://b831381d-6324-4d53-ad4f-8cda48b30811@1.2.3.4:443?encryption=none&flow=xtls-rprx-vision&security=reality&sni=www.microsoft.com&fp=chrome&pbk=jNXHt1yRo0vDuchQlIP6Z0ZvjT3KtzVI-T4E7RoLJS0&sid=6ba85179e30d4fc2&type=tcp#Reality%20DE',
  'vless ws tls':
    'vless://b831381d-6324-4d53-ad4f-8cda48b30811@example.com:443?encryption=none&security=tls&sni=example.com&type=ws&host=example.com&path=%2Fvless#WS',
  'vless grpc':
    'vless://b831381d-6324-4d53-ad4f-8cda48b30811@example.com:443?security=tls&type=grpc&serviceName=grpcsvc#gRPC',
  'vmess ws tls': 'vmess://' + Buffer.from(JSON.stringify(vmessJson)).toString('base64'),
  'trojan': 'trojan://p%40ssword@tr.example.com:443?sni=tr.example.com&type=tcp#Trojan',
  'ss sip002': 'ss://' + Buffer.from('chacha20-ietf-poly1305:secret').toString('base64url') + '@5.6.7.8:8388#SS',
  'ss 2022 plain': 'ss://2022-blake3-aes-128-gcm:YWJjZGVmZ2hpamtsbW5vcA%3D%3D@5.6.7.8:8389#SS2022',
  'ss legacy': 'ss://' + Buffer.from('aes-256-gcm:pass@9.9.9.9:1234').toString('base64') + '#Legacy',
  'hysteria2': 'hysteria2://authpass@hy.example.com:8443?sni=hy.example.com&obfs=salamander&obfs-password=obfspw&insecure=1#HY2',
  'tuic': 'tuic://b831381d-6324-4d53-ad4f-8cda48b30811:pw@tuic.example.com:443?congestion_control=bbr&alpn=h3&udp_relay_mode=native#TUIC'
}

const settings: Settings = {
  mode: 'tun',
  buttonStyle: 'dashboard',
  warpPsiphon: '',
  autoPing: false,
  cutoffWays: false,
  autoServer: false,
  showInDiscord: false,
  language: 'en',
  bypassIran: true,
  mixedPort: 2080,
  lanShare: false,
  lanPassword: '',
  testUrl: 'https://www.gstatic.com/generate_204',
  strictRoute: false,
  dnsMode: 'real',
  tunStack: 'mixed',
  tunMtu: 0,
  logLevel: 'info'
}

const appRules: AppRule[] = [
  { id: '1', name: 'chrome.exe', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', action: 'proxy', enabled: true },
  { id: '2', name: 'Telegram.exe', path: 'C:\\Users\\me\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe', action: 'proxy', enabled: true },
  { id: '3', name: 'steam.exe', path: 'C:\\Program Files (x86)\\Steam\\steam.exe', action: 'direct', enabled: true },
  { id: '4', name: 'bad.exe', path: 'C:\\bad\\bad.exe', action: 'block', enabled: true }
]

let failed = 0
const ok = (msg: string) => console.log(`  ok   ${msg}`)
const fail = (msg: string, err: unknown) => {
  failed++
  console.log(`  FAIL ${msg}\n       ${String(err instanceof Error ? err.message : err).split('\n').join('\n       ')}`)
}

const dir = mkdtempSync(join(tmpdir(), 'bridge-selftest-'))
function check(name: string, config: object) {
  const file = join(dir, name.replace(/\W+/g, '_') + '.json')
  writeFileSync(file, JSON.stringify(config, null, 2))
  try {
    execFileSync(singBox, ['check', '-c', file], { stdio: 'pipe' })
    ok(`sing-box check: ${name}`)
  } catch (e) {
    const err = e as { stderr?: Buffer }
    fail(`sing-box check: ${name}`, err.stderr?.toString() || e)
  }
}

console.log('Parser')
const profiles: ServerProfile[] = []
for (const [name, link] of Object.entries(SAMPLES)) {
  try {
    const p = parseLink(link)
    profiles.push(p)
    ok(`${name} -> ${p.protocol} ${p.server}:${p.port} "${p.name}"`)
  } catch (e) {
    fail(name, e)
  }
}
const sub = Buffer.from(Object.values(SAMPLES).join('\n')).toString('base64')
const extracted = extractLinks(sub)
if (extracted.length === Object.keys(SAMPLES).length) ok(`base64 subscription -> ${extracted.length} links`)
else fail('base64 subscription', `expected ${Object.keys(SAMPLES).length}, got ${extracted.length}`)
{
  const p = parseLink('vless://b831381d-6324-4d53-ad4f-8cda48b30811@x.com:443?security=tls&sni=x.com&fp=unsafe&type=tcp#fp')
  const fp = (p.outbound.tls as { utls?: { fingerprint?: string } }).utls?.fingerprint
  if (fp === 'chrome') ok('unknown uTLS fingerprint "unsafe" -> chrome')
  else fail('unknown uTLS fingerprint', `got ${fp}`)
  // A server saved by an older version still has "unsafe": the config builder must fix it too.
  const stale = { ...p, outbound: { ...p.outbound, tls: { enabled: true, server_name: 'x.com', utls: { enabled: true, fingerprint: 'unsafe' } } } }
  check('stale server with fp=unsafe', buildConfig({ server: stale, settings, appRules: [], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules') }))
}
// Configs sing-box can't run are handed to the Xray core instead of being rejected.
for (const [label, link] of [
  ['VLESS Encryption -> Xray core', 'vless://b831381d-6324-4d53-ad4f-8cda48b30811@x.com:443?encryption=mlkem768x25519plus.native.0rtt.abc&type=tcp'],
  ['xhttp -> Xray core', 'vless://b831381d-6324-4d53-ad4f-8cda48b30811@x.com:443?type=xhttp&security=tls']
]) {
  try {
    const p = parseLink(link)
    if (p.engine === 'xray' && p.xrayOnly && p.xray) ok(label)
    else fail(label, `engine=${p.engine}`)
  } catch (e) {
    fail(label, e)
  }
}
// Plain VLESS (no TLS / REALITY / Encryption): Xray runs it through its local relay.
try {
  const p = parseLink('vless://b831381d-6324-4d53-ad4f-8cda48b30811@x.com:80?encryption=none&type=tcp&headerType=http&host=a.com')
  if (p.engine === 'xray' && p.xray) ok('plain VLESS + http header -> Xray core (relayed)')
  else fail('plain VLESS + http header', `engine=${p.engine}`)
} catch (e) {
  fail('plain VLESS + http header', e)
}
{
  const d = describeLink('vless://b831381d-6324-4d53-ad4f-8cda48b30811@x.com:7779?type=xhttp&security=reality#VLESS-REALITY-XHTTP')
  if (d.name === 'VLESS-REALITY-XHTTP' && d.kind === 'vless / xhttp / reality') ok(`unsupported link still described: ${d.name} (${d.kind})`)
  else fail('describeLink', JSON.stringify(d))
}
try {
  parseLink('vless://b831381d-6324-4d53-ad4f-8cda48b30811@x.com:443?type=quic&security=tls')
  fail('transport neither core supports should be rejected', 'no error thrown')
} catch {
  ok('transport neither core supports (quic) rejected with a clear error')
}

console.log('Config (every server, tun mode)')
for (const p of profiles) {
  check(`server ${p.name}`, buildConfig({ server: p, settings, appRules, clashApi: { port: 19090, secret: 'x' }, rulesDir, appRulesDir: join(dir, 'app-rules') }))
}

console.log('Config (every mode)')
for (const mode of ['system-proxy', 'tun', 'per-app', 'proxy-only'] as ConnectionMode[]) {
  for (const bypassIran of [true, false]) {
    check(
      `mode ${mode} bypassIran=${bypassIran}`,
      buildConfig({ server: profiles[0], settings: { ...settings, mode, bypassIran }, appRules, clashApi: { port: 19090, secret: 'x' }, rulesDir, appRulesDir: join(dir, 'app-rules'), cacheFile: join(dir, 'cache.db') })
    )
  }
}
for (const mode of ['tun', 'per-app'] as ConnectionMode[]) {
  check(`mode ${mode} with Russian and Chinese sites direct`, buildConfig({ server: profiles[0], settings: { ...settings, mode, bypassRussia: true, bypassChina: true }, appRules, clashApi: { port: 19090, secret: 'x' }, rulesDir, appRulesDir: join(dir, 'app-rules'), cacheFile: join(dir, 'cache.db') }))
}
check('Linux: Bridge\'s own lookups go past the adapter', buildConfig({ server: profiles[0], settings: { ...settings, mode: 'tun' }, appRules: [], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules'), ownDirect: { program: '/opt/Bridge/bridge-vpn', addresses: ['192.168.1.5', '2001:db8::5'] } }))
check('Other VPN apps bound to another adapter', buildConfig({ server: profiles[0], settings: { ...settings, mode: 'per-app' }, appRules: [{ id: 'd', name: 'Discord.exe', path: 'C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0\\Discord.exe', action: 'other', enabled: true }], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules'), otherInterface: 'Ezconnect Virtual Adapter', defaultInterface: 'Wi-Fi' }))
check('VPN-only probe port (per-app)', buildConfig({ server: profiles[0], settings: { ...settings, mode: 'per-app' }, appRules: [], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules'), probePort: 19095 }))
for (const mode of ['tun', 'per-app', 'proxy-only'] as const) {
  const shared = buildConfig({ server: profiles[0], settings: { ...settings, mode, lanShare: true, lanPassword: 'abc' }, appRules: [], clashApi: { port: 19090, secret: 'x' }, rulesDir, appRulesDir: join(dir, 'app-rules'), lanListen: '0.0.0.0' })
  check(`shared over LAN (${mode})`, shared)
}
{
  const v4 = (address: string, internal = false) => ({ address, family: 'IPv4' as const, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null })
  const got = lanAddresses(['Other VPN'], { 'Ethernet 2': [v4('10.0.0.5')], 'Wi-Fi': [v4('192.168.1.20')], Bridge: [v4('172.19.0.1')], 'Other VPN': [v4('10.8.0.2')], 'vEthernet (WSL)': [v4('172.20.0.1')], Public: [v4('203.0.113.7')], Lo: [v4('127.0.0.1', true)] })
  if (got.join() === '192.168.1.20,10.0.0.5') ok('only addresses other devices can reach are shown for sharing over LAN')
  else fail('LAN addresses', got.join())
}
check('FakeIP DNS mode', buildConfig({ server: profiles[0], settings: { ...settings, dnsMode: 'fakeip' }, appRules: [], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules') }))
check('explicit local DNS server', buildConfig({ server: profiles[0], settings, appRules: [], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules'), localDns: { type: 'https', server: '1.1.1.1' }, defaultInterface: 'Wi-Fi', bypassProcesses: ['C:\\Program Files\\Bridge\\resources\\xray\\xray.exe'] }))
check('latency test config', buildTestConfig(profiles, { port: 19091, secret: 'x' }))
const v4Only = buildConfig({ server: profiles[0], settings: { ...settings, mode: 'per-app' }, appRules: [], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules'), noIpv6: true })
check('IPv4-only TUN adapter', v4Only)
const v4Tun = JSON.stringify((v4Only.inbounds as { type: string }[]).find((i) => i.type === 'tun'))
if (v4Tun && !v4Tun.includes('fdfe') && !v4Tun.includes('::/1')) ok('no IPv6 address or route on the IPv4-only adapter')
else fail('IPv4-only TUN adapter', `still has IPv6: ${v4Tun}`)

console.log('\nSwitching servers without reconnecting')
const withAlternates = buildConfig({ server: profiles[0], settings, appRules: [], clashApi: { port: 19090, secret: 'x' }, rulesDir, appRulesDir: join(dir, 'app-rules'), alternates: [profiles[0], ...profiles.slice(1, 4)] })
check('config with a server selector', withAlternates)
{
  const outs = withAlternates.outbounds as { type: string; tag: string; outbounds?: string[]; default?: string }[]
  const selector = outs.find((o) => o.tag === 'proxy')
  const members = selector?.outbounds ?? []
  if (selector?.type === 'selector' && members.length === 4 && selector.default === serverTag(profiles[0].id)) ok('"proxy" selects among 4 servers, the one in use first')
  else fail('server selector', JSON.stringify(selector))
  if (members.every((m) => outs.some((o) => o.tag === m))) ok('every selector member is an outbound')
  else fail('selector members', members.join(', '))
  const single = buildConfig({ server: profiles[0], settings, appRules: [], clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'app-rules'), alternates: [profiles[0]] })
  if ((single.outbounds as { type: string; tag: string }[]).find((o) => o.tag === 'proxy')?.type !== 'selector') ok('no selector when there is nothing to switch to')
  else fail('single server', 'still a selector')
}

console.log('\nPer-App through the driver (no TUN)')
const redirectRules: AppRule[] = [
  { id: 'a', name: 'Discord.exe', path: 'C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0.9187\\Discord.exe', action: 'proxy', enabled: true },
  { id: 'b', name: 'Telegram.exe', path: 'C:\\Users\\me\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe', action: 'proxy', enabled: true },
  { id: 'c', name: 'cs2.exe', path: 'D:\\Games\\cs2\\cs2.exe', action: 'direct', enabled: true },
  { id: 'd', name: 'Spy.exe', path: 'C:\\Tools\\Spy.exe', action: 'block', enabled: true },
  { id: 'e', name: 'Off.exe', path: 'C:\\Tools\\Off.exe', action: 'proxy', enabled: false }
]
const redirected = buildConfig({
  server: profiles[0],
  settings: { ...settings, mode: 'per-app' },
  appRules: redirectRules,
  clashApi: { port: 19090, secret: 'x' },
  rulesDir,
  appRulesDir: join(dir, 'app-rules'),
  redirect: { ports: [19101, 19103], blockPort: 19102, sitesPort: 19104, user: 'u', password: 'p' },
  dnsListen: { address: '127.0.0.1', port: 19153 },
  sites: siteDomains(['youtube.com'])
})
check('Per-App config without TUN', redirected)
{
  const ins = redirected.inbounds as { type: string; tag: string }[]
  if (!ins.some((i) => i.type === 'tun')) ok('no VPN adapter, so routes and other apps stay as they are')
  else fail('redirect mode', 'still has a TUN inbound')
  const rules = (redirected.route as { rules: Record<string, unknown>[] }).rules
  const at = (pred: (r: Record<string, unknown>) => boolean) => rules.findIndex(pred)
  const apps = at((r) => JSON.stringify(r.inbound) === '["apps-in-0","apps-in-1"]' && r.outbound === 'proxy')
  const iran = at((r) => JSON.stringify(r.rule_set) === '["geosite-ir","geoip-ir"]')
  if (apps > iran && iran >= 0) ok('apps handed over go through the VPN, Iranian sites still go direct')
  else fail('apps-in rule order', JSON.stringify(rules))
  if (rules.some((r) => JSON.stringify(r.inbound) === '["block-in"]' && r.action === 'reject')) ok('blocked apps are refused')
  else fail('block-in', 'no reject rule')
  if (rules.some((r) => JSON.stringify(r.inbound) === '["dns-in"]' && r.action === 'hijack-dns')) ok("Windows' DNS lookups are answered by Bridge")
  else fail('dns-in', 'not hijacked')
  {
    // Only sites on the VPN get fake addresses (the Per-App driver sends those to the sites inbound), for 1 second.
    const dnsRules = (redirected.dns as { rules: Record<string, unknown>[] }).rules
    const fake = dnsRules.filter((r) => r.server === 'dns-fake')
    if (fake.length === 1 && JSON.stringify(fake[0].rule_set) === '["sites-proxy"]' && fake[0].rewrite_ttl === 1 && dnsRules[0] === fake[0])
      ok('only sites on the VPN get fake addresses, first and for 1 second; everything else gets real ones')
    else fail('redirect DNS', JSON.stringify(dnsRules))
    const sitesIn = at((r) => JSON.stringify(r.inbound) === '["sites-in"]' && r.outbound === 'proxy')
    const blockApps = at((r) => JSON.stringify(r.rule_set) === '["apps-block"]')
    if (sitesIn > blockApps && sitesIn < iran) ok('sites on the VPN go through it from any app, before the Iranian-site rules')
    else fail('sites-in rule', JSON.stringify(rules))
    const file = JSON.parse(readFileSync(join(dir, 'app-rules', 'sites-proxy.json'), 'utf8')) as { rules: { domain_suffix: string[] }[] }
    const suffixes = file.rules[0].domain_suffix
    if (suffixes.includes('youtube.com') && suffixes.includes('googlevideo.com')) ok('youtube.com also covers its video servers (googlevideo.com)')
    else fail('sites rule-set', suffixes.join())
    const typed: [string, string | undefined][] = [
      ['https://www.YouTube.com/watch?v=1', 'youtube.com'],
      ['*.discord.gg', 'discord.gg'],
      ['m.youtube.com:443', 'm.youtube.com'],
      ['youtube', undefined],
      ['1.2.3.4', undefined],
      ['-bad-.com', undefined]
    ]
    const wrong = typed.filter(([input, want]) => normalizeSite(input) !== want)
    if (!wrong.length) ok('typed or pasted site addresses are cleaned up')
    else fail('normalizeSite', JSON.stringify(wrong.map(([i]) => [i, normalizeSite(i)])))
  }

  const pf = buildPerAppConfig({ ports: [19101, 19103], blockPort: 19102, sitesPort: 19104, user: 'u', password: 'p', rules: redirectRules, exclude: ['C:\\Bridge\\Bridge.exe'] }) as {
    user: string
    password: string
    proxies: { apps: string[]; port: number }[]
    exclude: string[]
    sites: { range: string; port: number }
  }
  if (pf.sites?.range === '198.18.0.0/15' && pf.sites.port === 19104) ok('bridge-perapp.exe sends fake addresses to the sites inbound')
  else fail('Per-App sites', JSON.stringify(pf.sites))
  const [block, discord, telegram] = pf.proxies
  if (block?.port === 19102 && block.apps.join() === 'C:\\Tools\\Spy.exe') ok('Block is the first rule, to the refusing port')
  else fail('Per-App block rule', JSON.stringify(pf.proxies))
  if (pf.proxies.length === 3 && discord?.port === 19101 && telegram?.port === 19103 && telegram.apps[0].endsWith('Telegram.exe'))
    ok('each VPN app has its own inbound, so the traffic table can name it; Direct and disabled apps are not named at all')
  else fail('Per-App VPN rules', JSON.stringify(pf.proxies))
  if (pf.user === 'u' && pf.password === 'p') ok("bridge-perapp.exe gets the inbounds' password")
  else fail('Per-App password', JSON.stringify(pf))
  const shared = appSlots([...redirectRules, { id: 'f', name: 'x.exe', path: 'C:\\X\\x.exe', action: 'proxy', enabled: true }], 2)
  if (shared.map((s) => s.slot).join() === '0,1,1') ok('apps beyond the inbounds share the last one')
  else fail('appSlots overflow', JSON.stringify(shared))
  if (pf.exclude.join() === 'C:\\Bridge\\Bridge.exe') ok("Bridge's own programs are excluded")
  else fail('Per-App excludes', pf.exclude.join())
  const names: [string, string][] = [
    ['C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0.9187\\Discord.exe', 'C:\\Users\\me\\AppData\\Local\\Discord\\app-'],
    ['C:\\Program Files\\WindowsApps\\5319275A.WhatsAppDesktop_2.2442.6.0_x64__cv1g1gvanyjgm\\WhatsApp.exe', 'C:\\Program Files\\WindowsApps\\5319275A.WhatsAppDesktop_'],
    ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe']
  ]
  for (const [path, want] of names) {
    const got = perAppName(path)
    if (got === want) ok(`app match survives updates: ${path.split('\\').pop()}`)
    else fail(`perAppName(${path})`, got)
  }
}

console.log('\nIPv6 detection (the VPN adapter only gets IPv6 if the network really has it)')
const addr = (address: string) => ({ address, family: 'IPv6', internal: false }) as unknown as NetworkInterfaceInfo
const ipv6Cases: [string, Record<string, NetworkInterfaceInfo[]>, boolean][] = [
  ['link-local only', { 'Wi-Fi': [addr('fe80::1')] }, false],
  ['private only', { 'Wi-Fi': [addr('fd12:3456::1')] }, false],
  ['Teredo', { 'Teredo Tunneling Pseudo-Interface': [addr('2001:0:2851:782c::1')] }, false],
  ['6to4', { 'Wi-Fi': [addr('2002:cb00:7101::1')] }, false],
  ["Bridge's own adapter", { Bridge: [addr('2001:db8::1')] }, false],
  ['real address', { 'Wi-Fi': [addr('fe80::1'), addr('2a01:5ec0:1000::1')] }, true]
]
for (const [label, interfaces, want] of ipv6Cases) {
  if (hasInternetIpv6(undefined, interfaces) === want) ok(`${label}: ${want ? 'has IPv6' : 'no IPv6'}`)
  else fail(label, `expected ${want}`)
}
const withWarpTunnel = { 'Wi-Fi': [addr('fe80::1')], CloudflareWARP: [addr('2606:4700:110:8000::1')] }
if (!hasInternetIpv6('Wi-Fi', withWarpTunnel)) ok("another tool's tunnel doesn't count when the real adapter has no IPv6")
else fail('IPv6 on another tunnel', 'counted as the network having IPv6')
if (hasInternetIpv6('Wi-Fi', { 'Wi-Fi': [addr('2a01:5ec0:1000::1')] })) ok('real adapter with IPv6 counts')
else fail('IPv6 on the real adapter', 'not counted')

console.log('\nUsage written in config names (no subscription-userinfo header)')
const GB = 1024 ** 3
const nameCases: [string, string[], number | undefined, number | undefined][] = [
  ['English GB Left / Days', ['vless://x@h:1?a=b#16423-%F0%9F%93%8A173.83GB%20Left-%F0%9F%95%90expiredAt%2026Days', 'vless://x@h:1#VLESS-TCP'], 173.83, 26],
  ['Remaining: 50 GB', ['trojan://x@h:1#Remaining%3A%2050%20GB'], 50, undefined],
  ['Persian', ['vless://x@h:1#' + encodeURIComponent('۱۲ روز باقیمانده - ۳۰ گیگ باقیمانده')], 30, 12],
  ['plain names give nothing', ['vless://x@h:1#Germany', 'ss://abc#SS'], undefined, undefined]
]
for (const [label, links, gb, days] of nameCases) {
  const u = usageFromNames(links)
  const gotGb = u?.remaining !== undefined ? Math.round((u.remaining / GB) * 100) / 100 : undefined
  const gotDays = u?.expire ? Math.ceil((u.expire * 1000 - Date.now()) / 86400000) : undefined
  if (gotGb === gb && gotDays === days) ok(label)
  else fail(label, `got ${gotGb} GB / ${gotDays} days`)
}

console.log('\nUpdate version comparison')
const versionCases: [string, string, boolean][] = [
  ['0.3.4', '0.3.3', true],
  ['v0.4.0', '0.3.10', true],
  ['0.3.10', '0.3.9', true],
  ['1.0.0', '0.99.99', true],
  ['0.3.3', '0.3.3', false],
  ['0.3.2', '0.3.3', false],
  ['v0.3.3', '0.3.3', false]
]
for (const [a, b, want] of versionCases) {
  if (isNewer(a, b) === want) ok(`${a} ${want ? '>' : 'not >'} ${b}`)
  else fail(`${a} vs ${b}`, `expected ${want}`)
}

console.log('\nOther VPN handoff (UDP of Other VPN apps goes straight to the other adapter)')
const ipCases: [string, boolean][] = [['203.0.113.10', true], ['8.8.8.8', true], ['10.1.2.3', false], ['192.168.1.5', false], ['172.20.0.1', false], ['100.64.0.1', false], ['198.18.0.5', false], ['127.0.0.1', false], ['224.0.0.251', false], ['300.1.1.1', false], ['::1', false]]
for (const [ip, want] of ipCases) {
  if (isPublicIPv4(ip) === want) ok(`${ip} ${want ? 'public' : 'not public'}`)
  else fail(ip, `expected ${want}`)
}
const conns = [
  { chains: ['direct-other'], metadata: { network: 'udp', destinationIP: '203.0.113.10' } },
  { chains: ['direct-other'], metadata: { network: 'tcp', destinationIP: '198.51.100.20' } },
  { chains: ['direct-other'], metadata: { network: 'udp', destinationIP: '198.51.100.3' } },
  { chains: ['proxy'], metadata: { network: 'udp', destinationIP: '198.51.100.3' } },
  { chains: ['direct-other'], metadata: { network: 'udp', destinationIP: '192.168.1.1' } },
  { chains: ['direct-other'], metadata: { network: 'udp', destinationIP: '203.0.113.11' } }
]
const handoffCases: [string, Set<string>, number | undefined, string[]][] = [
  ['UDP only, no shared or private addresses', new Set(), undefined, ['203.0.113.10', '203.0.113.11']],
  ['skips addresses already handed off', new Set(['203.0.113.10']), undefined, ['203.0.113.11']],
  ['stops at the route limit', new Set(['1.1.1.1']), 2, ['203.0.113.10']]
]
for (const [label, known, limit, want] of handoffCases) {
  const got = handoffCandidates(conns, known, limit)
  if (JSON.stringify(got) === JSON.stringify(want)) ok(label)
  else fail(label, `got ${JSON.stringify(got)}`)
}

console.log('VPN adapter settings')
{
  const build = (s: Partial<Settings>) => buildConfig({ server: profiles[0], settings: { ...settings, ...s }, appRules, clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'apps') }) as { inbounds: { type: string; mtu?: number; stack?: string }[]; route: { rules: { source_port_range?: string[]; outbound?: string }[] } }
  const tun = (s: Partial<Settings>) => build(s).inbounds.find((i) => i.type === 'tun')!
  for (const tunStack of ['mixed', 'system', 'gvisor'] as const) check(`stack ${tunStack}, MTU 1412`, build({ tunStack, tunMtu: 1412 }))
  const mtuCases: [string, number, number][] = [
    ['automatic', 0, 9000],
    ['a chosen value', 1412, 1412],
    ['too small falls back', 500, 9000],
    ['too big falls back', 20000, 9000]
  ]
  for (const [label, tunMtu, want] of mtuCases) {
    const got = tun({ tunMtu }).mtu
    if (got === want) ok(`MTU ${label}`)
    else fail(`MTU ${label}`, `got ${got}`)
  }
  const speedRule = (mode: ConnectionMode) => build({ mode }).route.rules.find((r) => r.source_port_range)
  if (speedRule('per-app')?.outbound === 'proxy' && speedRule('tun')?.outbound === 'proxy') ok('the speed test goes through the VPN in Per-App and Full VPN')
  else fail('speed test rule', JSON.stringify(speedRule('per-app')))
  if (!speedRule('system-proxy')) ok('no speed test rule without the adapter')
  else fail('speed test rule in Proxy only', 'present')
}

console.log('Defaults (a PC with no other VPN or game tool open)')
{
  const file = join(dir, 'state.json')
  const load = (saved: Partial<Settings>) => {
    writeFileSync(file, JSON.stringify({ settings: saved }))
    return new Store(file).state.settings
  }
  const fresh = new Store(join(dir, 'missing.json')).state.settings
  if (fresh.dnsMode === 'fakeip' && fresh.strictRoute) ok('a new install gets FakeIP and Strict mode')
  else fail('new install', JSON.stringify(fresh))
  const moved = load({ dnsMode: 'real', strictRoute: false, mixedPort: 3000 })
  if (moved.dnsMode === 'fakeip' && moved.strictRoute && moved.mixedPort === 3000) ok('older settings move once and keep the rest')
  else fail('older settings', JSON.stringify(moved))
  const chosen = load({ dnsMode: 'real', strictRoute: false, settingsVersion: 2 })
  if (chosen.dnsMode === 'real' && !chosen.strictRoute) ok('a choice made after the move stays')
  else fail('choice after the move', JSON.stringify(chosen))
  if (load({ showInDiscord: false, settingsVersion: 2 }).showInDiscord && !load({ showInDiscord: false, settingsVersion: 3 }).showInDiscord)
    ok('the Discord activity turns on once, and stays off when turned off after that')
  else fail('Discord activity once', 'wrong')
  {
    const tries = speedFindTries(['chatgpt.com', 'openai.com', 'stackoverflow.com', 'claude.ai'])
    if (tries.length === 8 && ['h3', 'h2-hidden'].every((m) => tries.filter((x) => x.method === m).length === 1) && !tries.some((x) => x.name === 'claude.ai')) ok('the speed finder measures HTTP/2 and the split ClientHello for the three best names, and a hidden name and HTTP/3 once')
    else fail('speed finder ways', JSON.stringify(tries))
    if (speedFindTries(['a.com'], true).map((x) => x.method).join() === 'h2,h2-fragment,h2-hidden,h3,wireguard') ok('and WireGuard once, when it has its account')
    else fail('speed finder with WireGuard', JSON.stringify(speedFindTries(['a.com'], true)))
    const best = fastestTry([
      { method: 'h2', name: 'a.com', state: 'cut', peer: '1.1.1.1:443', mbps: 40 },
      { method: 'h2-fragment', name: 'a.com', state: 'ok', peer: '1.1.1.2:443', mbps: 12 },
      { method: 'h2', name: 'b.com', state: 'ok', mbps: 30 },
      { method: 'h2', name: 'c.com', state: 'ok', peer: '1.1.1.3:443', mbps: 9 }
    ])
    if (best?.peer === '1.1.1.2:443') ok('the fastest way that held wins; a faster one that was cut, or one without a gateway, does not')
    else fail('fastest way', JSON.stringify(best))
    const fast = { method: 'h2-fragment' as const, name: 'openai.com', peer: '1.1.1.2:443', mbps: 12, at: 0 }
    if (fastWay({ fast, sni: 'openai.com' }) && !fastWay({ fast, sni: 'stackoverflow.com' }) && !fastWay({ fast })) ok('Fastest uses the measured way only while its server name is the one in use')
    else fail('fast way and its name', 'wrong')
  }
  const strictTun = (localDns?: DirectDns) =>
    (buildConfig({ server: profiles[0], settings: { ...settings, strictRoute: true }, appRules, clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'apps'), localDns }) as { inbounds: { type: string; strict_route?: boolean }[] }).inbounds.find((i) => i.type === 'tun')?.strict_route
  if (strictTun({ type: 'https', server: '1.1.1.1' }) === true) ok('Strict mode is on with DNS-over-HTTPS')
  else fail('Strict with DoH', 'off')
  if (strictTun({ type: 'udp', server: '192.0.2.1' }) === false && strictTun() === false) ok('Strict mode stays off without DNS-over-HTTPS')
  else fail('Strict without DoH', 'on')
  // Hand-built answer, so the details that matter are certain: a compressed name and a CNAME first.
  const answer = Buffer.from('000081800001000300000000' + '03777777076578616d706c6503636f6d0000010001' + 'c00c00050001000000050002c010' + 'c01000010001000000050004cb007101' + 'c01000010001000000050004cb007102', 'hex')
  const read = answerAddresses(answer)
  if (read.map((a) => a.ip).join() === '203.0.113.1,203.0.113.2') ok('reads the addresses in a DNS answer')
  else fail('DNS answer', JSON.stringify(read))
  if (answerAddresses(answer.subarray(0, 40)).length === 0 && answerAddresses(Buffer.alloc(3)).length === 0) ok('a damaged DNS answer has no addresses, and no crash')
  else fail('damaged DNS answer', 'read something')
  const relayed = buildConfig({ server: profiles[0], settings: { ...settings, strictRoute: true }, appRules, clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'apps'), localDns: { type: 'https', server: '1.1.1.1', working: ['1.1.1.1'] }, dnsRelayPort: 45555, defaultInterface: 'Wi-Fi' }) as { dns: { servers: { type: string; tag: string; server_port?: number }[] }; inbounds: { type: string; strict_route?: boolean }[] }
  const relayServer = relayed.dns.servers.find((s) => s.tag === 'dns-local')
  if (relayServer?.type === 'tcp' && relayServer.server_port === 45555) ok('names go to the DNS relay when it runs')
  else fail('DNS relay', JSON.stringify(relayServer))
  if (relayed.inbounds.find((i) => i.type === 'tun')?.strict_route === true) ok('Strict mode stays on with the relay')
  else fail('Strict with relay', 'off')
  check('with the DNS relay', relayed)
  check('FakeIP and Strict mode', buildConfig({ server: profiles[0], settings: { ...settings, dnsMode: 'fakeip', strictRoute: true }, appRules, clashApi: { port: 19090, secret: 'x' }, appRulesDir: join(dir, 'apps'), localDns: { type: 'https', server: '1.1.1.1' } }))
}

console.log('Speed test math')
{
  const samples = [
    { at: 0, bytes: 0 },
    { at: 1000, bytes: 100_000_000 },
    { at: 2000, bytes: 112_500_000 },
    { at: 4000, bytes: 137_500_000 }
  ]
  const skipped = averageMbps(samples, 1500)
  if (skipped === 100) ok('the warm-up does not count')
  else fail('warm-up', `got ${skipped}`)
  const capped = averageMbps([{ at: 0, bytes: 0 }, { at: 500, bytes: 25_000_000 }], 1500)
  if (capped === 400) ok('a cap reached during the warm-up still gives a number')
  else fail('early cap', `got ${capped}`)
  if (averageMbps([], 1500) === 0) ok('no samples is zero')
  else fail('no samples', 'not zero')
}

console.log('MTU finder')
{
  // A fake network: packets up to `mtu` get through.
  const network = (mtu: number, answers = (_host: string) => true) => async (host: string, payload: number) => answers(host) && payload + 28 <= mtu
  const cases: [string, number, number | undefined][] = [
    ['full-size path needs no change', 1500, undefined],
    ['PPPoE line', 1492, 1412],
    ['small path', 1320, 1280],
    ['just above the lowest size', 1201, 1280]
  ]
  void (async () => {
    const noAddress = await adapterDialer(async () => undefined)().catch((e: Error) => e.message)
    if (noAddress === 'Could not find the test server\'s address') ok('the speed test says so when it finds no address')
    else fail('speed test without an address', JSON.stringify(noAddress))
    for (const [label, mtu, want] of cases) {
      const r = await findPathMtu(['192.0.2.1'], undefined, network(mtu))
      if (r.pathMtu === mtu && r.recommended === want) ok(`${label}: ${r.pathMtu} -> ${r.recommended ?? 'keep'}`)
      else fail(label, JSON.stringify(r))
    }
    const second = await findPathMtu(['192.0.2.1', '192.0.2.2'], undefined, network(1500, (h) => h === '192.0.2.2'))
    if (second.target === '192.0.2.2') ok('moves to the next address when one does not answer')
    else fail('next address', second.target)
    let lost = 0
    const lossy = await findPathMtu(['192.0.2.1'], undefined, async (_h, payload) => {
      if (payload === 1472 && !lost++) return false
      return true
    })
    if (lossy.pathMtu === 1500) ok('one lost ping does not read as too big')
    else fail('lost ping', String(lossy.pathMtu))
    const none = await findPathMtu(['192.0.2.1'], undefined, async () => false).catch((e: Error) => e.message)
    if (typeof none === 'string' && none.includes('ping')) ok('says so when nothing answers')
    else fail('nothing answers', JSON.stringify(none))
    if (recommendMtu(1500) === undefined) ok('1500 keeps the default')
    else fail('recommendMtu(1500)', recommendMtu(1500))

    console.log('\nFree ways and the full test:')
    const same = (name: string, got: unknown, want: unknown) => (JSON.stringify(got) === JSON.stringify(want) ? ok(name) : fail(name, JSON.stringify(got)))
    same('no network inside itself, any inside another', [canNest({ kind: 'warp' }, { kind: 'warp' }), canNest({ kind: 'psiphon' }, { kind: 'warp' }), canNest({ kind: 'firefox' }, { kind: 'opera' })], [false, true, true])
    same('relays: your own internet first, never itself or Firefox VPN', relayOrder('opera'), ['none', 'warp', 'veepn', 'tor'])
    same('relays: the last one that worked next, the one that died last', [relayOrder('tor', 'opera'), relayOrder('tor', 'opera', 'none')], [['none', 'opera', 'warp', 'veepn'], ['opera', 'warp', 'veepn', 'none']])
    same('relays: Psiphon by itself first too', relayOrder('psiphon').slice(0, 2), ['none', 'warp'])
    same('the Discord activity names the tunnels', [wayTitle([{ kind: 'firefox' }, { kind: 'opera' }]), wayTitle([{ kind: 'warp' }, { kind: 'tor', location: 'DE' }], true), wayTitle([{ kind: 'veepn' }]), wayTitle([{ kind: 'server', serverId: 'x' }, { kind: 'warp' }])], ['Opera inside Firefox VPN', 'Tor through WARP', 'VeePN', 'WARP inside own server'])
    const tested = waysToTest(true)
    same('the full test: each alone and each inside each other, none of your own servers', [tested.length, tested.some((w) => w.some((h) => h.kind === 'server')), tested.some((w) => w.map((h) => h.kind).join() === 'firefox,opera'), waysToTest(false).some((w) => w.some((h) => h.kind === 'firefox'))], [54, false, true, false])
    const pairs = (kind: string) => tested.filter((w) => w.length === 2 && w.some((h) => h.kind === kind)).map((w) => w.map((h) => h.kind).join('>'))
    same('the full test: VPN Gate alone and inside the fast ways only, never outside', pairs('vpngate'), ['warp>vpngate', 'firefox>vpngate', 'opera>vpngate', 'veepn>vpngate'])
    same('relays: what the full test saw working before what it did not try, what failed after', relayOrder('tor', undefined, undefined, { warp: false, veepn: true }), ['none', 'veepn', 'opera', 'warp'])
    same('relays: never VPN Gate, whose servers belong to volunteers', relayOrder('opera').includes('vpngate'), false)
    same('Lantern: automatic is its own line; inside a relay only when chosen; tested inside WARP only', [relayOrder('lantern'), relayChoices('lantern'), pairs('lantern').filter((p) => p.endsWith('>lantern'))], [['none'], ['warp', 'firefox', 'psiphon', 'opera', 'veepn', 'onevpn', 'tor'], ['warp>lantern']])
    same('the advanced connection: a part that does not fit changes to one that does', [fitOther({ kind: 'proton' }, 'inner', { kind: 'opera' }, { kind: 'psiphon' }), fitOther({ kind: 'lantern' }, 'inner', { kind: 'opera' }, { kind: 'warp' }), fitOther({ kind: 'opera' }, 'outer', { kind: 'opera' }, { kind: 'tor' }), fitOther({ kind: 'opera' }, 'outer', { kind: 'proton' }, { kind: 'tor' })], [{ kind: 'warp' }, undefined, { kind: 'tor' }, { kind: 'warp' }])
    {
      const file = join(dir, 'old-state.json')
      const moved = (warpPsiphon: string) => {
        writeFileSync(file, JSON.stringify({ servers: [{ ...newWarpServer(), id: 'w' }, newWayServer('c', [{ kind: 'warp' }, { kind: 'opera' }])], selectedServerId: 'w', settings: { settingsVersion: 3, warpPsiphon } }))
        const s = new Store(file).state
        const on = s.servers.find((x) => x.id === s.selectedServerId)
        return [on?.protocol, on?.way?.hops[0].location ?? '', s.settings.warpPsiphon]
      }
      same('Psiphon inside WARP becomes Psiphon with its country', moved('DE'), ['psiphon', 'DE', ''])
      same('Psiphon from any country', moved('auto'), ['psiphon', '', ''])
      same("WARP's own choices stay", [moved(''), moved('IR'), moved('fast:DE'), moved('firefox')], [['warp', '', ''], ['warp', '', 'IR'], ['warp', '', 'fast:DE'], ['warp', '', 'firefox']])
    }
    same('two of your own servers, not the same one twice', [canNest({ kind: 'server', serverId: 'a' }, { kind: 'server', serverId: 'b' }), canNest({ kind: 'server', serverId: 'a' }, { kind: 'server', serverId: 'a' })], [true, false])
    const sites = (n: number): WayTry['sites'] => [0, 1, 2, 3, 4].map((i) => ({ name: String(i), state: i < n ? 'ok' : 'dead' }))
    const way = (x: Partial<WayTry>): WayTry => ({ hops: [{ kind: 'warp' }], state: 'ok', pingMs: 100, mbps: 40, sites: sites(5), udp: true, probes: 20, lost: 0, ...x })
    same('one that was cut is never the best', bestWay([way({ state: 'cut', mbps: 900 }), way({ state: 'fail' }), way({ mbps: 2 })]), 2)
    same('nothing held: no best', bestWay([way({ state: 'cut' }), way({ state: 'skipped' })]), undefined)
    same('opening the sites beats a little more speed', bestWay([way({ mbps: 50, sites: sites(2) }), way({ mbps: 30 })]), 1)
    same('losing requests costs', wayScore(way({ lost: 5 })) < wayScore(way({})) / 2, true)
    same('only whole Tor bridge lines are taken', bridgeLines('Bridge obfs4 192.0.2.4:443 ABCD cert=x iat-mode=0\n# note\nobfs4 example.com:443 AB\nwebtunnel [2001:db8::1]:443 AB url=https://a.example/x\nobfs4 192.0.2.4:443 ABCD cert=x iat-mode=0'), ['obfs4 192.0.2.4:443 ABCD cert=x iat-mode=0', 'webtunnel [2001:db8::1]:443 AB url=https://a.example/x'])
    const rc = torrc({ port: 9050, data: 'C:\\a b\\tor', geoip: 'C:\\a b\\geoip', country: 'DE', through: 1080 })
    same('Tor: the country, the outer tunnel, and paths with spaces', [/ExitNodes \{de\}/i.test(rc), rc.includes('Socks5Proxy 127.0.0.1:1080'), rc.includes('"C:/a b/tor"')], [true, true, true])

    console.log('\nA tunnel with another standing by:')
    {
      const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
      const alive = new Set<number>()
      const stopped: number[] = []
      let openings = 0
      let carrier = true
      // Each answers with its own port, so what came through tells which tunnel it was.
      const tunnel = async () => {
        if (!carrier) throw new Error('the line is down')
        openings++
        const server = createServer((c) => (c.on('error', () => undefined), c.write(String((server.address() as AddressInfo).port))))
        await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
        const port = (server.address() as AddressInfo).port
        alive.add(port)
        return { port, stop: async () => (alive.delete(port), stopped.push(port), void server.close()) }
      }
      const through = (port: number) =>
        new Promise<number>((r) => {
          const c = connect(port, '127.0.0.1')
          c.once('data', (d) => (r(Number(d)), c.destroy()))
          c.once('error', () => r(0))
        })
      const times = { ...STEADY, spareAfterMs: 100, spareCheckMs: 400, spareAgainMs: 200, quietMs: 600, deadMs: 1500, answerMs: 300 }
      const first = await tunnel()
      const answered = async (port: number, ms: number, halt = () => false) => {
        for (const until = Date.now() + ms; Date.now() < until && !halt(); await pause(10)) if (alive.has(port)) return true
        return false
      }
      {
        // Blocked resolvers take 3 s to fail, and connecting doesn't wait for them once another works.
        const began = Date.now()
        const took: Record<string, number> = { a: 900, b: 50, c: 120 }
        const found = await answering(['a', 'b', 'c'], (s) => pause(took[s]).then(() => true), 200)
        const none = await answering(['a', 'b'], () => Promise.resolve(false), 200)
        if (found.join() === 'b,c' && none.length === 0 && Date.now() - began < 800) ok('the DNS check ends soon after the first answer')
        else fail('the DNS check', `${found} ${none} ${Date.now() - began} ms`)
      }
      const t = new SteadyTunnel(first, { name: 'test', open: tunnel, answers: answered, carrier: async () => carrier, inUse: () => true, log: () => undefined }, times)
      const { port } = await t.start()
      await pause(1500)
      same('it stays on the tunnel that works, with one spare', [await through(port), openings, t.moves], [first.port, 2, 0])
      const held = connect(port, '127.0.0.1')
      held.on('error', () => undefined).resume()
      const cut = new Promise<boolean>((r) => held.once('close', () => r(true)))
      // As on the owner's line: silent for a while, then it goes on.
      for (let i = 0; i < 2; i++) {
        alive.delete(first.port)
        await pause(700)
        alive.add(first.port)
        await pause(700)
      }
      same('silent for a while only: it stays, and nothing is cut', [t.moves, held.destroyed, await through(port)], [0, false, first.port])
      alive.delete(first.port)
      const t0 = Date.now()
      while (!t.moves && Date.now() - t0 < 5000) await pause(20)
      const second = await through(port)
      same('silent: the spare takes over, and open connections are told', [second !== first.port && alive.has(second), await Promise.race([cut, pause(500)]), stopped.includes(first.port), Date.now() - t0 < 3000], [true, true, true, true])
      await pause(1500)
      carrier = false
      const before = openings
      alive.clear()
      await pause(2000)
      same('what carries it is down: no new tunnels are opened for that', [openings - before, t.moves], [0, 1])
      carrier = true
      const t1 = Date.now()
      while (t.moves < 2 && Date.now() - t1 < 5000) await pause(20)
      same('both silent: another is opened in its place', [t.moves, alive.has(await through(port))], [2, true])
      await t.close()
      same('closed: nothing is left running', [await through(port), alive.size], [0, 0])
    }

    console.log('\nPreparing for a shutdown:')
    {
      const refused = (x: string) => { try { readKit(x); return false } catch (e) { return String(e).includes("isn't a Bridge kit") } }
      same('a kit: another file is refused, with words', [refused('hello'), refused('null'), refused('{"bridgeKit":2}'), refused('[]')], [true, true, true, true])
      const obfs4 = `obfs4 1.2.3.4:443 ${'A'.repeat(40)} cert=abc iat-mode=0`
      const kit = readKit(JSON.stringify({ bridgeKit: 1, for: 'anyone', madeAt: 'x', servers: ['trojan://a@b.example:443', 7, 'no link', 'x'.repeat(9000)], subscriptions: [{ url: 'file:///c:/x', links: [] }, null, { name: 5, url: 'https://s.example/a', links: ['ss://x', {}] }], publicConfigs: 'x', bridges: [obfs4, 'ClientTransportPlugin obfs4 exec C:\\x.exe'], ownBridges: [obfs4 + '\nExtORPort 1'] }))
      same('a kit: only what has the right shape is taken', [kit.for, kit.madeAt, kit.servers, kit.subscriptions, kit.publicConfigs, kit.bridges, kit.ownBridges], ['friends', 0, ['trojan://a@b.example:443'], [{ name: '5', url: 'https://s.example/a', links: ['ss://x'] }], [], [obfs4], [obfs4]])

      const { createServer: http } = await import('node:http')
      const body = Buffer.alloc(3_000_000, 'bridge!')
      const asked: (string | undefined)[] = []
      let cut = true
      const site = http((req, res) => {
        asked.push(req.headers.range)
        const from = Number(req.headers.range?.match(/bytes=(\d+)-/)?.[1] ?? 0)
        res.writeHead(from ? 206 : 200, { 'content-length': body.length - from })
        if (!cut) return void res.end(body.subarray(from))
        cut = false
        res.write(body.subarray(0, 1_000_000), () => setTimeout(() => res.destroy(), 100))
      })
      await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
      const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`
      const dir2 = mkdtempSync(join(tmpdir(), 'bridge-dl-'))
      const file = join(dir2, 'a.exe')
      const failed = (p: Promise<unknown>) => p.then(() => 'no', (e: Error) => e.message)
      const { createHash } = await import('node:crypto')
      const sha256 = createHash('sha256').update(body).digest('hex')
      const first = await failed(downloadTo(url, file, fetch, { size: body.length, sha256 }))
      const had = readFileSync(file).length
      await downloadTo(url, file, fetch, { size: body.length, sha256 })
      same('an update cut off halfway goes on over the next way', [first !== 'no', had > 0 && had < body.length, asked, await sha256Of(file)], [true, true, [undefined, `bytes=${had}-`], sha256])
      same('a file that isn\'t the published one is deleted', [(await failed(downloadTo(url, file, fetch, { size: body.length, sha256: 'a'.repeat(64) }))).includes('deleted'), await failed(sha256Of(file)) !== 'no'], [true, true])
      const silent = await failed(downloadTo(url, file, () => new Promise(() => undefined), { stallMs: 100 }))
      const stop = new AbortController()
      setTimeout(() => stop.abort(), 50)
      same('a way that says nothing is left, and Connect ends a download', [silent.includes('nothing arrived'), await failed(downloadTo(url, file, () => new Promise(() => undefined), { signal: stop.signal }))], [true, 'Cancelled'])
      site.close()
      rmSync(dir2, { recursive: true, force: true })
    }
    console.log('\nA server on Cloudflare (a stand-in for its API):')
    {
      same('a domain as people paste it', ['https://VPN.Example.com/a', 'vpn.example.com.', 'localhost', 'a b.com', '1.2.3.4'].map(hostName), ['vpn.example.com', 'vpn.example.com', undefined, undefined, undefined])
      const token = 'a'.repeat(40)
      let calls: string[] = []
      let metadata: { bindings: { name: string; text: string }[] } | undefined
      const api = (answers: Record<string, unknown>): typeof fetch => async (url, init) => {
        const key = `${init?.method} ${String(url).replace('https://api.cloudflare.com/client/v4', '').replace(/\?.*/, '')}`
        calls.push(key)
        if (init?.body instanceof FormData) metadata = JSON.parse(await (init.body.get('metadata') as Blob).text())
        const found = Object.entries(answers).find(([k]) => key === k)
        if ((init?.headers as Record<string, string>).Authorization !== `Bearer ${token}`) return new Response('{"success":false,"errors":[{"code":9109}]}', { status: 403 })
        return found ? Response.json({ success: true, errors: [], result: found[1] }) : Response.json({ success: false, errors: [{ code: 10007, message: 'x' }], result: null }, { status: 404 })
      }
      const script = '/accounts/acc/workers/scripts/site-' + (await import('node:crypto')).createHash('sha256').update('acc').digest('hex').slice(0, 10)
      const name = script.split('/').pop()!
      const base = { 'GET /accounts': [{ id: 'acc' }], 'PUT /accounts/acc/workers/subdomain': { subdomain: 'new' }, [`PUT ${script}`]: {}, [`POST ${script}/subdomain`]: {} }
      const known = 'b831381d-6324-4d53-ad4f-8cda48b30811'
      const first = await makeCloudServer({ token: `Bearer ${token}`, idFor: () => undefined }, api(base))
      const server = parseLink(first.link)
      same('a new account: a workers.dev name is taken first, and the link carries the very ID that was uploaded', [first.host, first.shared, calls.length, server.outbound.uuid === metadata?.bindings[0].text, server.outbound.network], [`${name}.new.workers.dev`, true, 5, true, 'tcp'])
      const own = { ...base, 'GET /accounts/acc/workers/subdomain': { subdomain: 'old' }, 'GET /zones': [{ id: 'z', name: 'example.com' }, { id: 'z2', name: 'b.example.com' }], 'GET /zones/z2/dns_records': [], 'GET /accounts/acc/workers/domains': [], 'PUT /accounts/acc/workers/domains': {} }
      const second = await makeCloudServer({ token, domain: 'a.b.example.com', idFor: (h) => (h.includes('a.b.example.com') ? known : undefined) }, api(own))
      same('a domain of their own; a server already in use keeps its ID', [second.host, second.shared, metadata?.bindings[0].text, second.link.startsWith(`vless://${known}@a.b.example.com:443`)], ['a.b.example.com', false, known, true])
      const refusal = (o: { token?: string; domain?: string }, answers: Record<string, unknown>) => ((calls = []), makeCloudServer({ token, idFor: () => undefined, ...o }, api(answers)).then(() => 'made', (e: Error) => (e instanceof CloudflareError ? e.message.split(/[;,.]/)[0] : 'other')))
      const inUse = await refusal({ domain: 'a.b.example.com' }, { ...own, 'GET /zones/z2/dns_records': [{}] })
      same('a name that is in use is left alone', [inUse, calls.some((c) => !c.startsWith('GET'))], ['This name is already in use', false])
      same('refusals are told apart from a blocked network', [await refusal({ token: 'x' }, base), await refusal({ token: 'b'.repeat(40) }, base), await refusal({ domain: 'a.other.com' }, own), await refusal({}, { ...base, 'GET /accounts': [{ id: 'a' }, { id: 'b' }] })], ["This isn't a Cloudflare token", 'Cloudflare refused the token', "This domain isn't in the Cloudflare account", 'This token opens more than one account'])
      const blocked = await makeCloudServer({ token, idFor: () => undefined }, async () => new Response('<html>', { status: 403 })).catch((e) => e)
      same('a block page is not Cloudflare refusing', blocked instanceof CloudflareError, false)
      same('the link opens the same in a kit', parseLink(cloudLink(known, 'x.example.com')).outbound.network, 'tcp')
    }
    console.log('\nWays the user sets up:')
    {
      const id = Buffer.from('friend-friend-friend-friend-1234').toString('base64').replace(/=+$/, '')
      const pair = Buffer.from(JSON.stringify({ v: '1', data: { id, name: 'Sara <b>' } })).toString('base64url')
      same('a friend: the link, the address around it, and the bare ID', [friendFrom(`psiphon://pair/${pair}`), friendFrom(` https://conduit.example/pair/${pair} `), friendFrom(id)], [{ id, name: 'Sara b' }, { id, name: 'Sara b' }, { id }])
      same('a friend: nothing else is taken', [friendFrom('psiphon://pair/abc'), friendFrom('hello'), friendFrom('vless://x')], [undefined, undefined, undefined])
      const dns = { domain: 't.example.com', key: 'cc28d4a12eb9d7df2693d8e19503ffba' }
      same('the DNS tunnel: its link carries it whole', dnsFrom(dnsLink(dns)), dns)
      const refused = (x: Parameters<typeof dnsFrom>[0]) => { try { dnsFrom(x); return false } catch { return true } }
      same('the DNS tunnel: nothing that could change its settings file', [refused({ domain: 't.example.com"]\nX', key: dns.key }), refused({ domain: dns.domain, key: 'a"\nLISTEN_IP = "0.0.0.0' }), refused('bridge://dns/e30'), refused('vless://x')], [true, true, true, true])
      same("Google's address or the bare ID", scriptIds('https://script.google.com/macros/s/AKfycbx12345678901234567890/exec AKfycbx12345678901234567890 x'), ['AKfycbx12345678901234567890'])
      const bash = spawnSync('bash', ['-n'], { input: dnsServerScript('t.example.com') })
      if (bash.error) ok('(no bash here to read the server script with)')
      else same("the server's script reads as bash", [bash.status, dnsServerScript('T.Example.com').includes('DOMAIN = ["t.example.com"]')], [0, true])

      // The gate before the Google relay: only the web may pass, the rest would leave past the VPN.
      const seen: string[] = []
      const relay = createServer((c) => {
        let step = 0
        c.on('error', () => undefined).on('data', (d) => {
          if (step === 0) (step = 1), c.write(Buffer.from([5, 0]))
          else if (step === 1) (step = 2), c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
          else seen.push(d.toString('latin1')), c.write('back')
        })
      })
      await new Promise<void>((r) => relay.listen(0, '127.0.0.1', r))
      const gate = new WebOnlyPort()
      const port = await gate.open((relay.address() as AddressInfo).port)
      const send = (to: number, first: Buffer) =>
        new Promise<string>((r) => {
          const host = Buffer.from('a.example')
          const c = connect(port, '127.0.0.1', () => c.write(Buffer.from([5, 1, 0])))
          let step = 0
          c.on('error', () => r('closed')).on('close', () => r('closed')).on('data', (d) => {
            if (step === 0) (step = 1), c.write(Buffer.concat([Buffer.from([5, 1, 0, 3, host.length]), host, Buffer.from([to >> 8, to & 255])]))
            else if (step === 1) d[1] ? (r(`refused ${d[1]}`), c.destroy()) : ((step = 2), c.write(first))
            else r(d.toString()), c.destroy()
          })
        })
      const hello = Buffer.from([0x16, 3, 1, 0, 5, 1, 0, 0, 1, 3])
      same('web pages pass, with nothing lost', [await send(443, hello), await send(80, Buffer.from('GET / HTTP/1.1\r\n')), seen], ['back', 'back', [hello.toString('latin1'), 'GET / HTTP/1.1\r\n']])
      same('Telegram on port 443, and any other port, do not', [await send(443, Buffer.from('ef0102030405', 'hex')), await send(80, hello), await send(5222, hello), seen.length], ['closed', 'closed', 'refused 2', 2])
      gate.close()
      relay.close()
    }
    {
      const now = 1e12
      const c = (kind: string): { hops: { kind: string }[]; name: string } => ({ hops: [{ kind }], name: kind })
      const all = ['tor', 'vpngate', 'dns', 'opera', 'psiphon', 'warp', 'server'].map(c) as Parameters<typeof emergencyOrder>[0]
      const order = (m: Parameters<typeof emergencyOrder>[1]) => emergencyOrder(all, m, now).map((x) => x.hops[0].kind)
      same('emergency mode: fast ways first, the ones for messages only later', order({ ok: {}, dead: {} }), ['warp', 'server', 'psiphon', 'opera', 'tor', 'dns', 'vpngate'])
      same('emergency mode: what worked here goes first, what just died last', order({ ok: { [hopsKey([{ kind: 'opera' }])]: now - 1000 }, dead: { [hopsKey([{ kind: 'warp' }])]: now - 1000 } }), ['opera', 'server', 'psiphon', 'tor', 'dns', 'vpngate', 'warp'])
      const stopped: string[] = []
      const raced = await raceWays(['warp', 'opera', 'psiphon'].map(c) as Parameters<typeof raceWays>[0], {
        staggerMs: 60, cancelled: () => false,
        open: async (x, halt) => {
          if (x.name === 'warp') await new Promise<void>((r) => { const t = setInterval(() => halt() && (clearInterval(t), r()), 10) })
          if (x.name === 'opera') throw new Error('blocked')
          return { port: 1, stop: async () => void stopped.push(x.name) }
        }
      })
      await new Promise((r) => setTimeout(r, 60))
      same('emergency mode: a slow one does not hold the next up, and is closed once another won', [raced?.way.name, stopped], ['psiphon', ['warp']])
    }
    {
      // Two parts of Bridge can end the same program at once (disconnecting while a connect gives up on it).
      const child = spawn(process.execPath, ['-e', 'setInterval(() => 0, 1000)'], { stdio: 'ignore' })
      await new Promise((r) => child.once('spawn', r))
      const both = Promise.all([killProcess(child), killProcess(child)]).then(() => 'ended')
      same('a program ended from two places at once: neither waits for ever', await Promise.race([both, new Promise((r) => setTimeout(() => r('waiting'), 5000))]), 'ended')
    }


    console.log('\nLinux:')
    // sing-box reads these as Go regular expressions; (?i) is the i flag here.
    const matches = (rule: string, path: string) => new RegExp(processPathRegex(rule).replace('(?i)', ''), 'i').test(path)
    same('a program, and not another beside it', [matches('/usr/bin/curl', '/usr/bin/curl'), matches('/usr/bin/curl', '/usr/bin/curl2'), matches('/usr/bin/curl', '/opt/usr/bin/curl')], [true, false, false])
    same('still itself after an update replaced it', matches('/usr/lib/firefox/firefox', '/usr/lib/firefox/firefox (deleted)'), true)
    same('a new version folder', matches('/home/me/.config/discord/0.0.71/Discord', '/home/me/.config/discord/0.0.102/Discord'), true)
    same('a snap after a refresh', [matches('/snap/firefox/4848/usr/lib/firefox/firefox', '/snap/firefox/5012/usr/lib/firefox/firefox'), matches('/snap/firefox/4848/usr/lib/firefox/firefox', '/snap/chromium/5012/usr/lib/firefox/firefox')], [true, false])
    same('an AppImage in its next folder', [matches('/tmp/.mount_TelegrAbCd12/usr/bin/tg', '/tmp/.mount_TelegrZz99Yy/usr/bin/tg'), matches('/tmp/.mount_TelegrAbCd12/usr/bin/tg', '/tmp/.mount_OtherrZz99Yy/usr/bin/tg')], [true, false])
    same('an AppImage picked as a file', matches('/home/me/Telegram.AppImage', '/tmp/.mount_TelegrZz99Yy/usr/bin/tg'), true)
    same('engines of an AppImage that crashed', withoutMount('/tmp/.mount_BridgeAbCd12/app/xray') === withoutMount('/tmp/.mount_BridgeXyZ987/app/xray'), true)
    same('file names of both systems', [fileName('/opt/a/b'), fileName('C:\\a\\b.exe')], ['b', 'b.exe'])
    same(
      'default routes, best first',
      parseDefaultRoutes('Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\nwlp2s0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0\neth0\t00000000\t0100000A\t0003\t0\t0\t100\t00000000\t0\t0\t0\neth0\t0000000A\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0\n'),
      [{ adapter: 'eth0', gateway: '10.0.0.1', metric: 100 }, { adapter: 'wlp2s0', gateway: '192.168.1.1', metric: 600 }]
    )
    same('DNS servers', [parseDnsServers('# 9.9.9.9\nnameserver 192.168.1.1\nnameserver fe80::1\n'), parseDnsServers('Link 2 (eth0): 10.0.0.1 1.1.1.1\n')], [['192.168.1.1'], ['10.0.0.1', '1.1.1.1']])
    same('a menu entry', parseMenuEntry('[Desktop Entry]\nType=Application\nName=Google Chrome\nName[fa]=x\nExec=/usr/bin/google-chrome-stable %U\nIcon=google-chrome\n[Desktop Action new]\nName=New\nExec=x\n'), { name: 'Google Chrome', icon: 'google-chrome', exec: '/usr/bin/google-chrome-stable', bundle: undefined })
    same('a snap and a hidden entry', [parseMenuEntry('[Desktop Entry]\nName=Firefox\nExec=env A=1 /snap/bin/firefox %u\n')?.bundle, parseMenuEntry('[Desktop Entry]\nName=X\nExec=x\nNoDisplay=true\n')], ['snap:firefox', undefined])
    same('a command with spaces', execWords('"/opt/My App/app" --x "a \\" b"'), ['/opt/My App/app', '--x', 'a " b'])
    same('desktops with a proxy setting', ['ubuntu:GNOME', 'X-Cinnamon', 'KDE', 'XFCE'].map((d) => proxyDesktop({ XDG_CURRENT_DESKTOP: d })), ['gnome', 'gnome', 'kde', undefined])
    for (const desktop of ['gnome', 'kde'] as const) {
      const set = setCommands(desktop, 2080)
      const before = { desktop, values: set.map(() => "'none'") }
      same(`${desktop}: the proxy is set, and put back by command and at the next sign-in`, [set.some((c) => c.join(' ').includes('2080')), restoreCommands(before).length > 0, cleanupScript(before, 2080, ['/tmp/x']).includes('2080')], [true, true, true])
    }
    same('Discord as a Flatpak', discordPipe(0, 'linux', { XDG_RUNTIME_DIR: '/run/user/1000' }).includes('/run/user/1000/app/com.discordapp.Discord/discord-ipc-0'), true)
    const assets = ['Bridge-1.0.0-linux-x86_64.AppImage', 'Bridge-1.0.0-linux-amd64.deb', 'Bridge.Setup.1.0.0.exe'].map((name) => ({ name }))
    same('updates', [pickAsset(assets, true, true).asset?.name, pickAsset(assets, true, false), pickAsset(assets.slice(2), true, true).none, pickAsset(assets, false, false).asset?.name], [assets[0].name, { asset: undefined, none: false }, true, assets[2].name])
    same("Linux's own version, from its files in a release tagged with Windows' one", [linuxVersionOf([{ name: 'Bridge.Setup.0.9.10.exe' }, { name: 'Bridge-0.1.0-linux-amd64.deb' }]), linuxVersionOf(assets.slice(2))], ['0.1.0', undefined])
    same('the permission is for bridge-tun alone', policy('a.b', '/x/bridge-tun').includes('exec.path">/x/bridge-tun<'), true)

    if (!WINDOWS) return
    console.log('\nProxy left on after a shutdown (on a scratch registry key, not the real proxy setting):')
    const longest = proxyCleanupCommand(65535)
    if (longest.length <= 260) ok(`fits Windows' RunOnce limit (${longest.length} of 260 characters)`)
    else fail('RunOnce limit', String(longest.length))
    const key = 'HKCU:\\Software\\BridgeSelftest'
    const ps = (script: string) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim()
    // Windows hands a RunOnce value to the command line as it is, so it runs here the same way.
    const atSignIn = (port: number) => spawnSync('cmd.exe', ['/c', proxyCleanupCommand(port, key)], { windowsVerbatimArguments: true, windowsHide: true })
    try {
      ps(`New-Item -Path '${key}' -Force | Out-Null; Set-ItemProperty '${key}' ProxyEnable 1; Set-ItemProperty '${key}' ProxyServer '127.0.0.1:2080'`)
      atSignIn(2081)
      if (ps(`(Get-ItemProperty '${key}').ProxyEnable`) === '1') ok('leaves a proxy alone that is not on its port')
      else fail('other proxy', 'turned off')
      atSignIn(2080)
      if (ps(`(Get-ItemProperty '${key}').ProxyEnable`) === '0') ok("turns off Bridge's own proxy")
      else fail("Bridge's proxy", 'still on')
    } finally {
      ps(`Remove-Item -Path '${key}' -Recurse -ErrorAction SilentlyContinue`)
    }
  })().finally(() => {
    rmSync(dir, { recursive: true, force: true })
    console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
    process.exit(failed ? 1 : 0)
  })
}
