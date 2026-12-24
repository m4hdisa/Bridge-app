// Downloads the sing-box core, the Xray core, the Aether core (free WARP server), Arman VPN's core
// (Firefox VPN) and the Iran routing rule-sets into resources/.
// Usage: node scripts/fetch-core.mjs [sing-box version] [xray version] [aether version]
// FETCH_ONLY=aether (or a comma list of core, xray, aether, tor, arman, perapp, hello, free, lantern, proton, ownways, rules) fetches just
// those; Bridge's own helpers need Go, so updating one core this way leaves them alone.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyBridgeUpstream } from '../native/lantern/radiance/apply.mjs'

const SING_BOX_VERSION = process.argv[2] || '1.14.4'
// Xray runs only the configs sing-box can't (xhttp, VLESS Encryption, ...).
const XRAY_VERSION = process.argv[3] || '26.10.21'
// Aether runs the built-in free WARP server (Cloudflare WARP over MASQUE / WireGuard).
const AETHER_VERSION = process.argv[4] || '2.5.0'
// Arman VPN's core runs the Firefox VPN way in (github.com/armanlife/arman-vpn-client, GPL-3.0).
// Its Windows release has no core-only download, so the core is taken from the app's zip, pinned
// to this hash (from the release's SHA256SUMS.txt).
const ARMAN_VERSION = '1.0.22'
const ARMAN_SHA256 = '68ee3c2d7783f2af675c54da715a75e356c255436042b4223c2610a919fc32bb'
// Tor is the Tor Project's own Windows build (tor.exe, its lyrebird for bridges, and the bridges it
// ships with), pinned to the hash in that release's sha256sums-signed-build.txt.
const TOR_VERSION = '16.0.4'
const TOR_SHA256 = 'a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9'
// The ways a user sets up for the worst days (see src/main/ownways.ts): a tunnel inside DNS questions, and
// a relay through the user's own script on Google. Both MIT, both pinned to their release's hash.
const DNS_TUNNEL_VERSION = 'v2026.11.18.210322-7198b45'
const DNS_TUNNEL_SHA256 = '168b6a3f88d49b7bb4856069c95cf2c487637e4123526a616f28e7958ea315ad'
const GOOGLE_RELAY_VERSION = 'v1.9.38'
const GOOGLE_RELAY_SHA256 = '36fce2bc0977e3d123bb01f61649496fd7d59c0867bed3ebfe5d83b852a21c5c'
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

async function download(url) {
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

async function fetchCore() {
  const name = `sing-box-${SING_BOX_VERSION}-windows-amd64`
  const url = `https://github.com/SagerNet/sing-box/releases/download/v${SING_BOX_VERSION}/${name}.zip`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const work = join(tmpdir(), `bridge-core-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, 'core.zip')
  writeFileSync(zipPath, zip)
  execFileSync(TAR, ['-xf', zipPath, '-C', work])
  const extracted = join(work, name)
  rmSync(coreDir, { recursive: true, force: true })
  mkdirSync(coreDir, { recursive: true })
  // libcronet.dll (9 MB) is only for NaiveProxy outbounds, which Bridge doesn't import; sing-box
  // runs every other protocol without it.
  for (const file of readdirSync(extracted)) if (file.toLowerCase() !== 'libcronet.dll') cpSync(join(extracted, file), join(coreDir, file))
  rmSync(work, { recursive: true, force: true })
  console.log(`sing-box ${SING_BOX_VERSION} -> ${coreDir}`)
}

async function fetchXray() {
  const url = `https://github.com/XTLS/Xray-core/releases/download/v${XRAY_VERSION}/Xray-windows-64.zip`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const work = join(tmpdir(), `bridge-xray-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, 'xray.zip')
  writeFileSync(zipPath, zip)
  execFileSync(TAR, ['-xf', zipPath, '-C', work])
  rmSync(xrayDir, { recursive: true, force: true })
  mkdirSync(xrayDir, { recursive: true })
  // Only the engine itself; Bridge does its routing in sing-box, so no geo data files.
  for (const file of ['xray.exe', 'LICENSE']) cpSync(join(work, file), join(xrayDir, file))
  rmSync(work, { recursive: true, force: true })
  console.log(`Xray ${XRAY_VERSION} -> ${xrayDir}`)
}

async function fetchAether() {
  const url = `https://github.com/CluvexStudio/Aether/releases/download/v${AETHER_VERSION}/aether-windows-x86_64.zip`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const expected = (await download(`${url}.sha256`)).toString().trim().split(/\s+/)[0].toLowerCase()
  const actual = createHash('sha256').update(zip).digest('hex')
  if (actual !== expected) throw new Error(`Aether checksum mismatch: got ${actual}, release says ${expected}`)
  const work = join(tmpdir(), `bridge-aether-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, 'aether.zip')
  writeFileSync(zipPath, zip)
  execFileSync(TAR, ['-xf', zipPath, '-C', work])
  rmSync(aetherDir, { recursive: true, force: true })
  mkdirSync(aetherDir, { recursive: true })
  // The WARP engine, the Psiphon client it chains into for an exit outside Iran, and their
  // licenses. The Tor helper in pt\ is not used: Tor is the Tor Project's own program (see fetchTor).
  cpSync(join(work, 'aether.exe'), join(aetherDir, 'aether.exe'))
  mkdirSync(join(aetherDir, 'pt'), { recursive: true })
  cpSync(join(work, 'pt', 'psiphon-tunnel-core.exe'), join(aetherDir, 'pt', 'psiphon-tunnel-core.exe'))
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
      'Bridge runs this aether.exe unmodified, as a separate program, for its free WARP server.',
      'pt\\psiphon-tunnel-core.exe comes unmodified from the same Aether release: Psiphon, GPL-3.0 (see pt\\psiphon-tunnel-core-LICENSE.txt),',
      'source code: https://github.com/Psiphon-Labs/psiphon-tunnel-core',
      ''
    ].join('\r\n')
  )
  rmSync(work, { recursive: true, force: true })
  console.log(`Aether ${AETHER_VERSION} -> ${aetherDir}`)
}

const torDir = join(root, 'resources', 'tor')

async function fetchTor() {
  const file = `tor-expert-bundle-windows-x86_64-${TOR_VERSION}.tar.gz`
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
  cpSync(join(work, 'tor', 'tor.exe'), join(torDir, 'tor.exe'))
  for (const f of ['lyrebird.exe', 'pt_config.json']) cpSync(join(work, 'tor', 'pluggable_transports', f), join(torDir, f))
  // For choosing the exit's country. The IPv6 one (17 MB) isn't worth its size.
  cpSync(join(work, 'data', 'geoip'), join(torDir, 'geoip'))
  for (const f of ['tor.txt', 'lyrebird.txt', 'libevent.txt', 'openssl.txt', 'zlib.txt']) cpSync(join(work, 'docs', f), join(torDir, 'licenses', f))
  writeFileSync(
    join(torDir, 'SOURCE.txt'),
    [
      `tor.exe, lyrebird.exe, pt_config.json and geoip come unmodified from the Tor Project's Tor Expert Bundle ${TOR_VERSION} for Windows.`,
      'Their licenses are in licenses\\. Source code: https://gitlab.torproject.org/tpo/core/tor and',
      'https://gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/lyrebird',
      'Bridge runs them as separate programs. "Tor" is a trademark of The Tor Project, Inc.; Bridge is made independently',
      'of the Tor Project and is not sponsored or endorsed by it.',
      ''
    ].join('\r\n')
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
    throw new Error('Building bridge-perapp.exe, bridge-hello.exe and bridge-free.exe needs Go 1.26 or newer (https://go.dev/dl/); put it on PATH or set GO to its go.exe')
  }
  return go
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
  execFileSync(goTool(), ['build', '-trimpath', '-ldflags', '-s -w -buildid=', '-o', join(perAppDir, 'bridge-perapp.exe'), '.'], {
    cwd: join(root, 'native', 'perapp'),
    env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit'
  })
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
    ].join('\r\n')
  )
  console.log(`Per-App files -> ${perAppDir}`)
}

// Hidden name (see src/main/hello.ts): Bridge's own bridge-hello.exe, built here from native/hello.
const helloDir = join(root, 'resources', 'hello')

function buildHello() {
  rmSync(helloDir, { recursive: true, force: true })
  mkdirSync(helloDir, { recursive: true })
  console.log('Building bridge-hello.exe')
  execFileSync(goTool(), ['build', '-trimpath', '-ldflags', '-s -w -buildid=', '-o', join(helloDir, 'bridge-hello.exe'), '.'], {
    cwd: join(root, 'native', 'hello'),
    env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit'
  })
  writeFileSync(
    join(helloDir, 'SOURCE.txt'),
    ['bridge-hello.exe: part of Bridge (GPL-3.0-or-later), source in native/hello. Built on golang.org/x/sys', '  (BSD-3-Clause, Copyright 2009 The Go Authors).', ''].join('\r\n')
  )
  console.log(`Hidden-name helper -> ${helloDir}`)
}

// Opera's free VPN, VeePN's free locations, VPN Gate, and what finds a way into Tor (see src/main/ways.ts): Bridge's
// own bridge-free.exe, built here from native/free.
const freeDir = join(root, 'resources', 'free')

function buildFree() {
  rmSync(freeDir, { recursive: true, force: true })
  mkdirSync(freeDir, { recursive: true })
  console.log('Building bridge-free.exe')
  execFileSync(goTool(), ['build', '-trimpath', '-ldflags', '-s -w -buildid=', '-o', join(freeDir, 'bridge-free.exe'), '.'], {
    cwd: join(root, 'native', 'free'),
    env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit'
  })
  // gVisor's own copy of the Apache License, from the module the build just used.
  const gvisor = execFileSync(goTool(), ['list', '-m', '-f', '{{.Dir}}', 'gvisor.dev/gvisor'], { cwd: join(root, 'native', 'free'), encoding: 'utf8' }).trim()
  cpSync(join(gvisor, 'LICENSE'), join(freeDir, 'LICENSE-Apache-2.0.txt'))
  writeFileSync(
    join(freeDir, 'SOURCE.txt'),
    [
      'bridge-free.exe: part of Bridge (GPL-3.0-or-later), source in native/free.',
      "How Opera's and VeePN's services are spoken to follows opera-proxy (github.com/Snawoot/opera-proxy and",
      '  github.com/Alexey71/opera-proxy, MIT) and VPeeN (github.com/SirBNL/VPeeN, MIT).',
      "VPN Gate's servers are found through the list it publishes for clients of one's own (vpngate.net),",
      '  and reached with an OpenVPN client of Bridge\'s own, written for it.',
      'Built on gVisor (gvisor.dev) and github.com/google/btree, both Apache-2.0 (Copyright The gVisor Authors,',
      '  Copyright Google Inc.; license text in LICENSE-Apache-2.0.txt), and golang.org/x/sys and x/time',
      '  (BSD-3-Clause, Copyright The Go Authors).',
      'Not made, owned, sponsored or endorsed by Opera, VeePN, the VPN Gate project or the Tor Project.',
      ''
    ].join('\r\n')
  )
  console.log(`Free networks helper -> ${freeDir}`)
}

// Proton VPN with the user's own account (see src/main/proton.ts): Bridge's own bridge-proton.exe, built here from
// native/proton (the same source as the Android app's libproton.so).
const protonDir = join(root, 'resources', 'proton')

function buildProton() {
  rmSync(protonDir, { recursive: true, force: true })
  mkdirSync(protonDir, { recursive: true })
  console.log('Building bridge-proton.exe')
  execFileSync(goTool(), ['build', '-trimpath', '-buildvcs=false', '-ldflags', '-s -w -buildid=', '-o', join(protonDir, 'bridge-proton.exe'), '.'], {
    cwd: join(root, 'native', 'proton'),
    env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit'
  })
  // gVisor's own copy of the Apache License, from the module the build just used.
  const gvisor = execFileSync(goTool(), ['list', '-m', '-f', '{{.Dir}}', 'gvisor.dev/gvisor'], { cwd: join(root, 'native', 'proton'), encoding: 'utf8' }).trim()
  cpSync(join(gvisor, 'LICENSE'), join(protonDir, 'LICENSE-Apache-2.0.txt'))
  writeFileSync(
    join(protonDir, 'SOURCE.txt'),
    [
      "bridge-proton.exe: part of Bridge (GPL-3.0-or-later), source in native/proton. It signs in with the user's own",
      "  Proton account and connects to Proton VPN's WireGuard servers, as Proton's own apps do (github.com/ProtonVPN, GPL-3.0).",
      'Built on go-srp (github.com/ProtonMail/go-srp, MIT, Copyright Proton AG) with go-crypto and bcrypt of Proton',
      '  (BSD-3-Clause), wireguard-go (golang.zx2c4.com/wireguard, MIT, Copyright WireGuard LLC), gVisor (Apache-2.0,',
      '  LICENSE-Apache-2.0.txt) and golang.org/x/crypto, x/net and x/sys (BSD-3-Clause, Copyright The Go Authors).',
      'Proton and Proton VPN are trademarks of Proton AG. Bridge is not made, sponsored or endorsed by Proton AG.',
      ''
    ].join('\r\n')
  )
  console.log(`Proton VPN helper -> ${protonDir}`)
}

// Lantern (see src/main/ways.ts): bridge-lantern.exe, radiance with native/lantern/main.go.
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
  console.log('Building bridge-lantern.exe')
  execFileSync(goTool(), ['build', '-tags', `novpn,${RADIANCE_TAGS}`, '-trimpath', '-buildvcs=false', '-ldflags', '-s -w -buildid=', '-o', join(lanternDir, 'bridge-lantern.exe'), './cmd/bridge-lantern'], {
    cwd: work,
    env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit'
  })
  cpSync(join(work, 'LICENSE'), join(lanternDir, 'LICENSE-GPL-3.0.txt'))
  writeFileSync(
    join(lanternDir, 'SOURCE.txt'),
    [
      `bridge-lantern.exe: Lantern's client core radiance (github.com/getlantern/radiance, GPL-3.0), commit ${RADIANCE_COMMIT},`,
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
  const url = `${base}/Arman-VPN-${ARMAN_VERSION}-Windows-x64.zip`
  console.log(`Downloading ${url}`)
  const zip = await download(url)
  const actual = createHash('sha256').update(zip).digest('hex')
  if (actual !== ARMAN_SHA256) throw new Error(`Arman VPN zip: checksum mismatch, got ${actual}, expected ${ARMAN_SHA256}`)
  const work = join(tmpdir(), `bridge-arman-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const zipPath = join(work, 'arman.zip')
  writeFileSync(zipPath, zip)
  execFileSync(TAR, ['-xf', zipPath, '-C', work])
  rmSync(foxDir, { recursive: true, force: true })
  mkdirSync(foxDir, { recursive: true })
  cpSync(join(work, 'Arman VPN', 'core', 'arman-vpn-core.exe'), join(foxDir, 'bridge-fox.exe'))
  writeFileSync(join(foxDir, 'LICENSE'), await download(`https://raw.githubusercontent.com/armanlife/arman-vpn-client/v${ARMAN_VERSION}/LICENSE`))
  writeFileSync(
    join(foxDir, 'SOURCE.txt'),
    [
      `bridge-fox.exe is arman-vpn-core.exe from Arman VPN ${ARMAN_VERSION}, renamed and otherwise unmodified,`,
      'licensed under GPL-3.0 (see LICENSE).',
      `Source code: https://github.com/armanlife/arman-vpn-client/tree/v${ARMAN_VERSION}`,
      '',
      'Bridge runs this program unmodified, as a separate program, for its Firefox VPN way in.',
      'It is not made, owned, sponsored or endorsed by Mozilla.'
    ].join('\r\n')
  )
  rmSync(work, { recursive: true, force: true })
  console.log(`Arman VPN core ${ARMAN_VERSION} -> ${join(foxDir, 'bridge-fox.exe')}`)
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
    ['dns', `https://github.com/${dnsRepo}/releases/download/${DNS_TUNNEL_VERSION}/MasterDnsVPN_Client_Windows_AMD64.zip`, DNS_TUNNEL_SHA256, /^MasterDnsVPN_Client_.*\.exe$/, 'masterdnsvpn.exe'],
    ['google', `https://github.com/${googleRepo}/releases/download/${GOOGLE_RELAY_VERSION}/mhrv-rs-windows-amd64.zip`, GOOGLE_RELAY_SHA256, /^mhrv-rs\.exe$/, 'mhrv-rs.exe']
  ]) {
    const dir = join(work, name)
    mkdirSync(dir, { recursive: true })
    const zipPath = join(work, `${name}.zip`)
    writeFileSync(zipPath, await pinned(url, sha))
    execFileSync(TAR, ['-xf', zipPath, '-C', dir])
    const found = readdirSync(dir, { recursive: true }).find((f) => wantedFile.test(String(f).split(/[\\/]/).pop()))
    if (!found) throw new Error(`${as} isn't in ${url}`)
    cpSync(join(dir, String(found)), join(ownWaysDir, as))
    if (name === 'dns') cpSync(join(dirname(join(dir, String(found))), 'client_config.toml'), join(ownWaysDir, 'masterdnsvpn.toml'))
  }
  writeFileSync(join(ownWaysDir, 'Code.gs'), await pinned(`https://raw.githubusercontent.com/${googleRepo}/${GOOGLE_RELAY_VERSION}/assets/apps_script/Code.gs`, GOOGLE_SCRIPT_SHA256))
  writeFileSync(join(ownWaysDir, 'LICENSE-MasterDnsVPN.txt'), await download(`https://raw.githubusercontent.com/${dnsRepo}/main/LICENSE`))
  writeFileSync(join(ownWaysDir, 'LICENSE-mhrv-rs.txt'), await download(`https://raw.githubusercontent.com/${googleRepo}/${GOOGLE_RELAY_VERSION}/LICENSE`))
  writeFileSync(
    join(ownWaysDir, 'SOURCE.txt'),
    [
      `masterdnsvpn.exe: MasterDnsVPN ${DNS_TUNNEL_VERSION}'s client, renamed, otherwise unmodified; masterdnsvpn.toml is its own`,
      `  example settings (MIT, LICENSE-MasterDnsVPN.txt). https://github.com/${dnsRepo}`,
      `mhrv-rs.exe and Code.gs: MasterHttpRelayVPN-RUST ${GOOGLE_RELAY_VERSION}, unmodified (MIT, LICENSE-mhrv-rs.txt).`,
      `  https://github.com/${googleRepo}`,
      'Bridge runs both as separate programs. Neither is made, owned, sponsored or endorsed by Google.',
      ''
    ].join('\r\n')
  )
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
if (wanted('perapp')) await fetchPerApp()
if (wanted('hello')) buildHello()
if (wanted('free')) buildFree()
if (wanted('lantern')) buildLantern()
if (wanted('proton')) buildProton()
if (wanted('ownways')) await fetchOwnWays()
if (wanted('rules')) await fetchRules()
for (const f of ['masterdnsvpn.exe', 'masterdnsvpn.toml', 'mhrv-rs.exe', 'Code.gs']) if (!existsSync(join(ownWaysDir, f))) throw new Error(`${f} missing after extraction`)
if (!existsSync(join(coreDir, 'sing-box.exe'))) throw new Error('sing-box.exe missing after extraction')
if (!existsSync(join(xrayDir, 'xray.exe'))) throw new Error('xray.exe missing after extraction')
if (!existsSync(join(aetherDir, 'aether.exe'))) throw new Error('aether.exe missing after extraction')
if (!existsSync(join(aetherDir, 'pt', 'psiphon-tunnel-core.exe'))) throw new Error('psiphon-tunnel-core.exe missing after extraction')
for (const f of ['tor.exe', 'lyrebird.exe', 'pt_config.json', 'geoip']) if (!existsSync(join(torDir, f))) throw new Error(`${f} missing after extraction`)
if (!existsSync(join(freeDir, 'bridge-free.exe'))) throw new Error('bridge-free.exe missing after the build')
if (!existsSync(join(lanternDir, 'bridge-lantern.exe'))) throw new Error('bridge-lantern.exe missing after the build')
if (!existsSync(join(protonDir, 'bridge-proton.exe'))) throw new Error('bridge-proton.exe missing after the build')
if (!existsSync(join(foxDir, 'bridge-fox.exe'))) throw new Error('bridge-fox.exe missing after extraction')
if (!existsSync(join(perAppDir, 'bridge-perapp.exe'))) throw new Error('bridge-perapp.exe missing after the build')
if (!existsSync(join(helloDir, 'bridge-hello.exe'))) throw new Error('bridge-hello.exe missing after the build')
