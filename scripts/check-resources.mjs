// Run before every installer build (npm run dist): refuses to build when a file Bridge needs at
// run time is missing from resources/. scripts/fetch-core.mjs puts them there, and if a run of it
// stops halfway (bridge-perapp.exe needs Go, for one), the build would otherwise ship without them.
// That happened with 0.7.7 to 0.7.9: no bridge-perapp.exe, so Per-App said "The driver is not
// installed" even after installing it.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const linux = (process.env.BRIDGE_TARGET || process.platform) === 'linux'
const exe = (name) => (linux ? name : `${name}.exe`)
const needed = [
  exe('core/sing-box'),
  exe('xray/xray'),
  exe('aether/aether'),
  exe('aether/pt/psiphon-tunnel-core'),
  exe('tor/tor'),
  exe('tor/lyrebird'),
  'tor/pt_config.json',
  'tor/geoip',
  exe('fox/bridge-fox'),
  'fox/LICENSE',
  ...(linux
    ? ['tun/bridge-tun']
    : ['perapp/bridge-perapp.exe', 'perapp/install-driver.ps1', 'perapp/WindowsPacketFilter-3.6.2.1-x64.msi.bin', 'perapp/WindowsPacketFilter-EULA.rtf']),
  exe('hello/bridge-hello'),
  exe('free/bridge-free'),
  exe('lantern/bridge-lantern'),
  exe('proton/bridge-proton'),
  exe('ownways/masterdnsvpn'),
  'ownways/masterdnsvpn.toml',
  exe('ownways/mhrv-rs'),
  'ownways/Code.gs',
  'rules/geoip-ir.srs',
  'rules/geosite-ir.srs',
  'rules/geoip-ru.srs',
  'rules/geosite-category-ru.srs',
  'rules/geoip-cn.srs',
  'rules/geosite-cn.srs',
  'icon.png',
  'sni.txt'
]
const missing = needed.filter((f) => {
  const p = join(root, 'resources', f)
  return !existsSync(p) || statSync(p).size === 0
})
if (missing.length) {
  console.error(`Missing from resources/: ${missing.join(', ')}. Run: GO=<path to Go's go program> npm run fetch-core`)
  process.exit(1)
}
// Everything in these folders is shipped. Go leaves the old program behind as "<name>~" when it builds over one in
// use, which made 0.9.9 about 3 MB bigger.
const stray = readdirSync(join(root, 'resources'), { recursive: true }).filter((f) => /(~|\.(bak|old|tmp|orig))$/i.test(f))
if (stray.length) {
  console.error(`Left over in resources/, delete before building: ${stray.join(', ')}`)
  process.exit(1)
}
console.log(`resources/: all ${needed.length} files Bridge needs are there`)
