// Downloads the sing-box core, the Xray core, the Aether core (free WARP server), Arman VPN's core
// (Firefox VPN) and the Iran routing rule-sets into resources/.
// Usage: node scripts/fetch-core.mjs [sing-box version] [xray version] [aether version]
// FETCH_ONLY=aether (or a comma list of core, xray, aether, tor, arman, perapp, hello, free, lantern, proton, ownways, rules) fetches just
// those; Bridge's own helpers need Go, so updating one core this way leaves them alone.
// It fetches for the system it runs on; BRIDGE_TARGET=linux or win32 fetches for the other one. On
// Linux "perapp" is not there (Per-App needs no driver), and "tun" is (native/tun, see src/main/tunhelper.ts).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyBridgeUpstream } from '../native/lantern/radiance/apply.mjs'

const LINUX = (process.env.BRIDGE_TARGET || process.platform) === 'linux'
const exe = (name) => (LINUX ? name : `${name}.exe`)
const EOL = LINUX ? '\n' : '\r\n'
const SEP = LINUX ? '/' : '\\'

const SING_BOX_VERSION = process.argv[2] || '1.14.4'
// Xray runs only the configs sing-box can't (xhttp, VLESS Encryption, ...).
const XRAY_VERSION = process.argv[3] || '26.10.21'
// Aether runs the built-in free WARP server (Cloudflare WARP over MASQUE / WireGuard).
const AETHER_VERSION = process.argv[4] || '2.5.0'
// Arman VPN's core runs the Firefox VPN way in (github.com/armanlife/arman-vpn-client, GPL-3.0).
// Its Windows release has no core-only download, so the core is taken from the app's zip, pinned
// to this hash (from the release's SHA256SUMS.txt).
const ARMAN_VERSION = '1.0.22'
const ARMAN_SHA256 = LINUX ? 'ddf4baa31a8edb11e0bd571cc8d20a71df7ec7cf8937b0cdde0334bf00e44a48' : '68ee3c2d7783f2af675c54da715a75e356c255436042b4223c2610a919fc32bb'
// Tor is the Tor Project's own Windows build (tor.exe, its lyrebird for bridges, and the bridges it
// ships with), pinned to the hash in that release's sha256sums-signed-build.txt.
const TOR_VERSION = '16.0.4'
const TOR_SHA256 = LINUX ? 'a5ac5838df392c793e98170ff86b4de01d85e9ac11a6471e5c8b6b60c83fc6c7' : 'a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9'
// The ways a user sets up for the worst days (see src/main/ownways.ts): a tunnel inside DNS questions, and
// a relay through the user's own script on Google. Both MIT, both pinned to their release's hash.
const DNS_TUNNEL_VERSION = 'v2026.11.18.210322-7198b45'
const DNS_TUNNEL_SHA256 = LINUX ? 'c906c49a49b7e26afbd936c0a9a9c7faea050af78431397dea01db7c5fe68df1' : '168b6a3f88d49b7bb4856069c95cf2c487637e4123526a616f28e7958ea315ad'
const GOOGLE_RELAY_VERSION = 'v1.9.38'
// On Linux the static (musl) build, which runs on any distribution.
const GOOGLE_RELAY_SHA256 = LINUX ? '63e39dd879838813e2500dd913b308bf5f645c3d1dd87206c39d258485bf7b0e' : '36fce2bc0977e3d123bb01f61649496fd7d59c0867bed3ebfe5d83b852a21c5c'
const GOOGLE_SCRIPT_SHA256 = '8b363a2a2356f92ea3a29359b28685801f3c3f1f92cb5d7ef722c551dc81f29c'
// Lantern's own client core (github.com/getlantern/radiance, GPL-3.0), built at this commit with
// Bridge's native/lantern/main.go as a local proxy, plus Bridge's relay hook (native/lantern/radiance).
const RADIANCE_COMMIT = '2a209d3'
// The tags radiance's own Makefile builds lanternd with; novpn is added to them.
const RADIANCE_TAGS = 'with_gvisor,with_quic,with_dhcp,with_wireguard,with_utls,with_acme'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ownWaysDir = join(root, 'resources', 'ownways')
const coreDir = join(root, 'resources', 'core')
const xrayDir = join(root, 'resources', 'xray')
const aetherDir = join(root, 'resources', 'aether')
// Shipped as bridge-fox.exe: Arman's arman-vpn-core.exe, renamed, otherwise unmodified.
const foxDir = join(root, 'resources', 'fox')
const rulesDir = join(root, 'resources', 'rules')

/** Programs need their right to run, and everything must be readable: the deb's files belong to root. */
const program = (file) => LINUX && chmodSync(file, 0o755)
const readable = (file) => LINUX && chmodSync(file, 0o644)

/** Unpacks a .zip or .tar.gz. GNU tar reads no .zip. */
function unpack(file, dir) {
  if (LINUX && file.endsWith('.zip')) execFileSync('unzip', ['-q', file, '-d', dir])
  else execFileSync(TAR, ['-xf', file, '-C', dir])
}

// Windows' own bsdtar reads .zip; a GNU tar earlier in PATH (Git Bash) does not.
const SYSTEM_TAR = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
const TAR = existsSync(SYSTEM_TAR) ? SYSTEM_TAR : 'tar'

const RULE_SETS = {
  'geoip-ir.srs': 'https://raw.githubusercontent.com/Chocolate4U/Iran-sing-box-rules/rule-set/geoip-ir.srs',
  'geosite-ir.srs': 'https://raw.githubusercontent.com/Chocolate4U/Iran-sing-box-rules/rule-set/geosite-ir.srs',
  // For the Russian and Chinese sites switches: SagerNet's own lists.
  'geoip-ru.srs': 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-ru.srs',
  'geosite-category-ru.srs': 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-category-ru.srs',
  'geoip-cn.srs': 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs',
  'geosite-cn.srs': 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs'
}

/** GitHub's file servers now and then close a connection halfway; a few more tries get the file. */
async function download(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { redirect: 'follow' })
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (i >= tries || /^4\d\d /.test(e.message)) throw e
      console.log(`  ${e.cause?.message ?? e.message}; trying again`)
      await new Promise((r) => setTimeout(r, 3000 * i))
    }
  }
}

async function fetchCore() {
  const name = `sing-box-${SING_BOX_VERSION}-${LINUX ? 'linux' : 'windows'}-amd64`
  const archive = LINUX ? 'tar.gz' : 'zip'
  const url = `https://github.com/SagerNet/sing-box/releases/download/v${SING_BOX_VERSION}/${name}.${archive}`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const work = join(tmpdir(), `bridge-core-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, `core.${archive}`)
  writeFileSync(zipPath, zip)
  unpack(zipPath, work)
  const extracted = join(work, name)
  rmSync(coreDir, { recursive: true, force: true })
  mkdirSync(coreDir, { recursive: true })
  // libcronet (9 MB) is only for NaiveProxy outbounds, which Bridge doesn't import; sing-box
  // runs every other protocol without it.
  for (const file of readdirSync(extracted)) if (!/^libcronet\.(dll|so)$/i.test(file)) cpSync(join(extracted, file), join(coreDir, file))
  program(join(coreDir, exe('sing-box')))
  rmSync(work, { recursive: true, force: true })
  console.log(`sing-box ${SING_BOX_VERSION} -> ${coreDir}`)
}

async function fetchXray() {
  const url = `https://github.com/XTLS/Xray-core/releases/download/v${XRAY_VERSION}/Xray-${LINUX ? 'linux' : 'windows'}-64.zip`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const work = join(tmpdir(), `bridge-xray-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, 'xray.zip')
  writeFileSync(zipPath, zip)
  unpack(zipPath, work)
  rmSync(xrayDir, { recursive: true, force: true })
  mkdirSync(xrayDir, { recursive: true })
  // Only the engine itself; Bridge does its routing in sing-box, so no geo data files.
  for (const file of [exe('xray'), 'LICENSE']) cpSync(join(work, file), join(xrayDir, file))
  program(join(xrayDir, exe('xray')))
  rmSync(work, { recursive: true, force: true })
  console.log(`Xray ${XRAY_VERSION} -> ${xrayDir}`)
}

async function fetchAether() {
  // The musl build needs nothing from the system, so it runs on every distribution.
  const archive = LINUX ? 'aether-linux-x86_64-musl.tar.gz' : 'aether-windows-x86_64.zip'
  const url = `https://github.com/CluvexStudio/Aether/releases/download/v${AETHER_VERSION}/${archive}`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const expected = (await download(`${url}.sha256`)).toString().trim().split(/\s+/)[0].toLowerCase()
  const actual = createHash('sha256').update(zip).digest('hex')
  if (actual !== expected) throw new Error(`Aether checksum mismatch: got ${actual}, release says ${expected}`)
  const work = join(tmpdir(), `bridge-aether-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, archive)
  writeFileSync(zipPath, zip)
  unpack(zipPath, work)
  rmSync(aetherDir, { recursive: true, force: true })
  mkdirSync(aetherDir, { recursive: true })
  // The WARP engine, the Psiphon client it chains into for an exit outside Iran, and their
  // licenses. The Tor helper in pt is not used: Tor is the Tor Project's own program (see fetchTor).
  cpSync(join(work, exe('aether')), join(aetherDir, exe('aether')))
  mkdirSync(join(aetherDir, 'pt'), { recursive: true })
  cpSync(join(work, 'pt', exe('psiphon-tunnel-core')), join(aetherDir, 'pt', exe('psiphon-tunnel-core')))
  program(join(aetherDir, exe('aether')))
  program(join(aetherDir, 'pt', exe('psiphon-tunnel-core')))
  cpSync(join(work, 'LICENSES', 'psiphon-tunnel-core-LICENSE.txt'), join(aetherDir, 'pt', 'psiphon-tunnel-core-LICENSE.txt'))
  cpSync(join(work, 'LICENSES', 'psiphon-tunnel-core-THIRD-PARTY-NOTICES.txt'), join(aetherDir, 'pt', 'psiphon-tunnel-core-THIRD-PARTY-NOTICES.txt'))
  cpSync(join(work, 'LICENSES', 'aether-LICENSE.txt'), join(aetherDir, 'LICENSE'))
  cpSync(join(work, 'LICENSES', 'THIRD-PARTY-NOTICES.txt'), join(aetherDir, 'THIRD-PARTY-NOTICES.txt'))
  // AGPL-3.0: point to the exact source of this binary.
  writeFileSync(
    join(aetherDir, 'SOURCE.txt'),
    [
      `Aether ${AETHER_VERSION} by CluvexStudio, licensed under AGPL-3.0 (see LICENSE).`,
      `Source code: https://github.com/CluvexStudio/Aether/tree/v${AETHER_VERSION}`,
      'Project channel: https://t.me/CluvexStudio',
      `Bridge runs this ${exe('aether')} unmodified, as a separate program, for its free WARP server.`,
      `pt${SEP}${exe('psiphon-tunnel-core')} comes unmodified from the same Aether release: Psiphon, GPL-3.0 (see pt${SEP}psiphon-tunnel-core-LICENSE.txt),`,
      'source code: https://github.com/Psiphon-Labs/psiphon-tunnel-core',
      ''
    ].join(EOL)
  )
  rmSync(work, { recursive: true, force: true })
  console.log(`Aether ${AETHER_VERSION} -> ${aetherDir}`)
}

const torDir = join(root, 'resources', 'tor')

async function fetchTor() {
  const file = `tor-expert-bundle-${LINUX ? 'linux' : 'windows'}-x86_64-${TOR_VERSION}.tar.gz`
  // Old releases move to the archive.
  const urls = [`https://dist.torproject.org/torbrowser/${TOR_VERSION}/${file}`, `https://archive.torproject.org/tor-package-archive/torbrowser/${TOR_VERSION}/${file}`]
  console.log(`Downloading ${urls[0]}`)
  const bytes = await download(urls[0]).catch(() => download(urls[1]))
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (actual !== TOR_SHA256) throw new Error(`${file}: checksum mismatch, got ${actual}, expected ${TOR_SHA256}`)
  const work = join(tmpdir(), `bridge-tor-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const path = join(work, 'tor.tar.gz')
  writeFileSync(path, bytes)
  execFileSync(TAR, ['-xzf', path, '-C', work])
  rmSync(torDir, { recursive: true, force: true })
  mkdirSync(join(torDir, 'licenses'), { recursive: true })
  // On Linux tor brings its own libraries (see FreeWays.run in src/main/ways.ts).
  for (const f of LINUX ? ['tor', ...readdirSync(join(work, 'tor')).filter((x) => /\.so(\.|$)/.test(x))] : ['tor.exe']) cpSync(join(work, 'tor', f), join(torDir, f))
  for (const f of [exe('lyrebird'), 'pt_config.json']) cpSync(join(work, 'tor', 'pluggable_transports', f), join(torDir, f))
  // For choosing the exit's country. The IPv6 one (17 MB) isn't worth its size.
  cpSync(join(work, 'data', 'geoip'), join(torDir, 'geoip'))
  for (const f of ['tor.txt', 'lyrebird.txt', 'libevent.txt', 'openssl.txt', ...(LINUX ? [] : ['zlib.txt'])]) {
    cpSync(join(work, 'docs', f), join(torDir, 'licenses', f))
    readable(join(torDir, 'licenses', f))
  }
  for (const f of readdirSync(torDir)) if (f !== 'licenses') (f === 'geoip' || f.endsWith('.json') ? readable : program)(join(torDir, f))
  writeFileSync(
    join(torDir, 'SOURCE.txt'),
    [
      `${exe('tor')}, ${LINUX ? 'its libraries (lib*), ' : ''}${exe('lyrebird')}, pt_config.json and geoip come unmodified from the Tor Project's Tor Expert Bundle ${TOR_VERSION} for ${LINUX ? 'Linux' : 'Windows'}.`,
      `Their licenses are in licenses${SEP}. Source code: https://gitlab.torproject.org/tpo/core/tor and`,
      'https://gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/lyrebird',
      'Bridge runs them as separate programs. "Tor" is a trademark of The Tor Project, Inc.; Bridge is made independently',
      'of the Tor Project and is not sponsored or endorsed by it.',
      ''
    ].join(EOL)
  )
  rmSync(work, { recursive: true, force: true })
  console.log(`Tor (bundle ${TOR_VERSION}) -> ${torDir}`)
}

// Per-App (see src/main/perapp.ts): Bridge's own bridge-perapp.exe, built here from native/perapp,
// and the Windows Packet Filter driver it uses, installed without the internet since GitHub and
// Microsoft downloads are often blocked or slow from Iran. Windows Packet Filter's EULA allows
// including it in free products, with the EULA. The MSI is unmodified, checked against a pinned
// hash, and kept as .bin so the build never signs (and so changes) it. scripts/install-driver.ps1
// installs it.
const perAppDir = join(root, 'resources', 'perapp')
const DRIVER_MSI = {
  file: 'WindowsPacketFilter-3.6.2.1-x64.msi.bin',
  url: 'https://github.com/wiresock/ndisapi/releases/download/v3.6.2/Windows.Packet.Filter.3.6.2.1.x64.msi',
  sha256: '9c388c0b7f189f7fa98720bae2caecf7d64f30910838b80b438ecf8956b8502c'
}

/** Go 1.26 or newer, from GO (the go.exe to use) or PATH. */
function goTool() {
  const go = process.env.GO || 'go'
  try {
    execFileSync(go, ['version'], { stdio: 'ignore' })
  } catch {
    throw new Error("Building Bridge's own helpers (native/) needs Go 1.26 or newer (https://go.dev/dl/); put it on PATH or set GO to its go program")
  }
  return go
}

/** Builds native/<name> for the target system. */
function goBuild(name, out) {
  execFileSync(goTool(), ['build', '-trimpath', '-ldflags', '-s -w -buildid=', '-o', out, '.'], {
    cwd: join(root, 'native', name),
    env: { ...process.env, GOOS: LINUX ? 'linux' : 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit'
  })
  program(out)
}

async function fetchPerApp() {
  rmSync(perAppDir, { recursive: true, force: true })
  mkdirSync(perAppDir, { recursive: true })
  console.log(`Downloading ${DRIVER_MSI.url}`)
  const bytes = await download(DRIVER_MSI.url)
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (actual !== DRIVER_MSI.sha256) throw new Error(`${DRIVER_MSI.file}: checksum mismatch, got ${actual}, expected ${DRIVER_MSI.sha256}`)
  writeFileSync(join(perAppDir, DRIVER_MSI.file), bytes)
  cpSync(join(root, 'scripts', 'install-driver.ps1'), join(perAppDir, 'install-driver.ps1'))
  console.log('Building bridge-perapp.exe')
  goBuild('perapp', join(perAppDir, 'bridge-perapp.exe'))
  // Windows Packet Filter's EULA must go with every copy: take it from the MSI itself.
  const eula = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$i = New-Object -ComObject WindowsInstaller.Installer; ` +
        `$db = $i.GetType().InvokeMember('OpenDatabase','InvokeMethod',$null,$i,@('${join(perAppDir, DRIVER_MSI.file)}',0)); ` +
        `$v = $db.GetType().InvokeMember('OpenView','InvokeMethod',$null,$db,@("SELECT Text FROM Control WHERE Type='ScrollableText'")); ` +
        `$v.GetType().InvokeMember('Execute','InvokeMethod',$null,$v,$null); ` +
        `$r = $v.GetType().InvokeMember('Fetch','InvokeMethod',$null,$v,$null); ` +
        `[Console]::OutputEncoding = [Text.Encoding]::UTF8; $r.GetType().InvokeMember('StringData','GetProperty',$null,$r,1)`
    ],
    { encoding: 'utf8', windowsHide: true }
  )
  if (!eula.includes('Windows Packet Filter')) throw new Error('Could not read the Windows Packet Filter EULA from its MSI')
  writeFileSync(join(perAppDir, 'WindowsPacketFilter-EULA.rtf'), eula.trim())
  writeFileSync(
    join(perAppDir, 'SOURCE.txt'),
    [
      'Per-App, installed by install-driver.ps1.',
      '',
      'bridge-perapp.exe: part of Bridge (GPL-3.0-or-later), source in native/perapp. Built on ndisapi-go',
      '  (github.com/wiresock/ndisapi-go, MIT, Copyright (c) 2024 Vadim Smirnov), socks5 (github.com/wzshiming/socks5,',
      '  MIT, Copyright (c) 2020 wzshiming) and golang.org/x/sys (BSD-3-Clause, Copyright 2009 The Go Authors).',
      `${DRIVER_MSI.file}: Windows Packet Filter 3.6.2.1 by NT KERNEL, freeware for non-commercial use, unmodified`,
      "  (\".bin\" is only added to the name so Bridge's build leaves it untouched), included in this free product",
      '  as its EULA allows (WindowsPacketFilter-EULA.rtf). https://www.ntkernel.com/windows-packet-filter/',
      ''
    ].join(EOL)
  )
  console.log(`Per-App files -> ${perAppDir}`)
}

// Hidden name (see src/main/hello.ts): Bridge's own bridge-hello.exe, built here from native/hello.
const helloDir = join(root, 'resources', 'hello')

function buildHello() {
  rmSync(helloDir, { recursive: true, force: true })
  mkdirSync(helloDir, { recursive: true })
  console.log(`Building ${exe('bridge-hello')}`)
  goBuild('hello', join(helloDir, exe('bridge-hello')))
  writeFileSync(
    join(helloDir, 'SOURCE.txt'),
    [exe('bridge-hello') + ': part of Bridge (GPL-3.0-or-later), source in native/hello. Built on golang.org/x/sys', '  (BSD-3-Clause, Copyright 2009 The Go Authors).', ''].join(EOL)
  )
  console.log(`Hidden-name helper -> ${helloDir}`)
}

// Opera's free VPN, VeePN's free locations, VPN Gate, and what finds a way into Tor (see src/main/ways.ts): Bridge's
// own bridge-free.exe, built here from native/free.
const freeDir = join(root, 'resources', 'free')

function buildFree() {
  rmSync(freeDir, { recursive: true, force: true })
  mkdirSync(freeDir, { recursive: true })
  console.log(`Building ${exe('bridge-free')}`)
  goBuild('free', join(freeDir, exe('bridge-free')))
  // gVisor's own copy of the Apache License, from the module the build just used.
  const gvisor = execFileSync(goTool(), ['list', '-m', '-f', '{{.Dir}}', 'gvisor.dev/gvisor'], { cwd: join(root, 'native', 'free'), encoding: 'utf8' }).trim()
  cpSync(join(gvisor, 'LICENSE'), join(freeDir, 'LICENSE-Apache-2.0.txt'))
  // Go keeps its modules read-only, and the next run of this script replaces this folder.
  readable(join(freeDir, 'LICENSE-Apache-2.0.txt'))
  writeFileSync(
    join(freeDir, 'SOURCE.txt'),
    [
      exe('bridge-free') + ': part of Bridge (GPL-3.0-or-later), source in native/free.',
      "How Opera's and VeePN's services are spoken to follows opera-proxy (github.com/Snawoot/opera-proxy and",
      '  github.com/Alexey71/opera-proxy, MIT) and VPeeN (github.com/SirBNL/VPeeN, MIT).',
      "VPN Gate's servers are found through the list it publishes for clients of one's own (vpngate.net),",
      '  and reached with an OpenVPN client of Bridge\'s own, written for it.',
      'Built on gVisor (gvisor.dev) and github.com/google/btree, both Apache-2.0 (Copyright The gVisor Authors,',
      '  Copyright Google Inc.; license text in LICENSE-Apache-2.0.txt), and golang.org/x/sys and x/time',
      '  (BSD-3-Clause, Copyright The Go Authors).',
      'Not made, owned, sponsored or endorsed by Opera, VeePN, the VPN Gate project or the Tor Project.',
      ''
    ].join(EOL)
  )
  console.log(`Free networks helper -> ${freeDir}`)
}

// The VPN adapter on Linux (see src/main/tunhelper.ts): Bridge's own bridge-tun, built here from native/tun.
const tunDir = join(root, 'resources', 'tun')

function buildTun() {
  rmSync(tunDir, { recursive: true, force: true })
  mkdirSync(tunDir, { recursive: true })
  console.log('Building bridge-tun')
  goBuild('tun', join(tunDir, 'bridge-tun'))
  writeFileSync(join(tunDir, 'SOURCE.txt'), 'bridge-tun: part of Bridge (GPL-3.0-or-later), source in native/tun.\n')
  console.log(`VPN adapter helper -> ${tunDir}`)
}

// Proton VPN with the user's own account (see src/main/proton.ts): Bridge's own bridge-proton(.exe), built here from
// native/proton (the same source as the Android app's libproton.so).
const protonDir = join(root, 'resources', 'proton')

function buildProton() {
  rmSync(protonDir, { recursive: true, force: true })
  mkdirSync(protonDir, { recursive: true })
  console.log(`Building ${exe('bridge-proton')}`)
  execFileSync(goTool(), ['build', '-trimpath', '-buildvcs=false', '-ldflags', '-s -w -buildid=', '-o', join(protonDir, exe('bridge-proton')), '.'], {
    cwd: join(root, 'native', 'proton'),
    env: { ...process.env, GOOS: LINUX ? 'linux' : 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit'
  })
  program(join(protonDir, exe('bridge-proton')))
  // gVisor's own copy of the Apache License, from the module the build just used.
  const gvisor = execFileSync(goTool(), ['list', '-m', '-f', '{{.Dir}}', 'gvisor.dev/gvisor'], { cwd: join(root, 'native', 'proton'), encoding: 'utf8' }).trim()
  cpSync(join(gvisor, 'LICENSE'), join(protonDir, 'LICENSE-Apache-2.0.txt'))
  writeFileSync(
    join(protonDir, 'SOURCE.txt'),
    [
      `${exe('bridge-proton')}: part of Bridge (GPL-3.0-or-later), source in native/proton. It signs in with the user's own`,
      "  Proton account and connects to Proton VPN's WireGuard servers, as Proton's own apps do (github.com/ProtonVPN, GPL-3.0).",
      'Built on go-srp (github.com/ProtonMail/go-srp, MIT, Copyright Proton AG) with go-crypto and bcrypt of Proton',
      '  (BSD-3-Clause), wireguard-go (golang.zx2c4.com/wireguard, MIT, Copyright WireGuard LLC), gVisor (Apache-2.0,',
      '  LICENSE-Apache-2.0.txt) and golang.org/x/crypto, x/net and x/sys (BSD-3-Clause, Copyright The Go Authors).',
      'Proton and Proton VPN are trademarks of Proton AG. Bridge is not made, sponsored or endorsed by Proton AG.',
      ''
    ].join(EOL)
  )
  for (const f of ['LICENSE-Apache-2.0.txt', 'SOURCE.txt']) readable(join(protonDir, f))
  console.log(`Proton VPN helper -> ${protonDir}`)
}

// Lantern (see src/main/ways.ts): bridge-lantern(.exe), radiance with native/lantern/main.go.
const lanternDir = join(root, 'resources', 'lantern')

function buildLantern() {
  rmSync(lanternDir, { recursive: true, force: true })
  mkdirSync(lanternDir, { recursive: true })
  const work = join(tmpdir(), `bridge-radiance-${RADIANCE_COMMIT}`)
  if (!existsSync(join(work, 'go.mod'))) {
    rmSync(work, { recursive: true, force: true })
    console.log(`Cloning radiance at ${RADIANCE_COMMIT}`)
    execFileSync('git', ['clone', '-q', 'https://github.com/getlantern/radiance.git', work], { stdio: 'inherit' })
  }
  execFileSync('git', ['-C', work, 'checkout', '-q', '--force', RADIANCE_COMMIT], { stdio: 'inherit' })
  mkdirSync(join(work, 'cmd', 'bridge-lantern'), { recursive: true })
  cpSync(join(root, 'native', 'lantern', 'main.go'), join(work, 'cmd', 'bridge-lantern', 'main.go'))
  // Bridge's one addition inside radiance: dialling Lantern's servers through a relay when asked (--through).
  applyBridgeUpstream(work)
  console.log(`Building ${exe('bridge-lantern')}`)
  execFileSync(goTool(), ['build', '-tags', `novpn,${RADIANCE_TAGS}`, '-trimpath', '-buildvcs=false', '-ldflags', '-s -w -buildid=', '-o', join(lanternDir, exe('bridge-lantern')), './cmd/bridge-lantern'], {
    cwd: work,
    // On Linux one of radiance's libraries (outline-sdk's smart DNS) looks names up through the C library.
    env: { ...process.env, GOOS: LINUX ? 'linux' : 'windows', GOARCH: 'amd64', CGO_ENABLED: LINUX ? '1' : '0' },
    stdio: 'inherit'
  })
  cpSync(join(work, 'LICENSE'), join(lanternDir, 'LICENSE-GPL-3.0.txt'))
  writeFileSync(
    join(lanternDir, 'SOURCE.txt'),
    [
      `${exe('bridge-lantern')}: Lantern's client core radiance (github.com/getlantern/radiance, GPL-3.0), commit ${RADIANCE_COMMIT},`,
      '  built with the novpn tag and a small main of Bridge\'s own (native/lantern/main.go in Bridge, GPL-3.0-or-later).',
      '  One change: native/lantern/radiance/bridge_upstream.go is added to its vpn package and called from buildOptions and',
      '  the tunnel\'s server loading, so Lantern\'s servers can be dialled through one of Bridge\'s relays when Bridge asks.',
      "  Radiance's own dependencies are listed in its go.mod at that commit.",
      'Lantern is a trademark of Brave New Software Project, Inc. Not made, owned, sponsored or endorsed by Lantern.',
      ''
    ].join('\r\n')
  )
  console.log(`Lantern helper -> ${lanternDir}`)
}

async function fetchArman() {
  const base = `https://github.com/armanlife/arman-vpn-client/releases/download/v${ARMAN_VERSION}`
  const url = LINUX ? `${base}/arman-vpn-core-${ARMAN_VERSION}-linux-amd64.tar.gz` : `${base}/Arman-VPN-${ARMAN_VERSION}-Windows-x64.zip`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const actual = createHash('sha256').update(zip).digest('hex')
  if (actual !== ARMAN_SHA256) throw new Error(`Arman VPN download: checksum mismatch, got ${actual}, expected ${ARMAN_SHA256}`)
  const work = join(tmpdir(), `bridge-arman-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, LINUX ? 'arman.tar.gz' : 'arman.zip')
  writeFileSync(zipPath, zip)
  unpack(zipPath, work)
  rmSync(foxDir, { recursive: true, force: true })
  mkdirSync(foxDir, { recursive: true })
  cpSync(LINUX ? join(work, 'arman-vpn-core-linux-amd64', 'arman-vpn-core') : join(work, 'Arman VPN', 'core', 'arman-vpn-core.exe'), join(foxDir, exe('bridge-fox')))
  program(join(foxDir, exe('bridge-fox')))
  writeFileSync(join(foxDir, 'LICENSE'), await download(`https://raw.githubusercontent.com/armanlife/arman-vpn-client/v${ARMAN_VERSION}/LICENSE`))
  writeFileSync(
    join(foxDir, 'SOURCE.txt'),
    [
      `${exe('bridge-fox')} is ${exe('arman-vpn-core')} from Arman VPN ${ARMAN_VERSION}, renamed and otherwise unmodified,`,
      'licensed under GPL-3.0 (see LICENSE).',
      `Source code: https://github.com/armanlife/arman-vpn-client/tree/v${ARMAN_VERSION}`,
      '',
      'Bridge runs this program unmodified, as a separate program, for its Firefox VPN way in.',
      'It is not made, owned, sponsored or endorsed by Mozilla.'
    ].join(EOL)
  )
  rmSync(work, { recursive: true, force: true })
  console.log(`Arman VPN core ${ARMAN_VERSION} -> ${join(foxDir, exe('bridge-fox'))}`)
}

async function pinned(url, sha256) {
  console.log(`Downloading ${url}`)
  const file = await download(url)
  const actual = createHash('sha256').update(file).digest('hex')
  if (actual !== sha256) throw new Error(`${url}: checksum mismatch, got ${actual}, expected ${sha256}`)
  return file
}

async function fetchOwnWays() {
  const dnsRepo = 'masterking32/MasterDnsVPN'
  const googleRepo = 'therealaleph/MasterHttpRelayVPN-RUST'
  const work = join(tmpdir(), `bridge-ownways-${Date.now()}`)
  rmSync(ownWaysDir, { recursive: true, force: true })
  mkdirSync(ownWaysDir, { recursive: true })
  for (const [name, url, sha, wantedFile, as] of [
    ['dns', `https://github.com/${dnsRepo}/releases/download/${DNS_TUNNEL_VERSION}/MasterDnsVPN_Client_${LINUX ? 'Linux_AMD64.tar.gz' : 'Windows_AMD64.zip'}`, DNS_TUNNEL_SHA256, LINUX ? /^MasterDnsVPN_Client_Linux_AMD64(_v[\w.-]+)?$/ : /^MasterDnsVPN_Client_.*\.exe$/, exe('masterdnsvpn')],
    ['google', `https://github.com/${googleRepo}/releases/download/${GOOGLE_RELAY_VERSION}/mhrv-rs-${LINUX ? 'linux-musl-amd64.tar.gz' : 'windows-amd64.zip'}`, GOOGLE_RELAY_SHA256, LINUX ? /^mhrv-rs$/ : /^mhrv-rs\.exe$/, exe('mhrv-rs')]
  ]) {
    const dir = join(work, name)
    mkdirSync(dir, { recursive: true })
    const zipPath = join(work, `${name}.${LINUX ? 'tar.gz' : 'zip'}`)
    writeFileSync(zipPath, await pinned(url, sha))
    unpack(zipPath, dir)
    const found = readdirSync(dir, { recursive: true }).find((f) => wantedFile.test(String(f).split(/[\\/]/).pop()))
    if (!found) throw new Error(`${as} isn't in ${url}`)
    cpSync(join(dir, String(found)), join(ownWaysDir, as))
    program(join(ownWaysDir, as))
    if (name === 'dns') cpSync(join(dirname(join(dir, String(found))), 'client_config.toml'), join(ownWaysDir, 'masterdnsvpn.toml'))
  }
  writeFileSync(join(ownWaysDir, 'Code.gs'), await pinned(`https://raw.githubusercontent.com/${googleRepo}/${GOOGLE_RELAY_VERSION}/assets/apps_script/Code.gs`, GOOGLE_SCRIPT_SHA256))
  writeFileSync(join(ownWaysDir, 'LICENSE-MasterDnsVPN.txt'), await download(`https://raw.githubusercontent.com/${dnsRepo}/main/LICENSE`))
  writeFileSync(join(ownWaysDir, 'LICENSE-mhrv-rs.txt'), await download(`https://raw.githubusercontent.com/${googleRepo}/${GOOGLE_RELAY_VERSION}/LICENSE`))
  writeFileSync(
    join(ownWaysDir, 'SOURCE.txt'),
    [
      `${exe('masterdnsvpn')}: MasterDnsVPN ${DNS_TUNNEL_VERSION}'s client, renamed, otherwise unmodified; masterdnsvpn.toml is its own`,
      `  example settings (MIT, LICENSE-MasterDnsVPN.txt). https://github.com/${dnsRepo}`,
      `${exe('mhrv-rs')} and Code.gs: MasterHttpRelayVPN-RUST ${GOOGLE_RELAY_VERSION}, unmodified (MIT, LICENSE-mhrv-rs.txt).`,
      `  https://github.com/${googleRepo}`,
      'Bridge runs both as separate programs. Neither is made, owned, sponsored or endorsed by Google.',
      ''
    ].join(EOL)
  )
  for (const f of readdirSync(ownWaysDir)) if (!/^(masterdnsvpn|mhrv-rs)$/.test(f)) readable(join(ownWaysDir, f))
  rmSync(work, { recursive: true, force: true })
  console.log(`Ways of one's own -> ${ownWaysDir}`)
}

async function fetchRules() {
  mkdirSync(rulesDir, { recursive: true })
  for (const [file, url] of Object.entries(RULE_SETS)) {
    console.log(`Downloading ${url}`)
    writeFileSync(join(rulesDir, file), await download(url))
  }
  console.log(`rule-sets -> ${rulesDir}`)
}

const only = process.env.FETCH_ONLY ? new Set(process.env.FETCH_ONLY.split(',').map((x) => x.trim())) : undefined
const wanted = (name) => !only || only.has(name)
if (wanted('core')) await fetchCore()
if (wanted('xray')) await fetchXray()
if (wanted('aether')) await fetchAether()
if (wanted('tor')) await fetchTor()
if (wanted('arman')) await fetchArman()
if (wanted('perapp') && !LINUX) await fetchPerApp()
if (wanted('tun') && LINUX) buildTun()
if (wanted('hello')) buildHello()
if (wanted('free')) buildFree()
if (wanted('lantern')) buildLantern()
if (wanted('proton')) buildProton()
if (wanted('ownways')) await fetchOwnWays()
if (wanted('rules')) await fetchRules()
for (const p of [
  join(coreDir, exe('sing-box')),
  join(xrayDir, exe('xray')),
  join(aetherDir, exe('aether')),
  join(aetherDir, 'pt', exe('psiphon-tunnel-core')),
  ...[exe('tor'), exe('lyrebird'), 'pt_config.json', 'geoip'].map((f) => join(torDir, f)),
  join(freeDir, exe('bridge-free')),
  join(lanternDir, exe('bridge-lantern')),
  join(protonDir, exe('bridge-proton')),
  ...[exe('masterdnsvpn'), 'masterdnsvpn.toml', exe('mhrv-rs'), 'Code.gs'].map((f) => join(ownWaysDir, f)),
  join(foxDir, exe('bridge-fox')),
  LINUX ? join(tunDir, 'bridge-tun') : join(perAppDir, 'bridge-perapp.exe'),
  join(helloDir, exe('bridge-hello'))
])
  if (!existsSync(p)) throw new Error(`${p} is missing`)
