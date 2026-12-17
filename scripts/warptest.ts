// Free WARP test. Offline part: the Aether command lines and log parsing. Live part (safe on a
// VPS): starts Bridge's core in proxy-only mode (no TUN, no system proxy) with the WARP
// server, sends real HTTPS and UDP traffic through the local proxy, checks cancelling a
// start, reconnecting with the saved WARP account and creating the account through one of
// the user's own servers, then stops. Needs internet access.
// Usage: tsx scripts/warptest.ts [--offline | --spare | --firefox | --wireguard]   (--spare: of the live part, only the hidden name and
// the spare tunnel; --firefox: only WARP through Firefox VPN)
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { Core } from '../src/main/core'
import { parseLink } from '../src/main/parser'
import { DEFAULT_SETTINGS } from '../src/main/store'
import { parseSniList, SNI_LIST_EVERY_MS, SNI_LIST_MAX, SNI_LIST_URLS, SniList } from '../src/main/snilist'
import { orderSniWays, sniVerdict, type SniWay, markFailedSnis, nameCutTunnel, sniFinderNames, SNI_FINDER_POOL, WARP_EARLY_DEATH_MS, cleanMasqueSnis, GOOL_RETRY_MS, markSnis, SNI_CUT_FORGET_MS, isHostName, isWarpConfig, MASQUE_SNIS, WARP_SNI_CANDIDATES, masqueSni, nextMasqueSni, WARP_STALLED, newWarpConfig, newWarpServer, parseWarpLine, parseWarpShareLink, WARP_EXIT_REFUSED, WARP_FIND_METHODS, WARP_IDENTITY_FILE, WARP_REGISTER_TRIES, WARP_STATE_FILE, waitForGool, waitForH3, warpArgs, warpExitCountry, warpGateway, warpMethods, warpReady, warpServerFromLink, warpShareLink, fastWay, forgetWay, knownWay, rememberWay, spareMethods, takeGateway, WARP_GATEWAYS, type WarpState } from '../src/main/warp'
import { h3Gateways, WARP_WG_IDENTITY_FILE, WARP_H3_ADDRESSES, WARP_H3_PORTS, WARP_FIREFOX_PEERS, psiphonArgs, rescueMethods, steadyFirst } from '../src/main/warp'
import { WARP_NO_WAY } from '../src/main/core'
import { FIREFOX_SIGN_IN, newFirefoxServer } from '../src/main/firefox'
import { currentNetwork, networkCode } from '../src/main/hello'
import { webPortsProxy, type WebPortsProxy } from './webports-proxy'
import { warpFullSpeedRegion, type WarpMethod } from '../src/shared/types'

const root = join(__dirname, '..')
let failed = 0
const check = (cond: boolean, msg: string) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${msg}`)
  if (!cond) failed++
}

/** The online list of server names: reading it, keeping the last good copy, and what a finder run goes through. */
async function sniListChecks() {
  console.log('The online SNI list')
  const twelve = Array.from({ length: 12 }, (_, i) => `site${i}.example.com`)
  check(parseSniList(`  Site0.Example.com \r\n# note\r\n\r\n${twelve.join('\r\n')}`).join() === twelve.join(), 'names are trimmed, lowercased and kept once, in order; other lines are dropped')
  check(parseSniList('<html><body>\nexample.com\nThis site is blocked\n</body></html>').length === 0, "a filter's page isn't the list")
  check(parseSniList(Array.from({ length: 900 }, (_, i) => `s${i}.example.com`).join('\n')).length === SNI_LIST_MAX, `at most ${SNI_LIST_MAX} names`)
  const bundled = join(root, 'resources', 'sni.txt')
  const shipped = parseSniList(readFileSync(bundled, 'utf8'))
  check(shipped.length >= 100 && shipped.length === readFileSync(bundled, 'utf8').split(/\r?\n/).filter((l) => l.trim()).length, `the copy that ships with the app has ${shipped.length} names, all of them valid`)
  const dir = mkdtempSync(join(tmpdir(), 'bridge-sni-'))
  try {
    const file = join(dir, 'core', 'sni-list.json')
    const list = new SniList(file, bundled)
    check(list.old() && list.names().join() === shipped.join(), 'the first run uses the copy that ships with the app')
    check(!(await list.refresh(async () => '<html>blocked</html>')) && list.old() && list.names().join() === shipped.join(), 'when neither address has the list, the copy stays')
    const asked: string[] = []
    const got = await list.refresh(async (url) => {
      asked.push(url)
      if (asked.length === 1) return new Promise<string>(() => undefined)
      return twelve.join('\n')
    }, 50)
    check(got && asked.join() === SNI_LIST_URLS.join() && list.names().join() === twelve.join(), 'an address that never answers gives way to the next')
    check(!list.old() && list.old(Date.now() + SNI_LIST_EVERY_MS + 1) && list.old(Date.now() - 60_000), 'a new copy is good for a day; one from the future is not')
    let again = 0
    await list.refresh(async () => (again++, ''))
    check(again === 0, 'and is not downloaded again meanwhile')
    writeFileSync(file, '{broken')
    check(list.names().join() === shipped.join(), 'a broken copy falls back to the one that ships with the app')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const hourAgo = Date.now() - 3_600_000
  const run = (state: object, own: string[] = []) => sniFinderNames(state, twelve, own).join()
  check(run({ sniWorking: ['worked.example.com'] }, ['mine.example.com']) === ['mine.example.com', 'worked.example.com', ...MASQUE_SNIS, ...twelve].join(), "the finder takes the user's names, the ones that worked, Bridge's own, then the list")
  const marks = { sniCut: { 'chatgpt.com': hourAgo, 'www.chess.com': hourAgo }, sniFailed: { 'site0.example.com': hourAgo, 'site1.example.com': Date.now() - SNI_CUT_FORGET_MS - 1 } }
  check(run(marks) === [...MASQUE_SNIS, ...twelve.slice(1)].join(), "names cut or failed lately are passed over, so the next run gets further, but Bridge's own are tried every time")
  check(run({ sniFailed: { 'site5.example.com': hourAgo } }, ['site5.example.com']).startsWith('site5.example.com,www.chess.com'), "and so are the user's own")
  const tally = (h2: [number, number], v6: [number, number]) => ({ h2: { ok: h2[0], bad: h2[1] }, 'h2-ipv6': { ok: v6[0], bad: v6[1] } })
  const both = () => ['h2', 'h2-ipv6'] as SniWay[]
  check(orderSniWays(both(), tally([0, 0], [0, 0])).join() === 'h2,h2-ipv6', 'a name is tried over IPv4 first')
  check(orderSniWays(both(), tally([0, 1], [0, 0])).join() === 'h2-ipv6,h2', 'once IPv4 failed a name, the next one starts over IPv6')
  check(orderSniWays(both(), tally([0, 2], [1, 3])).join() === 'h2-ipv6,h2' && orderSniWays(both(), tally([0, 6], [1, 3])).join() === 'h2-ipv6', 'where only IPv6 gets through (Hamrah-e Aval), IPv4 is soon left out')
  check(orderSniWays(both(), tally([0, 9], [0, 9])).length === 2 && orderSniWays(['h2'], tally([0, 9], [4, 0])).join() === 'h2', 'while neither carries a name, both are still tried')
  check(sniVerdict([true, true, false, true, true]) === 'works' && sniVerdict([true, true, true, true, false]) === 'cut' && sniVerdict([true, false, false, true]) === 'cut' && sniVerdict([]) === 'cut', 'one lost answer is not a cut; losing the last one, or two, is')
  check(run({ sniFailed: Object.fromEntries(twelve.map((n) => [n, hourAgo])) }) === [...MASQUE_SNIS, ...twelve].join(), 'with hardly any left, the run goes through all of them')
  check(sniFinderNames({}, []).length === new Set([...MASQUE_SNIS, ...SNI_FINDER_POOL]).size, "without any list, Bridge's own pool is used")
  const failed = markFailedSnis({ sniFailed: { 'a.example.com': hourAgo, 'b.example.com': hourAgo } }, ['c.example.com'], ['b.example.com'])
  check(Object.keys(failed ?? {}).join() === 'a.example.com,c.example.com', 'a name that works is no longer marked as failed')
  const now = Date.now()
  check(nameCutTunnel({ sni: 'a.com', wonAt: now - 20_000 }, now) && !nameCutTunnel({ sni: 'a.com', wonAt: now - WARP_EARLY_DEATH_MS }, now) && !nameCutTunnel({ wonAt: now }, now), 'a tunnel that dies soon after connecting was cut for its name; WireGuard has none')
  check(!nameCutTunnel({ sni: 'a.com', wonAt: now, indirect: true }, now) && nameCutTunnel({ sni: 'a.com', wonAt: now, indirect: true, stalled: true }, now), 'with Psiphon involved, only when Aether saw the traffic dropped')
}

/** A dead tunnel moves Free WARP to the next name before Bridge connects again (see recoverWarp in index.ts). */
function deadTunnelChecks() {
  console.log('A tunnel that dies early')
  const dataDir = mkdtempSync(join(tmpdir(), 'bridge-dead-'))
  try {
    const core = new Core({ singBox: '', rulesDir: '', dataDir })
    const inside = core as unknown as { wonWarp?: object; warpDir: string; writeWarpState(s: object): void; readWarpState(): { sni?: string; sniCut?: Record<string, number> } }
    mkdirSync(inside.warpDir, { recursive: true })
    const die = (sni: string, ago: number) => {
      inside.wonWarp = { sni, wonAt: Date.now() - ago }
      core.markDeadWarpName()
      return masqueSni(inside.readWarpState())
    }
    const [first, second] = MASQUE_SNIS
    check(die(first, 600_000) === first, 'one that lasted keeps its name')
    check(die(first, 20_000) === second && !!inside.readWarpState().sniCut?.[first], 'one that died within seconds is marked, and the next name is used')
    check(die(first, 20_000) === second, 'the name Bridge already moved to stays')
    const moves = [...MASQUE_SNIS.slice(1), ...MASQUE_SNIS.slice(0, 2)]
    check(moves.slice(1).every((next, i) => die(moves[i], 20_000) === next), 'with every name cut, it still moves on instead of coming back to the same one')
  } finally {
    rmSync(dataDir, { recursive: true, force: true })
  }
}

/** Hidden name, a gateway for each tunnel, what is remembered per network, and the spare's way. */
function hiddenAndSpareChecks() {
  console.log('Hidden name, gateways, networks and the spare tunnel')
  const args = warpArgs('h2-hidden', 1234, 'C:\\data\\aether.toml', '162.159.199.40:443', false, false, undefined, 'chatgpt.com', undefined, 4321).join(' ')
  check(args.includes('--masque --h2') && args.includes('--upstream socks5://127.0.0.1:4321') && args.includes('--masque-sni chatgpt.com'), `a hidden name goes through the relay: ${args}`)
  check(!warpArgs('h2', 1234, 'C:\\data\\aether.toml').includes('--upstream'), 'the other ways do not')
  check(WARP_GATEWAYS.length === 292 && new Set(WARP_GATEWAYS).size === 292 && !WARP_GATEWAYS.some((g) => /\.(1|2)$/.test(g)), `${WARP_GATEWAYS.length} gateways, without the ones Aether's scan starts with`)
  const used = new Map<string, number>()
  const got = Array.from({ length: 292 }, () => takeGateway(used))
  check(new Set(got).size === 292 && got.every((g) => g.endsWith(':443')), 'no two tunnels get the same gateway')
  check(WARP_GATEWAYS.includes(takeGateway(used).replace(':443', '')), 'once all were used, they are given out again')
  check(networkCode({ mac: 'aa:bb', adapter: 'Wi-Fi' }) === networkCode({ mac: 'aa:bb', adapter: 'Ethernet' }) && networkCode({ mac: 'aa:bb' }) !== networkCode({ mac: 'aa:cc' }) && networkCode({}) === undefined && !networkCode({ mac: 'aa:bb' })!.includes('aa'), 'a network is known by its router, and only a code of it is kept')
  const way = (method: WarpMethod, name = 'chatgpt.com', at = Date.now()) => ({ method, name, peer: '162.159.199.40:443', at })
  const auto = warpMethods({ method: 'auto' })
  const home = rememberWay({}, 'home', way('h2'))
  check(knownWay(home, 'home', auto)?.method === 'h2' && !knownWay(home, 'work', auto) && !knownWay(home, undefined, auto), 'the way that worked is used on that network only')
  check(!knownWay(home, 'home', ['h3']), 'and not when another method is chosen')
  const cut = { 'chatgpt.com': Date.now() - 60_000 }
  check(!knownWay({ ...home, sniCut: cut }, 'home', auto) && !!knownWay({ ...rememberWay({}, 'home', way('h2-hidden')), sniCut: cut }, 'home', auto), 'nor after its name was cut, unless the name is hidden')
  check(!knownWay({ ...home, sni: 'my.example.com', sniChosen: true }, 'home', auto), "the user's own name wins over the remembered one")
  let many: WarpState = {}
  for (let i = 0; i < 20; i++) many = rememberWay(many, `n${i}`, way('h2', 'chatgpt.com', i))
  check(Object.keys(many.networks!).length === 12 && !!many.networks!.n19 && !many.networks!.n0, 'the oldest networks are forgotten')
  check(!forgetWay(home, 'home').networks!.home, 'a way that failed is forgotten')
  const fast = { method: 'h2' as const, name: MASQUE_SNIS[0], peer: '162.159.199.40:443', mbps: 50, at: 1, net: 'home' }
  check(!!fastWay({ fast }, 'home') && !fastWay({ fast }, 'work') && !!fastWay({ fast: { ...fast, net: undefined } }, 'work'), "the speed finder's way is for the network it was measured on")
  check(spareMethods('h2', auto).join() === 'h2-hidden,h2' && spareMethods('h2-hidden', auto).join() === 'h2-hidden' && spareMethods('h3', ['h3']).join() === 'h3', 'the spare hides its name first; a method the user chose is kept')
  check(spareMethods('wireguard', auto).join() === 'h2-hidden,h3,h2' && !rescueMethods('wireguard', auto).includes('wireguard'), "WireGuard's spare is never a second WireGuard, which would share its account")
  check(!!knownWay({ ...rememberWay({}, 'home', way('wireguard')), sniCut: cut }, 'home', auto), 'WireGuard, which shows no name, is remembered whatever names were cut')
  const pairs = Array.from({ length: 200 }, () => h3Gateways())
  check(pairs.every(([a, b]) => a.split(':')[0] !== b.split(':')[0] && a.split(':')[1] !== b.split(':')[1]) && new Set(pairs.flat()).size === WARP_H3_ADDRESSES.length * WARP_H3_PORTS.length, 'HTTP/3 starts on two good addresses, each on another port')
  check(Array.from({ length: 100 }, () => h3Gateways('162.159.198.2:443')).every(([a, b]) => a.startsWith('162.159.199.1:') && !b.endsWith(':443')), 'a spare over HTTP/3 keeps off the gateway in use')
}

function offline() {
  hiddenAndSpareChecks()
  console.log('Command lines and logs')
  check(warpMethods({ method: 'auto' }).join(',') === 'h3,wireguard,h2,h2-fragment,h2-hidden,h2-ipv6,h3-ipv6', `Auto fastest races ${warpMethods({ method: 'auto' }).join(', ')}`)
  check(warpMethods({ method: 'auto-foreign' }).join(',') === 'gool,mim-h2,h3,wireguard,h2,h2-fragment,h2-hidden,h2-ipv6,h3-ipv6', `Auto exit outside Iran races ${warpMethods({ method: 'auto-foreign' }).join(', ')}`)
  check(WARP_FIND_METHODS.join(',') === 'gool,mim-h2,h3,wireguard,h2,h2-fragment,h2-hidden,h2-ipv6,h3-ipv6', `Find configs starts with ${WARP_FIND_METHODS.join(', ')}`)
  check(warpMethods({ method: 'wireguard' }).join(',') === 'wireguard', 'a chosen method runs alone')
  const mim = warpArgs('mim-h2', 1234, 'C:\\data\\aether.toml').join(' ')
  check(mim.includes('--mim --h2') && mim.includes('--exit-loc !IR') && mim.includes('--scan verified'), `MASQUE in MASQUE refuses an Iranian exit and keeps its hops apart: ${mim}`)
  check(warpArgs('mim', 1234, 'C:\\data\\aether.toml', '162.159.198.1:443').join(' ').includes('--mim-outer 162.159.198.1:443'), 'a saved MASQUE in MASQUE names its outer hop')
  check(warpArgs('h3', 1234, 'C:\\data\\aether.toml').join(' ').includes('--scan turbo'), 'a single hop still stops at the first gateway')
  check(warpGateway('[+] masque-in-masque ready: 162.159.198.69:1701 (outer) and 162.159.199.2:443 (inner)') === '162.159.198.69:1701', 'the outer hop is read from the log')
  const chained = warpArgs('h2', 1234, 'C:\\data\\aether.toml', undefined, false, false, { bin: 'C:\\pt\\psiphon-tunnel-core.exe', port: 5678, region: 'DE' }).join(' ')
  check(chained.includes('--psiphon --psiphon-bin C:\\pt\\psiphon-tunnel-core.exe --psiphon-bind 127.0.0.1:5678 --psiphon-region DE'), `Psiphon rides inside WARP on its own port: ${chained}`)
  check(!warpArgs('h2', 1234, 'C:\\data\\aether.toml').includes('--psiphon'), 'and only when asked for')
  const goolH3 = warpArgs('gool-h3', 1234, 'C:\\data\\aether.toml').join(' ')
  check(goolH3.includes('--gool --h3') && goolH3.includes('--exit-loc !IR'), `Gool over HTTP/3: ${goolH3}`)
  check(warpArgs('h2', 1234, 'C:\\data\\aether.toml', undefined, false, true).includes('--tls-verify') && !warpArgs('h2', 1234, 'C:\\data\\aether.toml').includes('--tls-verify'), 'only a received config has to verify its gateway')
  check(waitForH3({}) && !waitForH3({ h3MissedAt: Date.now() - 60_000 }), "Auto doesn't wait for HTTP/3 right after a miss")
  check(['h2', 'h3', 'gool', 'mim-h2', 'h2-ipv6'].every((m) => warpArgs(m as never, 1234, 'C:\\data\\aether.toml').join(' ').includes(`--masque-sni ${MASQUE_SNIS[0]}`)) && !warpArgs('wireguard', 1234, 'C:\\data\\aether.toml').includes('--masque-sni'), "MASQUE names Bridge's first name in its ClientHello; WireGuard has none")
  check(warpArgs('h2', 1234, 'C:\\data\\aether.toml', undefined, false, false, undefined, 'openai.com').join(' ').includes('--masque-sni openai.com'), 'the server name Bridge moved to is used')
  const handoff = { bin: 'C:\\pt\\psiphon-tunnel-core.exe', region: 'DE' }
  const fullSpeed = warpArgs('h3', 1234, 'C:\\data\\aether.toml', undefined, false, false, undefined, 'chatgpt.com', handoff).join(' ')
  check(fullSpeed.includes('--h3') && fullSpeed.includes('--handshake-via DE --psiphon-bin C:\\pt\\psiphon-tunnel-core.exe') && !fullSpeed.includes('--exit-loc'), 'a full-speed exit makes the HTTP/3 handshake through Psiphon in its country, which Aether also keeps the exit to')
  check(!warpArgs('h2', 1234, 'C:\\data\\aether.toml', undefined, false, false, undefined, 'chatgpt.com', handoff).includes('--handshake-via'), 'only HTTP/3 can move its handshake')
  const started = warpArgs('h3', 1234, 'C:\\data\\aether.toml', '162.159.198.2:443', false, false, undefined, 'chatgpt.com', { proxyPort: 10810 }).join(' ')
  check(started.includes('--handshake-via socks5://127.0.0.1:10810') && !/--upstream|--psiphon/.test(started), 'through Firefox VPN, only the handshake takes its proxy')
  const within = warpArgs('h2', 1234, 'C:\\data\\aether.toml', '162.159.199.60:443', false, false, undefined, 'chatgpt.com', undefined, 10810).join(' ')
  check(within.includes('--upstream socks5://127.0.0.1:10810') && !within.includes('--handshake-via'), 'or the whole tunnel does')
  const auto = warpMethods({ method: 'auto' })
  check(!knownWay(rememberWay({}, 'home', { method: 'h3', peer: '162.159.198.2:443', name: 'www.chess.com', firefox: 'start', at: Date.now() }), 'home', auto), 'a way through Firefox VPN that 0.8.8 remembered is ignored')
  check(rescueMethods('h2-hidden', auto).join() === 'h2-hidden,h2,h3,wireguard' && rescueMethods('h3', ['h3']).join() === 'h3', 'a dead tunnel without a spare: every fast way, or only the one the user chose')
  const cuts = new Map([['h2-hidden', [Date.now() - 60_000, Date.now()]], ['h2', [Date.now()]], ['h3', [Date.now() - 3_600_000, Date.now() - 3_600_000]]])
  check(steadyFirst(['h2-hidden', 'h2', 'h3'], cuts).join() === 'h2,h3,h2-hidden', 'a method cut twice lately goes last; one cut, or old ones, change nothing')
  const psi = psiphonArgs(1234, 10810, 'C:\\data\\fox', 'C:\\pt\\psi.exe', 'DE').join(' ')
  check(psi.includes('--psiphon-only --bind 127.0.0.1:1234 --upstream socks5://127.0.0.1:10810') && psi.includes('--psiphon-region DE') && !/--masque|--h[23]/.test(psi), 'Psiphon inside Firefox VPN runs without WARP')
  check(warpFullSpeedRegion('fast:DE') === 'DE' && warpFullSpeedRegion('DE') === undefined && warpFullSpeedRegion('fast:NL') === undefined && warpFullSpeedRegion('') === undefined, 'only Germany is a full-speed exit')
  check(masqueSni({}) === MASQUE_SNIS[0] && masqueSni({ sni: 'openai.com' }) === 'openai.com' && masqueSni({ sni: 'my-site.example.com' }) === 'my-site.example.com' && masqueSni({ sni: 'not a name' }) === MASQUE_SNIS[0], 'the saved server name is used, a typed one too, when it is a real host name')
  check(masqueSni({ sniWorking: ['gitlab.com'] }) === 'gitlab.com' && nextMasqueSni('gitlab.com', { sniWorking: ['gitlab.com', 'claude.ai'] }) === 'claude.ai' && nextMasqueSni('claude.ai', { sniWorking: ['gitlab.com', 'claude.ai'] }) === MASQUE_SNIS[0], 'names the network test found working come first, then Bridge\'s own')
  check(isHostName('www.canva.com') && !isHostName('chatgpt') && !isHostName('http://chatgpt.com') && WARP_SNI_CANDIDATES[0] === 'www.cloudflare.com', 'host names are checked; the test starts with Aether\'s default to show whether it is blocked')
  const [one, two, three] = MASQUE_SNIS
  check(nextMasqueSni(one) === two && nextMasqueSni(MASQUE_SNIS[MASQUE_SNIS.length - 1]) === MASQUE_SNIS[0], 'the names are tried in turn, then from the start')
  const hourAgo = Date.now() - 3_600_000
  check(nextMasqueSni(one, { sniCut: { [two]: hourAgo } }) === three, 'a name the firewall cut lately is passed over')
  check(nextMasqueSni(one, { sniCut: { [two]: Date.now() - SNI_CUT_FORGET_MS - 1000 } }) === two, 'and gets its turn again after a while')
  check(nextMasqueSni(one, { sniCut: Object.fromEntries(MASQUE_SNIS.slice(1).map((n) => [n, hourAgo])) }) === two, 'with every other name cut, the next one is still tried')
  check(cleanMasqueSnis({ sniCut: { [one]: hourAgo } }).join() === MASQUE_SNIS.slice(1).join(), 'the clean names leave out the cut ones')
  const marks = markSnis({ sniCut: { 'openai.com': hourAgo, 'old.example': Date.now() - SNI_CUT_FORGET_MS - 1 } }, ['chatgpt.com'], ['openai.com'])
  check(!!marks?.['chatgpt.com'] && !marks['openai.com'] && !marks['old.example'], 'a test marks the names it saw cut, clears the ones that carried traffic and forgets old marks')
  check(WARP_STALLED.test('[h2] keepalive ping failed: broken pipe') && WARP_STALLED.test('[h2] data-plane validation timed out; edge accepts control but drops traffic') && !WARP_STALLED.test('[+] socks5 server listening on 127.0.0.1:1234'), 'a tunnel losing its traffic is spotted in the log')
  shareLinks()
  const args = warpArgs('h2-ipv6', 1234, 'C:\\data\\aether.toml')
  check(args.includes('--h2') && args.includes('-6') && args.join(' ').includes('--bind 127.0.0.1:1234'), `h2-ipv6 args: ${args.join(' ')}`)
  check(!args.includes('--exit-loc'), 'plain methods accept any exit')
  const gool = warpArgs('gool', 1234, 'C:\\data\\aether.toml').join(' ')
  check(gool.includes('--gool --h2') && gool.includes('--exit-loc !IR'), `gool refuses Iranian exits: ${gool}`)
  check(warpExitCountry('[+] masque exit: 104.28.214.161, IR via FRA, 316ms to cloudflare, warp on') === 'IR', 'exit country read from the log')
  check(!warpReady('[+] socks5 server listening on 127.0.0.1:52859', 21819), "gool's internal port is not taken for the real one")
  const line = parseWarpLine('[2026-11-01T13:44:28.292Z INFO  aether::socks] [+] socks5 server listening on 127.0.0.1:21819')
  check(line.level === 'info' && line.text.startsWith('[+] socks5') && warpReady(line.text, 21819), 'ready line parsed')
  check(parseWarpLine('[2026-11-01T13:44:28.292Z WARN  aether] [-] gateway lost').level === 'warn', 'warn level parsed')
  const now = Date.now()
  check(waitForGool({}, now), 'Auto waits for Gool when it has no history')
  check(!waitForGool({ goolMissedAt: now - 60_000 }, now), "Auto doesn't wait for Gool right after a miss")
  check(warpGateway('[+] using cloudflare edge 162.159.198.131:443') === '162.159.198.131:443', 'gateway read from the log')
  check(WARP_EXIT_REFUSED.test('[-] exit location IR rejected (exit must not be in IR)') && !WARP_EXIT_REFUSED.test('[+] exit location DE accepted (exit must not be in IR)'), 'a refused exit is spotted')
  const peerArgs = warpArgs('gool', 1234, 'C:\\data\\aether.toml', '162.159.198.131:443').join(' ')
  check(peerArgs.includes('--peer 162.159.198.131:443'), `a saved config names its gateway: ${peerArgs}`)
  const cfg = newWarpConfig({ method: 'h2', peer: '162.159.198.183:443', exit: 'IR', readyMs: 6800 })
  check(isWarpConfig(cfg) && !isWarpConfig(newWarpServer()) && warpMethods(cfg.warp).join() === 'h2', `saved config: ${cfg.name}`)
  check(waitForGool({ goolMissedAt: now - GOOL_RETRY_MS }, now), `Auto waits for Gool again after ${GOOL_RETRY_MS / 3_600_000} h`)
}

/** Share links carry a made-up account here; none of these lines reach Cloudflare. */
function shareLinks() {
  console.log('Share links')
  const identity = ['device_id = "d"', 'access_token = "t"', 'cert_pem = """', '-----BEGIN CERTIFICATE-----', 'AAAA', '-----END CERTIFICATE-----', '"""', 'key_pem = """', '-----BEGIN PRIVATE KEY-----', 'BBBB', '-----END PRIVATE KEY-----', '"""', 'ipv4 = "172.16.0.2"', ''].join('\n')
  const link = warpShareLink({ method: 'h2', peer: '162.159.198.125:443', exit: 'DE', readyMs: 900, downMbps: 90 }, identity, 'Free WARP · سرور من')
  const back = parseWarpShareLink(link)
  check(link.startsWith('bridge://warp?') && link.length < 2000, `a link fits a chat message (${link.length} characters)`)
  check(back.identity === identity && back.warp.method === 'h2' && back.warp.peer === '162.159.198.125:443' && back.warp.exit === 'DE' && !!back.warp.shared, 'method, gateway, exit and account come back')
  check(back.name === 'Free WARP · سرور من', 'the name survives')
  const parsed = parseLink(link)
  check(parsed.engine === 'aether' && isWarpConfig(parsed) && parsed.link === link && !JSON.stringify(parsed.warp).includes('BBBB'), 'it imports as a WARP config, with the account only in its link')
  check(!isWarpConfig(warpServerFromLink(warpShareLink({ method: 'auto' }, identity, 'x'))), 'a link with no gateway finds its way each time')
  check(parseWarpShareLink(warpShareLink({ method: 'h2-ipv6', peer: '[2606:4700:d0::a29f:c001]:443' }, identity, 'x')).warp.peer?.startsWith('[2606:4700:') === true, "Cloudflare's IPv6 gateways are accepted")
  const refused = (what: string, make: () => string, word: string) => {
    try {
      parseWarpShareLink(make())
      check(false, `refused: ${what}`)
    } catch (e) {
      check(String(e).includes(word), `refused: ${what}`)
    }
  }
  const tamper = (from: string, to: string) => () => link.replace(from, to)
  refused('a gateway that is not Cloudflare', tamper('p=162.159.198.125', 'p=203.0.113.10'), 'outside Cloudflare')
  refused('a gateway on an IPv6 address that is not Cloudflare', tamper('p=162.159.198.125%3A443', 'p=%5B2001%3Adb8%3A%3A1%5D%3A443'), 'outside Cloudflare')
  refused('a gateway with an impossible port', tamper('%3A443', '%3A99999'), 'outside Cloudflare')
  refused('an unknown method', tamper('m=h2', 'm=evil'), 'unknown method')
  refused('an exit that is not a country', tamper('x=DE', 'x=..%2F..'), 'exit country')
  refused('a damaged account', () => link.replace(/a=[^#&]+/, 'a=AAAA'), 'damaged')
  refused('an account with fields of its own', () => warpShareLinkRaw(`${identity}evil = "x"\n`), 'unknown field')
  refused('an account with no private key', () => warpShareLinkRaw('device_id = "d"\naccess_token = "t"\ncert_pem = "c"\n'), 'missing key_pem')
  const big = deflateRawSync(Buffer.alloc(1_000_000, 'a')).toString('base64url')
  refused('an account that unpacks to something huge', () => `bridge://warp?m=h2&a=${big}`, 'damaged')
}

/** A link built by hand, because warpShareLink() refuses to make these. */
function warpShareLinkRaw(identity: string): string {
  return `bridge://warp?m=h2&a=${deflateRawSync(identity).toString('base64url')}`
}

function curlTrace(port: number): Promise<string> {
  return new Promise((resolve) => {
    execFile('curl', ['-s', '-m', '15', '-x', `http://127.0.0.1:${port}`, 'https://www.cloudflare.com/cdn-cgi/trace'], (_e, out) => resolve(String(out || '')))
  })
}

/** One DNS query for example.com to 1.1.1.1, as UDP through the local SOCKS5 proxy (UDP ASSOCIATE). */
function udpDnsViaSocks(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const tcp = connect({ host: '127.0.0.1', port })
    const udp = createSocket('udp4')
    const done = (ok: boolean) => {
      tcp.destroy()
      udp.close()
      resolve(ok)
    }
    const timer = setTimeout(() => done(false), 10000)
    let step = 0
    tcp.on('connect', () => tcp.write(Buffer.from([5, 1, 0])))
    tcp.on('data', (d) => {
      if (step++ === 0) return tcp.write(Buffer.from([5, 3, 0, 1, 0, 0, 0, 0, 0, 0]))
      const relayPort = d.readUInt16BE(8)
      const query = Buffer.from('abcd01000001000000000000076578616d706c6503636f6d0000010001', 'hex')
      const header = Buffer.from([0, 0, 0, 1, 1, 1, 1, 1, 0, 53])
      udp.on('message', (m) => {
        clearTimeout(timer)
        done(m.length > 10 + 12 && m.subarray(10, 12).toString('hex') === 'abcd')
      })
      udp.send(Buffer.concat([header, query]), relayPort, '127.0.0.1')
    })
    tcp.on('error', () => done(false))
  })
}

function aetherProcesses(): number {
  try {
    return execFileSync('tasklist', ['/FI', 'IMAGENAME eq aether.exe', '/NH']).toString().split('\n').filter((l) => /aether\.exe/i.test(l)).length
  } catch {
    return -1
  }
}

async function live() {
  const dataDir = mkdtempSync(join(tmpdir(), 'bridge-warptest-'))
  const core = new Core({
    singBox: join(root, 'resources', 'core', 'sing-box.exe'),
    aether: join(root, 'resources', 'aether', 'aether.exe'),
    rulesDir: join(root, 'resources', 'rules'),
    dataDir,
    manageSystemProxy: false
  })
  const port = 20000 + Math.floor(Math.random() * 20000)
  const settings = { ...DEFAULT_SETTINGS, mode: 'proxy-only' as const, mixedPort: port }
  const warp = newWarpServer()
  const before = aetherProcesses()

  console.log('Connect (proxy-only mode, nothing on the system changes)')
  const t0 = Date.now()
  await core.start(warp, settings, [])
  check(core.status.state === 'running', `running after ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  const won = core.logs.find((l) => /Free WARP connected with/.test(l.text))?.text
  check(!!won, won || 'no "connected with" line')
  check(/HTTP\/3/.test(won || ''), 'Auto fastest picked HTTP/3')
  check(existsSync(join(dataDir, 'warp', WARP_IDENTITY_FILE)), 'WARP account saved')
  check(aetherProcesses() === before + 1, 'only the winning aether.exe is left running')
  const trace = await curlTrace(port)
  check(/warp=(on|plus)/.test(trace), `HTTPS through WARP: ${trace.match(/ip=\S+|loc=\S+|warp=\S+/g)?.join(' ') || 'no answer'}`)
  check(await udpDnsViaSocks(port), 'UDP (DNS) through WARP')
  await core.checkHealth()
  check(!!core.status.health?.server?.ok, `health check through WARP: ${core.status.health?.server?.latency ?? core.status.health?.server?.error} ms`)
  check((await core.testLatency([warp], settings.testUrl)).size === 0, 'latency test skips the WARP server')
  await core.stop()
  check(core.status.state === 'stopped' && aetherProcesses() === before, 'stopped, aether.exe gone')

  console.log('Disconnect while connecting')
  const starting = core.start(warp, settings, []).then(
    () => 'resolved',
    (e) => `threw ${e}`
  )
  await new Promise((r) => setTimeout(r, 800))
  await core.stop()
  const outcome = await starting
  check(outcome === 'resolved' && core.status.state === 'stopped' && !core.status.error, `start ended quietly (${outcome}, ${core.status.state})`)
  await new Promise((r) => setTimeout(r, 500))
  check(aetherProcesses() === before, 'no aether.exe left behind')

  console.log('Reconnect with the saved account, exit outside Iran')
  const foreign = { ...warp, warp: { method: 'auto-foreign' as const } }
  const mark = core.logs.length
  await core.start(foreign, settings, [])
  check(core.status.state === 'running', 'running again')
  check(!core.logs.slice(mark).some((l) => /creating a WARP account/.test(l.text)), 'no new WARP account was made')
  check(core.logs.slice(mark).some((l) => /Free WARP connected with Gool/.test(l.text)), 'it picked Gool')
  check(/warp=(on|plus)/.test(await curlTrace(port)), 'HTTPS through Gool')
  const stateFile = join(dataDir, 'warp', WARP_STATE_FILE)
  check(!JSON.parse(readFileSync(stateFile, 'utf8')).goolMissedAt, 'Gool connected, so no miss is remembered')
  await core.stop()

  console.log('Reconnect right after Gool missed')
  writeFileSync(stateFile, JSON.stringify({ goolMissedAt: Date.now() }))
  const mark2 = core.logs.length
  const t1 = Date.now()
  await core.start(foreign, settings, [])
  check(core.status.state === 'running', `running after ${((Date.now() - t1) / 1000).toFixed(1)} s`)
  check(core.logs.slice(mark2).some((l) => /Gool didn't get through recently/.test(l.text)), 'Auto took the first way that works, without waiting')
  check(!core.logs.slice(mark2).some((l) => /waiting up to/.test(l.text)), 'no 30 s wait for Gool')

  console.log('Share links, made while connected')
  const ownBefore = readFileSync(join(dataDir, 'warp', WARP_IDENTITY_FILE), 'utf8')
  const sentWhileOn = await core.shareWarpLink(warp)
  const sent = parseWarpShareLink(sentWhileOn)
  check(sent.identity !== ownBefore && !sent.identity.includes(ownBefore.match(/device_id = "([^"]+)"/)?.[1] ?? 'none'), 'the link has its own account, not this one')
  check(readFileSync(join(dataDir, 'warp', WARP_IDENTITY_FILE), 'utf8') === ownBefore, "this PC's account is untouched")
  check(!existsSync(join(dataDir, 'warp', 'share-x')) && !readdirSync(join(dataDir, 'warp')).some((f) => f.startsWith('share-')), 'no copy of the account is left on disk')

  console.log('Find configs')
  let refused = ''
  await core.findWarpConfigs().catch((e) => (refused = String(e)))
  check(/Disconnect first/.test(refused), 'refused while connected')
  await core.stop()
  const t2 = Date.now()
  const found = await core.findWarpConfigs()
  check(found.length > 0, `${found.length} found in ${((Date.now() - t2) / 1000).toFixed(1)} s: ${found.map((f) => `${f.method}@${f.peer} ${f.exit ?? '?'}`).join(', ')}`)
  check(
    found.every((f) => (f.method === 'h2-ipv6' ? /^\[[0-9a-f:]+\]:\d+$/i : /^\d+\.\d+\.\d+\.\d+:\d+$/).test(f.peer)),
    'each config has a gateway of its own kind (IPv6 for the IPv6 method)'
  )
  check(found.every((f) => !!f.exit), 'each config knows its exit country')
  check(found.every((f) => (f.downMbps ?? 0) > 0), `each config has a measured speed: ${found.map((f) => `${f.method} ${f.downMbps}/${f.upMbps}`).join(', ')}`)
  check(new Set(found.map((f) => `${f.method}@${f.peer}`)).size === found.length, 'no config appears twice')
  check(found.length >= 3, `more than one per way: ${found.length} from ${new Set(found.map((f) => f.method)).size} ways`)
  check(aetherProcesses() === before, 'no aether.exe left after finding configs')

  console.log('A config received as a link, on a PC with no WARP account')
  const friendDir = mkdtempSync(join(tmpdir(), 'bridge-warptest-friend-'))
  const friend = new Core({
    singBox: join(root, 'resources', 'core', 'sing-box.exe'),
    aether: join(root, 'resources', 'aether', 'aether.exe'),
    rulesDir: join(root, 'resources', 'rules'),
    dataDir: friendDir,
    manageSystemProxy: false
  })
  for (const method of ['h2', 'h3', 'gool'] as const) {
    const source = found.find((f) => f.method === method)
    if (!source) {
      console.log(`  skip ${method}: not found on this network`)
      continue
    }
    const got = parseLink(await core.shareWarpLink(newWarpConfig(source)))
    const markF = friend.logs.length
    const tF = Date.now()
    await friend.start(got, settings, [])
    check(friend.status.state === 'running', `${method}: running after ${((Date.now() - tF) / 1000).toFixed(1)} s`)
    check(!friend.logs.slice(markF).some((l) => /creating a WARP account/.test(l.text)), `${method}: no sign-up needed`)
    check(friend.logs.slice(markF).some((l) => l.text.includes(`saved gateway ${source.peer}`)) && !friend.logs.slice(markF).some((l) => /didn't answer/.test(l.text)), `${method}: the gateway passed the certificate check`)
    check(/warp=(on|plus)/.test(await curlTrace(port)), `${method}: HTTPS through WARP`)
    await friend.stop()
    friend.removeSharedWarpAccount(got.id)
    check(!existsSync(join(friendDir, 'warp', 'shared', got.id)), `${method}: deleting the config removes its account`)
  }
  check(!existsSync(join(friendDir, 'warp', WARP_IDENTITY_FILE)), 'the receiving PC never made an account of its own')

  console.log('A received config whose gateway fails on this network')
  const movedTo: { peer?: string; method?: string } = {}
  friend.onWarpPeer = (_id, peer, method) => Object.assign(movedTo, { peer, method })
  const sentBad = await core.shareWarpLink(newWarpServer())
  const a = new URL(sentBad.split('#')[0]).searchParams.get('a')
  // A gateway inside Cloudflare's range that serves nothing, as a blocked one looks.
  const moving = parseLink(`bridge://warp?m=gool&p=162.159.0.1:9&a=${a}`)
  await friend.start(moving, settings, [])
  check(friend.status.state === 'running', 'still connects')
  check(movedTo.method !== 'gool' && !!movedTo.peer, `it moved to the fastest way here: ${movedTo.method} on ${movedTo.peer}`)
  await friend.stop()
  rmSync(friendDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })

  console.log('Connect with a saved config')
  const best = found.find((f) => f.method === 'gool') ?? found[0]
  if (best) {
    const config = newWarpConfig(best)
    const mark3 = core.logs.length
    const t3 = Date.now()
    await core.start(config, settings, [])
    check(core.status.state === 'running', `running after ${((Date.now() - t3) / 1000).toFixed(1)} s`)
    check(core.logs.slice(mark3).some((l) => l.text.includes(`saved gateway ${best.peer}`)), 'used the saved gateway, no scan')
    check(!core.logs.slice(mark3).some((l) => /scan mode=/.test(l.text)), 'Aether did not scan')
    check(/warp=(on|plus)/.test(await curlTrace(port)), 'HTTPS through WARP')
    await core.stop()
  }

  console.log('A saved gateway that stopped answering')
  const dead = newWarpConfig({ method: 'h2', peer: '192.0.2.1:443', readyMs: 0 })
  let moved: string | undefined
  core.onWarpPeer = (_id, peer) => (moved = peer)
  const mark4 = core.logs.length
  await core.start(dead, settings, [])
  check(core.status.state === 'running', 'still connects (scanned for another gateway)')
  check(core.logs.slice(mark4).some((l) => /saved gateway didn't answer/.test(l.text)), 'logged the dead gateway')
  check(!!moved && moved !== '192.0.2.1:443', `the config was updated to ${moved}`)
  await core.stop()
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

/**
 * The WARP account made through one of the user's own servers (for networks that block
 * Cloudflare's WARP service). A local shadowsocks server stands in for the user's server, and
 * only the "through your own server" way is tried.
 */
async function viaOwnServer() {
  console.log('Account through your own server')
  const dataDir = mkdtempSync(join(tmpdir(), 'bridge-warptest-via-'))
  const ssPort = 20000 + Math.floor(Math.random() * 20000)
  const ssConfig = join(dataDir, 'ss-server.json')
  writeFileSync(
    ssConfig,
    JSON.stringify({
      log: { level: 'info' },
      inbounds: [{ type: 'shadowsocks', listen: '127.0.0.1', listen_port: ssPort, method: 'aes-128-gcm', password: 'bridge-test' }],
      outbounds: [{ type: 'direct' }]
    })
  )
  let ssLog = ''
  const ss = spawn(join(root, 'resources', 'core', 'sing-box.exe'), ['run', '-c', ssConfig], { windowsHide: true })
  ss.stdout.on('data', (d) => (ssLog += d))
  ss.stderr.on('data', (d) => (ssLog += d))
  await new Promise((r) => setTimeout(r, 1000))

  const tries = WARP_REGISTER_TRIES.splice(0)
  WARP_REGISTER_TRIES.push(...tries.filter((t) => t.via))
  const core = new Core({
    singBox: join(root, 'resources', 'core', 'sing-box.exe'),
    aether: join(root, 'resources', 'aether', 'aether.exe'),
    rulesDir: join(root, 'resources', 'rules'),
    dataDir,
    manageSystemProxy: false
  })
  const own = parseLink(`ss://${Buffer.from('aes-128-gcm:bridge-test').toString('base64')}@127.0.0.1:${ssPort}#My server`)
  const port = 20000 + Math.floor(Math.random() * 20000)
  const settings = { ...DEFAULT_SETTINGS, mode: 'proxy-only' as const, mixedPort: port }

  // No own server: a clear error.
  const noServer = await core.start(newWarpServer(), settings, []).then(
    () => '',
    (e) => String(e)
  )
  check(/could not create a WARP account/.test(noServer) && /your own servers/.test(noServer), 'without an own server: clear error')

  core.warpHelper = () => own
  await core.start(newWarpServer(), settings, [])
  check(core.logs.some((l) => /using "My server" to reach/.test(l.text)), 'the account went through the own server')
  check(/cloudflare/i.test(ssLog), 'the own server carried the WARP API call')
  check(existsSync(join(dataDir, 'warp', WARP_IDENTITY_FILE)) && core.status.state === 'running', 'account created and WARP connected')
  check(/warp=(on|plus)/.test(await curlTrace(port)), 'HTTPS through WARP')
  await core.stop()
  WARP_REGISTER_TRIES.splice(0, WARP_REGISTER_TRIES.length, ...tries)
  await new Promise<void>((r) => {
    ss.once('exit', () => r())
    ss.kill()
  })
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

function processes(image: string): number {
  return execFileSync('tasklist', ['/FI', `IMAGENAME eq ${image}`, '/NH']).toString().toLowerCase().split('\n').filter((l) => l.startsWith(image)).length
}

/** The hidden name, the spare tunnel and the way remembered for a network, with real tunnels. */
async function liveSpare() {
  const dataDir = mkdtempSync(join(tmpdir(), 'bridge-warptest-spare-'))
  const core = new Core({
    singBox: join(root, 'resources', 'core', 'sing-box.exe'),
    aether: join(root, 'resources', 'aether', 'aether.exe'),
    hello: join(root, 'resources', 'hello', 'bridge-hello.exe'),
    psiphon: join(root, 'resources', 'aether', 'pt', 'psiphon-tunnel-core.exe'),
    rulesDir: join(root, 'resources', 'rules'),
    dataDir,
    manageSystemProxy: false
  })
  const inside = core as unknown as { wonWarp?: { child: { pid: number }; method: string }; spareWarp?: { method: string; peer: string } }
  const port = 20000 + Math.floor(Math.random() * 20000)
  const settings = { ...DEFAULT_SETTINGS, mode: 'proxy-only' as const, mixedPort: port }
  const warp = newWarpServer()
  const until = async (what: () => boolean, s: number) => {
    const t = Date.now()
    while (!what() && Date.now() - t < s * 1000) await new Promise((r) => setTimeout(r, 200))
    return what() ? (Date.now() - t) / 1000 : undefined
  }
  const said = (re: RegExp, from = 0) => core.logs.slice(from).some((l) => re.test(l.text))
  const works = async () => /warp=(on|plus)/.test(await curlTrace(port))
  const kill = (pid: number) => execFileSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore' })
  const relayOf = (pid: number) => {
    // The relay the tunnel's aether.exe was told to use, by the port on its command line.
    const ps = (c: string) => execFileSync('powershell', ['-NoProfile', '-Command', c]).toString().trim()
    const relayPort = ps(`(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`).match(/--upstream socks5:\/\/127\.0\.0\.1:(\d+)/)?.[1]
    return relayPort ? Number(ps(`(Get-NetTCPConnection -State Listen -LocalPort ${relayPort}).OwningProcess`)) : undefined
  }
  const [aethers, relays] = [processes('aether.exe'), processes('bridge-hello.exe')]
  try {
    console.log('A spare tunnel, and the way that works')
    await core.start(warp, settings, [])
    check(core.status.state === 'running' && (await works()), `connected with ${inside.wonWarp?.method}`)
    const ready = await until(() => !!inside.spareWarp, 60)
    check(ready !== undefined && inside.spareWarp?.method === 'h2-hidden', `a spare with a hidden name is ready after ${ready?.toFixed(0)} s, via ${inside.spareWarp?.peer}`)
    check((await until(() => said(/keeps working here/), 75)) !== undefined, 'after a minute the way is remembered')
    check(!!inside.spareWarp && processes('aether.exe') === aethers + 2 && processes('bridge-hello.exe') === relays + 1, 'both tunnels are still up')

    const startedAt = core.status.startedAt
    kill(inside.wonWarp!.child.pid)
    const moved = await until(() => inside.wonWarp?.method === 'h2-hidden', 20)
    check(moved !== undefined && core.status.state === 'running' && core.status.startedAt === startedAt && (await works()), `the tunnel's program killed: apps are on the spare after ${moved?.toFixed(1)} s, without reconnecting`)

    const again = await until(() => !!inside.spareWarp, 60)
    check(again !== undefined, `a new spare after ${again?.toFixed(0)} s`)
    await new Promise((r) => setTimeout(r, 3000))
    const mark = core.logs.length
    const first = inside.wonWarp!
    const relay = relayOf(first.child.pid)
    if (relay) kill(relay)
    const cut = await until(() => inside.wonWarp !== first, 30)
    check(!!relay && cut !== undefined && core.status.startedAt === startedAt && (await works()), `the tunnel cut on the way: apps are on the spare after ${cut?.toFixed(1)} s (${core.logs.slice(mark).find((l) => /so apps move to the spare/.test(l.text))?.text})`)
    await core.stop()
    check((await until(() => processes('aether.exe') === aethers && processes('bridge-hello.exe') === relays, 10)) !== undefined, 'nothing is left running')

    console.log('A name search of its own while connected')
    const search = core as unknown as {
      diagnoseWarp(only: undefined, on: (d: { names: { state: string }[]; hopeless?: boolean; error?: string }) => void, find: boolean, background: boolean): Promise<{ names: { state: string }[]; hopeless?: boolean; error?: string }>
      testWarpNameOver(way: string, n: { state: string }, emit: () => void, ms: number): Promise<void>
      launchWarpApart(method: string, port: number, opts: object): Promise<{ stalled?: boolean }>
      launchWarp(method: string, port: number, opts: { fresh?: boolean }): Promise<unknown>
      dropSpare(why: string, blame?: boolean): void
      scanningWarp: boolean
      diagnosisHalted: boolean
    }
    const suspend = (pid: number) =>
      execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Name N -Namespace W -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);'; [W.N]::NtSuspendProcess((Get-Process -Id ${pid}).Handle)`], { stdio: 'ignore' })
    // A network like the user's: the test tunnels are cut after a while, whatever the name, and a hidden name doesn't help.
    const [over, launch] = [search.testWarpNameOver, search.launchWarp]
    let [now, most, holdMs] = [0, 0, 3000]
    search.testWarpNameOver = async (_way, n) => {
      most = Math.max(most, ++now)
      for (let i = 0; i < holdMs / 100 && !search.diagnosisHalted; i++) await new Promise((r) => setTimeout(r, 100))
      now--
      n.state = search.diagnosisHalted ? 'waiting' : 'cut'
    }
    search.launchWarp = async (method, p, opts) => {
      if (opts.fresh) throw new Error('blocked here')
      return launch.call(core, method, p, opts)
    }
    const find = () => search.diagnoseWarp(undefined, () => undefined, true, true)
    await core.start(warp, settings, [])
    const gaveUp = await find()
    check(!!gaveUp.hopeless && most === 2 && gaveUp.names.length <= 8, `names that are all cut: it gives up after ${gaveUp.names.length}, ${most} at once`)
    holdMs = 60_000
    search.dropSpare('test', false)
    const long = find()
    check((await until(() => !!inside.spareWarp, 40)) !== undefined && search.scanningWarp, 'a spare is opened while it runs')
    const since = core.status.startedAt
    const used = inside.wonWarp!
    search.dropSpare('test', false)
    suspend(used.child.pid)
    const rescued = await until(() => inside.wonWarp !== used, 40)
    check(rescued !== undefined && core.status.startedAt === since && (await works()), `the tunnel in use dies: working again after ${rescued?.toFixed(1)} s without reconnecting`)
    check((await long).error === 'Stopped' && said(/stopped, because the tunnel in use/), 'and the search has made way')
    const other = find()
    await new Promise((r) => setTimeout(r, 3000))
    await core.start(warp, settings, [])
    check(core.status.state === 'running' && (await other).error === 'Stopped' && (await works()), 'connecting again during a search works')
    search.testWarpNameOver = over
    search.launchWarp = launch
    const apart = search.launchWarpApart
    search.launchWarpApart = async (m, p, o) => {
      const w = await apart.call(core, m, p, o)
      setTimeout(() => (w.stalled = true), 4000)
      return w
    }
    const cutName = { name: 'www.chess.com', state: 'running' }
    Object.assign(core, { diagnosisState: 'running', diagnosisStopped: false })
    await search.testWarpNameOver('h2', cutName, () => undefined, 30_000)
    check(cutName.state === 'cut', 'a test tunnel that was cut once counts as cut, even if it comes back by itself')
    search.launchWarpApart = apart
    await core.stop()
    check((await until(() => processes('aether.exe') === aethers && processes('bridge-hello.exe') === relays, 10)) !== undefined, 'nothing is left running')

    console.log('Connecting again on the same network')
    const stateFile = join(dataDir, 'warp', WARP_STATE_FILE)
    const read = () => JSON.parse(readFileSync(stateFile, 'utf8')) as WarpState
    const [net] = Object.keys(read().networks ?? {})
    const hidden = { method: 'h2-hidden' as const, name: 'www.chess.com', peer: '162.159.199.40:443', style: 1 as const, at: Date.now() }
    const reconnect = async (way: object) => {
      writeFileSync(stateFile, JSON.stringify({ ...read(), networks: { [(await currentNetwork(join(root, 'resources', 'hello', 'bridge-hello.exe')))!]: way } }))
      const m = core.logs.length
      const t = Date.now()
      await core.start(warp, settings, [])
      const s = ((Date.now() - t) / 1000).toFixed(1)
      const ok = core.status.state === 'running' && (await works())
      const result = { ok, s, m, method: inside.wonWarp?.method }
      await core.stop()
      return result
    }
    const a = await reconnect(hidden)
    check(a.ok && a.method === 'h2-hidden' && said(/the way that last worked on this network/, a.m) && !said(/looking for a way through/, a.m), `the remembered way connects alone in ${a.s} s`)
    const b = await reconnect({ ...hidden, peer: '162.159.199.1:443' })
    check(b.ok && said(/racing every way/, b.m), `one that stopped working gives way to the race (${b.s} s, ${b.method})${net ? '' : ' [nothing was remembered before]'}`)

    console.log('Hidden name alone, and the network test')
    const m = core.logs.length
    await core.start({ ...warp, warp: { method: 'h2-hidden', peer: '162.159.199.41:443' } }, settings, [])
    check(inside.wonWarp?.method === 'h2-hidden' && (await works()) && said(/server name hidden/, m), 'connected with a hidden name')
    await core.stop()
    const foreign = core.logs.length
    await core.start({ ...warp, warp: { method: 'h2-hidden', peer: '162.159.199.42:443' } }, { ...settings, warpPsiphon: 'auto' }, [])
    check((await works()) === false && core.status.state === 'running' && said(/Psiphon/, foreign), `Psiphon inside a hidden-name tunnel: ${core.logs.slice(foreign).filter((l) => /Free WARP/.test(l.text)).pop()?.text}`)
    await core.stop()
    const d = await core.diagnoseWarp(undefined, () => undefined)
    check(d.checks.find((c) => c.id === 'hidden')?.state === 'ok' && !d.error, `network test: ${d.checks.map((c) => `${c.id} ${c.state}`).join(', ')}; ${d.names.map((n) => `${n.name} ${n.state}`).join(', ')}`)
    const peers = core.logs.slice(m).flatMap((l) => l.text.match(/using cloudflare edge (\S+):\d+/)?.[1] ?? [])
    check(new Set(peers).size >= peers.length - 2, `its tunnels used ${new Set(peers).size} gateways for ${peers.length} tries`)
    check((await until(() => processes('aether.exe') === aethers && processes('bridge-hello.exe') === relays, 10)) !== undefined, 'nothing is left running')
  } finally {
    await core.stop()
    if (failed) console.log(core.logs.map((l) => `    ${new Date(l.time).toISOString().slice(11, 23)} ${l.text}`).filter((l) => /Free WARP|WARP core|VPN server/.test(l)).join('\n'))
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  }
}

/**
 * Free WARP through Firefox VPN, with real tunnels. There is no Mozilla account here, so a local proxy
 * that allows the same ports stands in for Firefox VPN (see webports-proxy.ts).
 */
async function liveFirefox() {
  const dataDir = mkdtempSync(join(tmpdir(), 'bridge-warptest-fox-'))
  const core = new Core({
    singBox: join(root, 'resources', 'core', 'sing-box.exe'),
    aether: join(root, 'resources', 'aether', 'aether.exe'),
    hello: join(root, 'resources', 'hello', 'bridge-hello.exe'),
    psiphon: join(root, 'resources', 'aether', 'pt', 'psiphon-tunnel-core.exe'),
    rulesDir: join(root, 'resources', 'rules'),
    dataDir,
    manageSystemProxy: false
  })
  type Tunnel = { child: { pid: number }; method: string; firefox?: string; peer: string; exit?: string; wonAt: number }
  const inside = core as unknown as {
    wonWarp?: Tunnel
    spareWarp?: Tunnel
    raceWarpMethods: unknown
  }
  let fox: WebPortsProxy | undefined
  let refuse: string | undefined
  const countries: (string | undefined)[] = []
  const all: WebPortsProxy[] = []
  Object.defineProperty(core.firefox, 'installed', { get: () => true })
  core.firefox.connect = async (country, ping) => {
    countries.push(country)
    if (refuse) throw new Error(refuse)
    if (!fox) all.push((fox = await webPortsProxy()))
    if (!(await ping(fox.port))) throw new Error('Firefox VPN did not connect in time')
    return fox.port
  }
  core.firefox.disconnect = async () => {
    fox?.stop()
    fox = undefined
  }
  core.hasFirefox = () => true
  const port = 20000 + Math.floor(Math.random() * 20000)
  const settings = { ...DEFAULT_SETTINGS, mode: 'proxy-only' as const, mixedPort: port }
  const chosen = { ...settings, warpPsiphon: 'firefox' }
  const warp = newWarpServer()
  const until = async (what: () => boolean, s: number) => {
    const t = Date.now()
    while (!what() && Date.now() - t < s * 1000) await new Promise((r) => setTimeout(r, 200))
    return what() ? (Date.now() - t) / 1000 : undefined
  }
  const said = (re: RegExp, from = 0) => core.logs.slice(from).some((l) => re.test(l.text))
  const works = async () => /warp=(on|plus)/.test(await curlTrace(port))
  const download = () => new Promise<number>((done) => execFile('curl', ['-s', '-m', '60', '-o', 'NUL', '-w', '%{size_download}', '-x', `socks5h://127.0.0.1:${port}`, 'https://speed.cloudflare.com/__down?bytes=20000000'], (_e, out) => done(Number(out) || 0)))
  const aethers = processes('aether.exe')
  const start = async (s: typeof settings) => {
    const t = Date.now()
    const mark = core.logs.length
    await core.start(warp, s, [])
    return { s: ((Date.now() - t) / 1000).toFixed(1), mark }
  }
  const race = inside.raceWarpMethods
  /** Freezes a program: it keeps its connections but answers nothing, like a tunnel the firewall drops. */
  const suspend = (pid: number) =>
    execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Name N -Namespace W -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);'; [W.N]::NtSuspendProcess((Get-Process -Id ${pid}).Handle)`], { stdio: 'ignore' })
  const peers = [...WARP_FIREFOX_PEERS]
  try {
    console.log('WARP started through Firefox VPN')
    const tries = WARP_REGISTER_TRIES.splice(0)
    WARP_REGISTER_TRIES.push(...tries.filter((t) => t.via))
    const a = await start(chosen)
    WARP_REGISTER_TRIES.splice(0, WARP_REGISTER_TRIES.length, ...tries)
    check(said(/using Firefox VPN to reach/) && !!fox?.asked.some((x) => /^api\..*:443$/.test(x)), 'the WARP account is made through it too')
    check(inside.wonWarp?.firefox === 'start' && core.status.warpFirefox === 'start' && (await works()), `connected in ${a.s} s, ${inside.wonWarp?.method} via ${inside.wonWarp?.peer}, exit ${inside.wonWarp?.exit ?? '?'}`)
    check(countries[0] === 'DE', 'Firefox VPN was asked for Germany')
    await new Promise((r) => setTimeout(r, 2000))
    const before = fox!.bytes
    const got = await download()
    check(got === 20_000_000 && fox!.bytes - before < 1_000_000, `of a ${got / 1e6} MB download, ${((fox!.bytes - before) / 1e6).toFixed(2)} MB went through Firefox VPN`)
    await core.stop()
    check(!fox && (await until(() => processes('aether.exe') === aethers, 10)) !== undefined, 'disconnected: Firefox VPN is off and nothing is left running')

    console.log('Where HTTP/3 is blocked')
    WARP_FIREFOX_PEERS.splice(0, 3, '162.159.0.1:9', '162.159.0.1:99', '162.159.0.1:999')
    const b = await start(chosen)
    check(inside.wonWarp?.firefox === 'all' && core.status.warpFirefox === 'all' && (await works()), `the whole tunnel runs inside Firefox VPN (${b.s} s)`)
    const was = fox!.bytes
    check((await download()) === 20_000_000 && fox!.bytes - was > 15_000_000, `and so does a download: ${((fox!.bytes - was) / 1e6).toFixed(1)} MB`)
    WARP_FIREFOX_PEERS.splice(0, 3, ...peers)

    console.log('The tunnel through Firefox VPN dies')
    const foxSpare = await until(() => !!inside.spareWarp, 60)
    check(foxSpare !== undefined && inside.spareWarp?.firefox === 'start', `the spare goes the other way through it (${inside.spareWarp?.firefox}) after ${foxSpare?.toFixed(0)} s`)
    const foxStarted = core.status.startedAt
    suspend(inside.wonWarp!.child.pid)
    const foxMoved = await until(() => inside.wonWarp?.firefox === 'start' && core.status.warpFirefox === 'start', 30)
    check(foxMoved !== undefined && core.status.startedAt === foxStarted && core.status.warpFirefox === 'start' && (await works()), `apps are on it after ${foxMoved?.toFixed(1)} s, without reconnecting`)
    await core.stop()

    console.log('Plain WARP stays plain')
    const asked = countries.length
    inside.raceWarpMethods = async () => {
      await new Promise((r) => setTimeout(r, 18_000))
      throw new Error(`${WARP_NO_WAY} test`)
    }
    const error = await start(settings).then(() => '', (e: Error) => e.message)
    check(error.startsWith(WARP_NO_WAY) && countries.length === asked, 'Firefox VPN is left alone even when nothing else gets through')
    inside.raceWarpMethods = race
    refuse = FIREFOX_SIGN_IN
    const e = await start(chosen)
    check(!inside.wonWarp?.firefox && (await works()), `chosen but not signed in: Fastest instead (${e.s} s)`)
    await core.stop()
    refuse = undefined
    const askedBefore = countries.length

    console.log('Plain WARP on a line that cuts tunnels')
    await start(settings)
    let since = core.status.startedAt
    const dead = async (what: string, limit: number) => {
      const t0 = Date.now()
      const old = inside.wonWarp
      const ok = await until(() => inside.wonWarp !== old && core.status.state === 'running', limit)
      check(ok !== undefined && core.status.startedAt === since && (await works()), `${what}: working again after ${((Date.now() - t0) / 1000).toFixed(1)} s without reconnecting, on ${inside.wonWarp?.method}`)
    }
    suspend(inside.wonWarp!.child.pid)
    await dead('cut before there was a spare', 35)
    const sp = await until(() => !!inside.spareWarp, 60)
    check(sp !== undefined && processes('aether.exe') === aethers + 2, `a spare after ${sp?.toFixed(0)} s, and no other tunnel left behind`)
    const cutSpare = inside.spareWarp!
    execFileSync('taskkill', ['/PID', String(cutSpare.child.pid), '/F'], { stdio: 'ignore' })
    await until(() => inside.spareWarp !== cutSpare, 5)
    const next = await until(() => !!inside.spareWarp, 40)
    check(next !== undefined && next < 15, `the spare cut: another after ${next?.toFixed(1)} s`)
    for (const w of [inside.wonWarp!, inside.spareWarp!]) suspend(w.child.pid)
    await dead('both cut at once', 45)
    check(countries.length === askedBefore && !core.status.warpFirefox, 'and none of it went through Firefox VPN')
    await core.stop()
    check((await until(() => processes('aether.exe') === aethers, 10)) !== undefined, 'nothing is left running')

    console.log('Psiphon inside Firefox VPN, without WARP')
    const firefox = (psiphon?: string) => ({ ...newFirefoxServer('fox'), firefox: { location: 'DE', psiphon } })
    const psi = processes('psiphon-tunnel-core.exe')
    const through = async () => (await curlTrace(port)).match(/loc=(\S+)/)?.[1]
    for (const region of ['auto', 'NL']) {
      const t0 = Date.now()
      await core.start(firefox(region), settings, [])
      const loc = await through()
      const was = fox!.bytes
      const ok = (await download()) === 20_000_000
      check(core.status.firefoxPsiphon === 'on' && !!loc && (region === 'auto' || loc === region) && ok && fox!.bytes - was > 15_000_000, `${region}: up in ${((Date.now() - t0) / 1000).toFixed(1)} s with the download, exit ${loc}`)
      await core.stop()
    }
    check((await until(() => processes('psiphon-tunnel-core.exe') === psi && processes('aether.exe') === aethers && !fox, 10)) !== undefined, 'disconnected: Psiphon and Firefox VPN are off')
    await core.start(firefox(), settings, [])
    check(core.status.firefoxPsiphon === undefined && !!(await through()), 'off: Firefox VPN alone, as before')
    await core.stop()
    const paths = (core as unknown as { paths: { psiphon?: string } }).paths
    const bin = paths.psiphon
    paths.psiphon = 'C:\\missing.exe'
    await core.start(firefox('DE'), settings, [])
    check(core.status.state === 'running' && core.status.firefoxPsiphon === 'failed' && !!(await through()), "Psiphon can't run: Firefox VPN alone, and the status says so")
    await core.stop()
    paths.psiphon = bin
    const psiCancel = core.start(firefox('JP'), settings, []).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 1500))
    await core.stop()
    await psiCancel
    check(core.status.state === 'stopped' && (await until(() => processes('psiphon-tunnel-core.exe') === psi && processes('aether.exe') === aethers, 10)) !== undefined, 'cancelled while connecting: nothing is left running')

    const cancelling = start(chosen).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 700))
    await core.stop()
    await cancelling
    check(core.status.state === 'stopped' && (await until(() => processes('aether.exe') === aethers && !fox, 10)) !== undefined, 'cancelled while connecting: nothing is left running')
    const refused = all.flatMap((x) => x.asked).filter((x) => !/:(80|443|8080|8443)$/.test(x))
    console.log(`       asked for ports Firefox VPN refuses: ${[...new Set(refused)].join(', ') || 'none'}`)
  } finally {
    await core.stop()
    for (const x of all) x.stop()
    if (failed) console.log(core.logs.map((l) => `    ${new Date(l.time).toISOString().slice(11, 23)} ${l.text}`).filter((l) => /Free WARP|WARP core|VPN server/.test(l)).join('\n'))
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  }
}

/** HTTP/3 on its good addresses, and WireGuard: its account, its turn in the race, its spare, and as the last resort. */
async function liveWireguard() {
  const dataDir = mkdtempSync(join(tmpdir(), 'bridge-warptest-wg-'))
  const core = new Core({
    singBox: join(root, 'resources', 'core', 'sing-box.exe'),
    aether: join(root, 'resources', 'aether', 'aether.exe'),
    hello: join(root, 'resources', 'hello', 'bridge-hello.exe'),
    rulesDir: join(root, 'resources', 'rules'),
    dataDir,
    manageSystemProxy: false
  })
  type Won = { child: { pid: number }; method: string; peer: string }
  const inside = core as unknown as { wonWarp?: Won; spareWarp?: Won; raceWarpMethods: (...a: unknown[]) => Promise<Won> }
  const port = 20000 + Math.floor(Math.random() * 20000)
  const settings = { ...DEFAULT_SETTINGS, mode: 'proxy-only' as const, mixedPort: port }
  const warp = newWarpServer()
  const account = join(dataDir, 'warp', WARP_WG_IDENTITY_FILE)
  const before = processes('aether.exe')
  const until = async (what: () => boolean, s: number) => {
    const t = Date.now()
    while (!what() && Date.now() - t < s * 1000) await new Promise((r) => setTimeout(r, 200))
    return what() ? (Date.now() - t) / 1000 : undefined
  }
  const works = async () => /warp=(on|plus)/.test(await curlTrace(port))
  try {
    console.log('HTTP/3 and WireGuard')
    const t0 = Date.now()
    await core.start(warp, settings, [])
    check(core.status.state === 'running' && (await works()), `first connection after ${((Date.now() - t0) / 1000).toFixed(1)} s, with ${inside.wonWarp?.method} via ${inside.wonWarp?.peer}`)
    check(inside.wonWarp?.method === 'h3' && WARP_H3_ADDRESSES.includes(inside.wonWarp.peer.split(':')[0]), 'HTTP/3 went to one of the good addresses')
    check(!core.logs.some((l) => /looking for a way through.*WireGuard/.test(l.text)), 'WireGuard does not race before it has an account')
    const made = await until(() => core.logs.some((l) => /WireGuard is ready/.test(l.text)), 70)
    check(made !== undefined && existsSync(account), `its account is made through the tunnel, after ${made?.toFixed(0)} s`)
    check(await works(), 'the tunnel kept working meanwhile')
    await core.stop()

    let mark = core.logs.length
    await core.start(warp, settings, [])
    check(core.logs.slice(mark).some((l) => /looking for a way through.*WireGuard/.test(l.text)) && (await works()), `now it races too; ${inside.wonWarp?.method} won`)
    await core.stop()
    check(processes('aether.exe') === before, 'nothing left running')

    const race = inside.raceWarpMethods
    inside.raceWarpMethods = async () => {
      throw new Error('every way is blocked')
    }
    rmSync(account)
    mark = core.logs.length
    const t1 = Date.now()
    await core.start(warp, settings, [])
    inside.raceWarpMethods = race
    check(core.status.state === 'running' && inside.wonWarp?.method === 'wireguard' && (await works()), `with every other way blocked and no account: WireGuard after ${((Date.now() - t1) / 1000).toFixed(1)} s, via ${inside.wonWarp?.peer}`)
    check(await udpDnsViaSocks(port), 'UDP (DNS) through WireGuard')
    const spare = await until(() => !!inside.spareWarp, 60)
    check(spare !== undefined && inside.spareWarp?.method !== 'wireguard', `its spare is ${inside.spareWarp?.method}, after ${spare?.toFixed(0)} s`)
    check(await works(), 'WireGuard still carries traffic beside it')
    execFileSync('taskkill', ['/PID', String(inside.wonWarp!.child.pid), '/F'], { stdio: 'ignore' })
    const moved = await until(() => !!inside.wonWarp && inside.wonWarp.method !== 'wireguard', 20)
    check(moved !== undefined && (await works()), `WireGuard's program killed: apps are on ${inside.wonWarp?.method} after ${moved?.toFixed(1)} s`)
  } finally {
    await core.stop()
    if (failed) console.log(core.logs.map((l) => `    ${new Date(l.time).toISOString().slice(11, 23)} ${l.text}`).filter((l) => /Free WARP|WARP core/.test(l)).join('\n'))
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  }
}

async function main() {
  offline()
  await sniListChecks()
  deadTunnelChecks()
  if (!process.argv.includes('--offline')) {
    const only = ['--spare', '--firefox', '--wireguard'].some((x) => process.argv.includes(x))
    if (!only) {
      await live()
      await viaOwnServer()
    }
    if (!only || process.argv.includes('--spare')) await liveSpare()
    if (!only || process.argv.includes('--wireguard')) await liveWireguard()
    if (!only || process.argv.includes('--firefox')) await liveFirefox()
  }
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
  process.exit(failed ? 1 : 0)
}

void main()
