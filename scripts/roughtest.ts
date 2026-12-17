// A line like the one in the owner's log of 2026-12-17: every half a minute it holds everything for some seconds and
// then goes on. Connects for real (local ports on 127.0.0.1 only), freezes the tunnels' programs that often, and
// counts how often an open connection is cut and how long requests wait. It also runs on older versions, to compare.
//   npx tsx scripts/roughtest.ts --only warp>opera,opera>warp [--stall 9] [--rounds 4] [--dir X] [--verbose]
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { join } from 'node:path'
import { Core } from '../src/main/core'
import { DEFAULT_SETTINGS } from '../src/main/store'
import { newWayServer } from '../src/main/ways'
import type { Hop, WayKind } from '../src/shared/ways'

const root = join(__dirname, '..')
const arg = (name: string, other: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : other)
const dataDir = arg('--dir', join(root, 'out', 'roughtest'))
mkdirSync(dataDir, { recursive: true })
const r = (...p: string[]) => join(root, 'resources', ...p)
const paths = {
  singBox: r('core', 'sing-box.exe'), xray: r('xray', 'xray.exe'), rulesDir: r('rules'), aether: r('aether', 'aether.exe'), psiphon: r('aether', 'pt', 'psiphon-tunnel-core.exe'),
  fox: r('fox', 'bridge-fox.exe'), hello: r('hello', 'bridge-hello.exe'), free: r('free', 'bridge-free.exe'), tor: r('tor', 'tor.exe'), ownways: r('ownways'), dataDir, manageSystemProxy: false
}
const core = new Core(paths)
if (process.argv.includes('--verbose')) core.on('log', (l: { text: string }) => console.log('   ', new Date().toISOString().slice(14, 21), l.text))
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** One connection kept open through the VPN, with a small request a second on it. */
class Client {
  private socket?: Socket
  private timer?: NodeJS.Timeout
  private askedAt = 0
  cuts = 0
  times: number[] = []
  longest = 0
  constructor(private readonly port: number) {}
  start(): void {
    this.open()
    this.timer = setInterval(() => {
      if (this.askedAt) this.longest = Math.max(this.longest, Date.now() - this.askedAt)
    }, 200)
  }
  private open(): void {
    const s = (this.socket = connect(this.port, '127.0.0.1'))
    let up = false
    s.on('connect', () => s.write('CONNECT www.cloudflare.com:80 HTTP/1.1\r\nHost: www.cloudflare.com:80\r\n\r\n'))
    const ask = () => s.destroyed || ((this.askedAt ||= Date.now()), s.write('GET /cdn-cgi/trace HTTP/1.1\r\nHost: www.cloudflare.com\r\n\r\n'))
    s.on('data', (d) => {
      const first = !up
      up = true
      if (!first && this.askedAt) {
        if (!/HTTP\/1\.1 [23]/.test(d.toString('latin1', 0, 12))) return
        this.times.push(Date.now() - this.askedAt)
        this.askedAt = 0
      }
      setTimeout(ask, first ? 0 : 1000)
    })
    s.on('error', () => undefined)
    s.on('close', () => {
      if (this.socket !== s) return
      if (up) this.cuts++
      setTimeout(() => this.socket === s && this.open(), 300)
    })
  }
  stop(): void {
    clearInterval(this.timer)
    const s = this.socket
    this.socket = undefined
    s?.destroy()
  }
}

const HELPER = `$t = Add-Type -PassThru -Name F -Namespace N -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);';`
/** Holds every tunnel's program this process runs for `ms`. */
async function stall(ms: number): Promise<void> {
  const list = execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${process.pid}' | Where-Object { $_.Name -match '^(aether|bridge-free|psiphon|bridge-hello|tor|bridge-fox)' } | ForEach-Object { $_.ProcessId }`], { encoding: 'utf8' })
  const pids = list.split(/\s+/).filter(Boolean).join(',')
  if (!pids) return
  const p = spawn('powershell.exe', ['-NoProfile', '-Command', `${HELPER} $l = Get-Process -Id ${pids} -ErrorAction SilentlyContinue; foreach ($x in $l) { [void]$t::NtSuspendProcess($x.Handle) }; Start-Sleep -Milliseconds ${ms}; foreach ($x in $l) { [void]$t::NtResumeProcess($x.Handle) }`], { windowsHide: true, stdio: 'ignore' })
  await new Promise((r) => p.once('close', r))
}

async function main(): Promise<void> {
  const rounds = Number(arg('--rounds', '4'))
  const ms = Number(arg('--stall', '9')) * 1000
  for (const way of arg('--only', 'warp>opera,opera>warp').split(',')) {
    const hops: Hop[] = way.split('>').map((kind) => ({ kind: kind as WayKind }))
    const port = 20000 + Math.floor(Math.random() * 20000)
    const t0 = Date.now()
    try {
      await core.start(newWayServer('way', hops), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, [])
    } catch (e) {
      console.log(`${way}: did not connect (${e instanceof Error ? e.message : e})`)
      continue
    }
    const took = (Date.now() - t0) / 1000
    const client = new Client(port)
    client.start()
    await pause(25_000)
    const calm = [...client.times].sort((a, b) => a - b)
    const calmCuts = client.cuts
    for (let i = 0; i < rounds; i++) {
      await stall(ms)
      await pause(20_000)
    }
    const s = core.status
    console.log(`${way}: connected in ${took.toFixed(1)} s, ping ${calm[calm.length >> 1] ?? '-'} ms (${calm.length} answers, ${calmCuts} cuts in calm); ${rounds} holds of ${ms / 1000} s: ${client.cuts - calmCuts} cuts, longest wait ${(client.longest / 1000).toFixed(1)} s, ${client.times.length} answers, ${s.state}`)
    client.stop()
    await core.stop()
  }
}
void main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)))
