// System integration: admin check, relaunch elevated, system proxy, running processes. What follows is
// Windows' way; on Linux each goes to linux.ts, linuxproxy.ts or linuxapps.ts. What Bridge may do with
// the VPN adapter there is in tunhelper.ts.
import { execFile } from 'node:child_process'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'
import type { RunningProcess } from '../shared/types'
import { linuxFlushDns, linuxNetworkInfo, linuxStopLeftovers, linuxStopOrphans } from './linux'
import { linuxApps } from './linuxapps'
import { clearLinuxProxy, setLinuxProxy } from './linuxproxy'
import { LINUX } from './platform'

const exec = promisify(execFile)

function powershell(script: string): Promise<{ stdout: string }> {
  return exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  })
}

function psQuote(s: string): string {
  return "'" + s.replace(/'/g, "''") + "'"
}

export async function isAdmin(): Promise<boolean> {
  try {
    await exec('net', ['session'], { windowsHide: true })
    return true
  } catch {
    return false
  }
}

export async function relaunchAsAdmin(exe: string, args: string[]): Promise<void> {
  const argList = args.length ? ` -ArgumentList ${args.map(psQuote).join(',')}` : ''
  await powershell(`Start-Process -FilePath ${psQuote(exe)}${argList} -Verb RunAs`)
}

/**
 * Ends copies of Bridge's own engines (sing-box, Xray, Aether, Psiphon) still running from an
 * earlier run, e.g. one closed by an update or a crash while connected: Windows doesn't end child
 * programs with their parent, and a sing-box left on in a TUN mode keeps every app's traffic going
 * through it. Matched by exact path, so other copies of these programs are never touched. Returns
 * how many it ended (it can't see elevated ones when Bridge itself isn't elevated).
 */
export async function stopLeftoverEngines(paths: string[]): Promise<number> {
  if (LINUX) return linuxStopLeftovers(paths)
  const list = paths.map(psQuote).join(',')
  const { stdout } = await powershell(
    `$p = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and (@(${list}) -contains $_.Path) }); ` +
      `$p | Stop-Process -Force -ErrorAction SilentlyContinue; $p.Count`
  )
  return Number(stdout.trim()) || 0
}

/** The same for one engine that works in `folder` and whose own parent is gone, while Bridge runs. */
export async function stopOrphans(exe: string, folder: string): Promise<number> {
  if (LINUX) return linuxStopOrphans(exe, folder)
  const { stdout } = await powershell(
    `$p = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq ${psQuote(exe)} -and "$($_.CommandLine)".Contains(${psQuote(folder)}) -and -not (Get-Process -Id $_.ParentProcessId -ErrorAction SilentlyContinue) }); ` +
      `$p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; $p.Count`
  )
  return Number(stdout.trim()) || 0
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port
      srv.close(() => resolve(port))
    })
  })
}

const INTERNET_SETTINGS = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
// Tells WinINet-based apps (browsers, etc.) to re-read the proxy settings right away.
const REFRESH = `
Add-Type -Namespace Bridge -Name WinInet -MemberDefinition '[DllImport("wininet.dll")] public static extern bool InternetSetOption(System.IntPtr h, int o, System.IntPtr b, int l);'
[void][Bridge.WinInet]::InternetSetOption([System.IntPtr]::Zero, 39, [System.IntPtr]::Zero, 0)
[void][Bridge.WinInet]::InternetSetOption([System.IntPtr]::Zero, 37, [System.IntPtr]::Zero, 0)
`

const RUN_ONCE = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'
const PROXY_CLEANUP_VALUE = 'BridgeClearProxy'

/**
 * Command Windows runs at the next sign-in if Bridge never got to turn its proxy off (shutdown
 * or power loss while connected). Otherwise every browser keeps using a port nothing listens on
 * and looks offline until Bridge is opened. Windows limits RunOnce commands to 260 characters.
 */
export function proxyCleanupCommand(port: number, settingsPath = INTERNET_SETTINGS): string {
  return `powershell -w hidden -nop -c "$p='${settingsPath}';if((gp $p).ProxyServer -eq '127.0.0.1:${port}'){sp $p ProxyEnable 0}"`
}

export async function setSystemProxy(port: number): Promise<void> {
  if (LINUX) return setLinuxProxy(port)
  const private172 = Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*`).join(';')
  const bypass = `localhost;127.*;10.*;${private172};192.168.*;<local>`
  await powershell(`
Set-ItemProperty -Path '${RUN_ONCE}' -Name ${PROXY_CLEANUP_VALUE} -Value ${psQuote(proxyCleanupCommand(port))}
Set-ItemProperty -Path '${INTERNET_SETTINGS}' -Name ProxyEnable -Value 1
Set-ItemProperty -Path '${INTERNET_SETTINGS}' -Name ProxyServer -Value '127.0.0.1:${port}'
Set-ItemProperty -Path '${INTERNET_SETTINGS}' -Name ProxyOverride -Value '${bypass}'
${REFRESH}`)
}

/** Turns the system proxy off, but only if it still points at our local port. */
export async function clearSystemProxy(port: number): Promise<void> {
  if (LINUX) return clearLinuxProxy(port)
  await powershell(`
Remove-ItemProperty -Path '${RUN_ONCE}' -Name ${PROXY_CLEANUP_VALUE} -ErrorAction SilentlyContinue
$s = Get-ItemProperty -Path '${INTERNET_SETTINGS}'
if ($s.ProxyServer -eq '127.0.0.1:${port}') {
  Set-ItemProperty -Path '${INTERNET_SETTINGS}' -Name ProxyEnable -Value 0
  ${REFRESH}
}`)
}

/**
 * True if the real adapter (or, when it isn't known, any adapter except Bridge's) has a real
 * internet IPv6 address (2000::/3). Link-local (fe80), private (fc00/fd00), Teredo (2001:0) and
 * 6to4 (2002) addresses don't count: Windows has those on networks without IPv6 too. Other
 * tools' adapters don't count either: WARP's or another VPN's tunnel can have a public IPv6
 * address on a network that has none.
 */
export function hasInternetIpv6(realAdapter?: string, interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): boolean {
  return !!internetIpv6(realAdapter, interfaces)
}

/** That address itself (see hasInternetIpv6), if there is one. */
export function internetIpv6(realAdapter?: string, interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string | undefined {
  return Object.entries(interfaces)
    .filter(([name]) => (realAdapter ? name === realAdapter : name !== 'Bridge'))
    .flatMap(([, addresses]) => addresses ?? [])
    .find((a) => a.family === 'IPv6' && !a.internal && /^[23]/.test(a.address) && !/^(2001:0:|2002:)/i.test(a.address))?.address
}

export interface NetworkInfo {
  /** The real (physical) adapter that carries the default route, e.g. "Wi-Fi". */
  interfaceAlias?: string
  /** Its IPv4 DNS servers. */
  dnsServers: string[]
  /** Other virtual adapters that are up: tunnels of other VPN / game tools that may conflict. */
  otherTunnels: string[]
  /** Every IPv4 default route except Bridge's, best first, e.g. "Wi-Fi (metric 25)". For the log. */
  defaultRoutes: string[]
  /**
   * Bind Bridge's own traffic to the physical adapter: true when another tunnel is up or
   * any virtual adapter holds a default route, so traffic can't wander into it.
   */
  bindPhysical: boolean
  /** Another VPN tool's adapter, used for apps set to "Other VPN". */
  otherInterface?: string
}

/**
 * Looks at the network before TUN starts: which real adapter goes to the internet,
 * its DNS, and which other tunnels (WARP, game boosters, other VPNs) are active.
 */
export async function networkInfo(): Promise<NetworkInfo> {
  if (LINUX) return linuxNetworkInfo()
  try {
    const { stdout } = await powershell(`
$phys = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up')
$metric = { $_.RouteMetric + (Get-NetIPInterface -InterfaceIndex $_.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).InterfaceMetric }
$routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Where-Object { $_.InterfaceAlias -ne 'Bridge' })
$best = $routes | Where-Object { $phys.ifIndex -contains $_.ifIndex } | Sort-Object $metric | Select-Object -First 1
if (-not $best) { $best = $routes | Sort-Object $metric | Select-Object -First 1 }
$dns = @()
if ($best) { $dns = @((Get-DnsClientServerAddress -InterfaceIndex $best.ifIndex -AddressFamily IPv4).ServerAddresses) }
$virtual = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'Bridge' -and ($phys.ifIndex -notcontains $_.ifIndex) -and $_.InterfaceDescription -notmatch 'Hyper-V|Loopback|Bluetooth|VirtualBox|VMware' })
# Only adapters that are up carry traffic; others may keep a stale default route
# (EZConnect's WireSock adapter does, even with EZConnect closed).
$others = @($virtual | Where-Object { $_.Status -eq 'Up' } | ForEach-Object { "$($_.Name) ($($_.InterfaceDescription))" })
$tunnelRoutes = @($routes | Where-Object { $virtual.ifIndex -contains $_.ifIndex } | Sort-Object $metric)
$virtualRoute = $tunnelRoutes.Count -gt 0
# The other tool's adapter for "Other VPN" apps: prefer one that is up, else one holding a
# default route (it comes up when that tool connects, even after Bridge started).
$upTunnel = $tunnelRoutes | Where-Object { $i = $_.ifIndex; ($virtual | Where-Object ifIndex -eq $i).Status -eq 'Up' } | Select-Object -First 1
$otherIf = if ($upTunnel) { $upTunnel.InterfaceAlias } elseif ($tunnelRoutes.Count) { $tunnelRoutes[0].InterfaceAlias } else { ($virtual | Where-Object Status -eq 'Up' | Select-Object -First 1).Name }
$defaults = @($routes | Sort-Object $metric | ForEach-Object { "$($_.InterfaceAlias) (metric $(& $metric))" })
[pscustomobject]@{ alias = $best.InterfaceAlias; dns = $dns; others = $others; defaults = $defaults; virtualRoute = $virtualRoute; otherIf = $otherIf } | ConvertTo-Json -Compress`)
    const j = JSON.parse(stdout.trim() || '{}') as { alias?: string; dns?: string[] | string; others?: string[] | string; defaults?: string[] | string; virtualRoute?: boolean; otherIf?: string }
    const arr = (v?: string[] | string) => (Array.isArray(v) ? v : v ? [v] : [])
    const otherTunnels = arr(j.others)
    return {
      interfaceAlias: j.alias || undefined,
      dnsServers: arr(j.dns).filter((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip)),
      otherTunnels,
      defaultRoutes: arr(j.defaults),
      bindPhysical: otherTunnels.length > 0 || !!j.virtualRoute,
      otherInterface: j.otherIf || undefined
    }
  } catch {
    return { dnsServers: [], otherTunnels: [], defaultRoutes: [], bindPhysical: false }
  }
}

/**
 * Adds (or removes) one host route per IPv4 address on an adapter. They live in the active
 * store only, so a reboot or the adapter going away clears them too.
 */
export async function setHostRoutes(ips: string[], interfaceAlias: string, add: boolean): Promise<void> {
  if (!ips.length) return
  const list = ips.map((ip) => psQuote(`${ip}/32`)).join(',')
  const alias = psQuote(interfaceAlias)
  await powershell(
    add
      ? `foreach ($p in @(${list})) { New-NetRoute -DestinationPrefix $p -InterfaceAlias ${alias} -NextHop 0.0.0.0 -RouteMetric 0 -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Out-Null }`
      : `foreach ($p in @(${list})) { Remove-NetRoute -DestinationPrefix $p -InterfaceAlias ${alias} -Confirm:$false -ErrorAction SilentlyContinue }`
  )
}

/** Clears the system's DNS cache, so apps don't keep fake IPs after disconnecting. */
export async function flushDns(): Promise<void> {
  if (LINUX) return linuxFlushDns()
  await exec('ipconfig', ['/flushdns'], { windowsHide: true }).catch(() => undefined)
}

/** Running processes that have a readable exe path, one entry per exe. `own`: Bridge's own programs. On Linux also the installed apps. */
export async function listProcesses(own: (path: string) => boolean = () => false): Promise<RunningProcess[]> {
  if (LINUX) return linuxApps(own)
  const { stdout } = await powershell(
    'Get-Process | Where-Object { $_.Path } | Select-Object ProcessName, Path | Sort-Object Path -Unique | ConvertTo-Json -Compress'
  )
  if (!stdout.trim()) return []
  const raw = JSON.parse(stdout) as { ProcessName: string; Path: string } | { ProcessName: string; Path: string }[]
  const items = Array.isArray(raw) ? raw : [raw]
  return items
    .filter((p) => !/^[a-z]:\\windows\\/i.test(p.Path))
    .map((p) => ({ name: p.Path.split('\\').pop() || p.ProcessName, path: p.Path }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
