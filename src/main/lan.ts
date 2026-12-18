// What sharing the VPN over the local network needs from Windows: this computer's addresses there,
// a free port, and Windows Firewall letting the devices of that network (and nobody else) in.
import { execFile } from 'node:child_process'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'
import { LINUX } from './platform'

const exec = promisify(execFile)
const RULE = 'Bridge LAN sharing'

const isLanIpv4 = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
/** Adapters that lead to programs on this computer, not to other devices. */
const VIRTUAL = /^bridge$|vethernet|virtualbox|vmware|wsl|docker|loopback/i

/** This computer's addresses on its local networks; `not`: adapters of other VPNs. 192.168 first, as home networks have it. */
export function lanAddresses(not: string[] = [], interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const found = Object.entries(interfaces)
    .filter(([name]) => !VIRTUAL.test(name) && !not.includes(name))
    .flatMap(([, addresses]) => addresses ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal && isLanIpv4(a.address))
    .map((a) => a.address)
  return [...found.filter((a) => a.startsWith('192.168.')), ...found.filter((a) => !a.startsWith('192.168.'))]
}

export function portIsFree(port: number, address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer()
    srv.once('error', () => resolve(false))
    srv.listen({ port, host: address, exclusive: true }, () => srv.close(() => resolve(true)))
  })
}

const netsh = (...args: string[]) => exec('netsh.exe', ['advfirewall', 'firewall', ...args], { windowsHide: true })

/**
 * Lets the devices of the local network reach `program` (sing-box). False without administrator
 * rights; Windows then asks the user itself. A "no" given to Windows' question earlier is a rule
 * that blocks the program, so its old rules go first.
 */
export async function allowLan(program: string): Promise<boolean> {
  // Linux desktops let them in unless the user turned a firewall on, which is theirs to open.
  if (LINUX) return true
  await netsh('delete', 'rule', 'name=all', 'dir=in', `program=${program}`).catch(() => undefined)
  return netsh('add', 'rule', `name=${RULE}`, 'dir=in', 'action=allow', `program=${program}`, 'remoteip=localsubnet', 'enable=yes', 'profile=any').then(
    () => true,
    () => false
  )
}

/** Takes that rule away once sharing is turned off. */
export async function forgetLan(): Promise<void> {
  if (LINUX) return
  await netsh('delete', 'rule', `name=${RULE}`).catch(() => undefined)
}
