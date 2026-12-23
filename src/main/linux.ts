// Linux's side of system.ts: the network, leftover engines and the DNS cache. Everything here is
// read from /proc and /sys, so it needs no rights and no extra packages.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { promisify } from 'node:util'
import type { NetworkInfo } from './system'

const exec = promisify(execFile)
const NET = '/sys/class/net'
/** Bridge's own adapter (interface_name in config.ts). */
const OWN_ADAPTER = 'Bridge'

function read(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

export interface LinuxRoute {
  adapter: string
  gateway: string
  metric: number
}

/** The IPv4 default routes in /proc/net/route, best first. */
export function parseDefaultRoutes(text: string): LinuxRoute[] {
  return text
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((f) => f.length >= 8 && f[1] === '00000000' && f[7] === '00000000')
    .map((f) => ({
      adapter: f[0],
      // Little-endian hex: 0101A8C0 is 192.168.1.1.
      gateway: (f[2].match(/../g) ?? []).map((b) => parseInt(b, 16)).reverse().join('.'),
      metric: Number(f[6])
    }))
    .sort((a, b) => a.metric - b.metric)
}

/** Every IPv4 address after a "nameserver" or on a "Link 2 (eth0): ..." line. */
export function parseDnsServers(text: string): string[] {
  const all = text
    .split('\n')
    .filter((l) => /^\s*nameserver\s/.test(l) || /^Link \d+ /.test(l))
    .flatMap((l) => l.replace(/^Link \d+ \([^)]*\):/, '').match(/\b\d+\.\d+\.\d+\.\d+\b/g) ?? [])
  return [...new Set(all)]
}

/** A real card. A dial-up connection (PPPoE, a SIM modem) is the user's own internet too, not another VPN's tunnel. */
const isHardware = (name: string) => existsSync(`${NET}/${name}/device`) || /^(ppp|wwan)\d/.test(name)
const isUp = (name: string) => (Number(read(`${NET}/${name}/flags`).trim()) & 1) === 1

/** WireGuard, or a TUN adapter (OpenVPN, other VPN apps). Bridges, containers and virtual machines' adapters are not tunnels. */
function isTunnel(name: string): boolean {
  if (name === OWN_ADAPTER || isHardware(name)) return false
  if (/^DEVTYPE=wireguard$/m.test(read(`${NET}/${name}/uevent`))) return true
  // 65534: no hardware address, which is TUN; virtual machines use TAP.
  return existsSync(`${NET}/${name}/tun_flags`) && read(`${NET}/${name}/type`).trim() === '65534'
}

/**
 * The adapter this computer is online through: the best default route that is no VPN's. Containers' and virtual
 * machines' adapters (docker0, br-..., virbr0) come and go with what runs in them, and aren't the network.
 */
export function linuxOnlineAdapter(): string | undefined {
  const routes = parseDefaultRoutes(read('/proc/net/route')).filter((r) => r.adapter !== OWN_ADAPTER && !isTunnel(r.adapter))
  return (routes.find((r) => isHardware(r.adapter)) ?? routes[0])?.adapter
}

async function dnsServers(adapter?: string): Promise<string[]> {
  if (adapter) {
    const own = await exec('resolvectl', ['dns', adapter], { timeout: 3000 }).then(({ stdout }) => parseDnsServers(stdout), () => [])
    if (own.length) return own
  }
  return parseDnsServers(read('/etc/resolv.conf'))
}

export async function linuxNetworkInfo(): Promise<NetworkInfo> {
  const routes = parseDefaultRoutes(read('/proc/net/route')).filter((r) => r.adapter !== OWN_ADAPTER)
  const best = routes.find((r) => isHardware(r.adapter)) ?? routes.find((r) => !isTunnel(r.adapter)) ?? routes[0]
  let names: string[] = []
  try {
    names = readdirSync(NET)
  } catch {
    // No /sys: the routes are still known.
  }
  const tunnels = names.filter((n) => isTunnel(n) && isUp(n))
  const tunnelRoute = routes.find((r) => tunnels.includes(r.adapter))
  return {
    interfaceAlias: best?.adapter,
    dnsServers: await dnsServers(best?.adapter),
    otherTunnels: tunnels,
    defaultRoutes: routes.map((r) => `${r.adapter} (metric ${r.metric})`),
    bindPhysical: tunnels.length > 0,
    otherInterface: tunnelRoute?.adapter ?? tunnels[0]
  }
}

/** systemd-resolved keeps answers; other systems ask again each time. Never asks for a password. */
export async function linuxFlushDns(): Promise<void> {
  await exec('resolvectl', ['--no-ask-password', 'flush-caches'], { timeout: 3000 }).catch(() => undefined)
}

/**
 * No memory dump when Bridge crashes, which Electron does when the screen goes away under it (the
 * user signs out). The system would write several GB, with the servers' keys in them, and keep the
 * VPN on with nothing to turn it off until that is done.
 */
export function linuxNoCoreDumps(): void {
  execFile('prlimit', ['--pid', String(process.pid), '--core=0:0'], () => undefined)
}

/** Whether this desktop shows tray icons. GNOME doesn't without an extension (Ubuntu comes with it). */
export async function hasTray(): Promise<boolean> {
  const ask = ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.NameHasOwner', 'string:org.kde.StatusNotifierWatcher']
  return exec('dbus-send', ask, { timeout: 2000 }).then(({ stdout }) => /boolean true/.test(stdout), () => false)
}

/** Every process of this user with the program it runs. Other users' programs can't be read. */
export function userProcesses(): { pid: number; path: string }[] {
  const out: { pid: number; path: string }[] = []
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue
    try {
      const path = readlinkSync(`/proc/${name}/exe`).replace(/ \(deleted\)$/, '')
      if (path.startsWith('/')) out.push({ pid: Number(name), path })
    } catch {
      // Another user's, a kernel thread, or gone by now.
    }
  }
  return out
}

/** An AppImage is mounted in a new folder on every start, so one path there stands for all of them. */
export const withoutMount = (path: string) => path.replace(/^.*\/\.mount_([^/]{1,6}?)[^/]{6}\//, '/.mount_$1/')

/** See stopOrphans in system.ts: whose parent is no longer one of Bridge's programs (it was given to init). */
export function linuxStopOrphans(exe: string, folder: string): number {
  const all = userProcesses()
  const ours = withoutMount(exe)
  const resources = withoutMount(exe).replace(/\/(aether|tor|free|ownways)\/.*$/, '/')
  let ended = 0
  for (const p of all) {
    if (withoutMount(p.path) !== ours || !read(`/proc/${p.pid}/cmdline`).split('\0').some((a) => a.includes(folder))) continue
    const parent = Number(read(`/proc/${p.pid}/stat`).replace(/^.*\) /, '').split(' ')[1])
    const parentPath = all.find((x) => x.pid === parent)?.path
    if (parent === process.pid || (parentPath && withoutMount(parentPath).startsWith(resources))) continue
    try {
      process.kill(p.pid, 'SIGKILL')
      ended++
    } catch {
      // Gone meanwhile.
    }
  }
  return ended
}

/** See stopLeftoverEngines in system.ts. */
export function linuxStopLeftovers(paths: string[]): number {
  const ours = new Set(paths.map(withoutMount))
  const found = userProcesses().filter((p) => p.pid !== process.pid && ours.has(withoutMount(p.path)))
  let ended = 0
  for (const { pid } of found) {
    try {
      process.kill(pid, 'SIGKILL')
      ended++
    } catch {
      // Gone meanwhile.
    }
  }
  return ended
}
