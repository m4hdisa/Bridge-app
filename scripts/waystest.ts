// Opens the free ways in and the combined tunnels for real, with only local ports on 127.0.0.1 (no TUN,
// no system proxy change), and prints what each carries. Safe to run on a VPS.
//   npx tsx scripts/waystest.ts               every combination, measured by the full test itself
//   npx tsx scripts/waystest.ts --connect     connects Bridge's core through some of them, as the app does
//   npx tsx scripts/waystest.ts --only warp>opera,tor
//   npx tsx scripts/waystest.ts --own links.txt --only server:0,opera>server:1   also the servers of these links
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Core } from '../src/main/core'
import { extractLinks, parseLink } from '../src/main/parser'
import { quickExit, quickPing } from '../src/main/speedtest'
import { DEFAULT_SETTINGS } from '../src/main/store'
import { newWayServer } from '../src/main/ways'
import { canNest, INNER_KINDS, type Hop, type WayKind, type WayTry } from '../src/shared/ways'

const root = join(__dirname, '..')
const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)
const dataDir = arg('--dir') ?? join(root, 'out', 'waystest')
mkdirSync(dataDir, { recursive: true })
const r = (...p: string[]) => join(root, 'resources', ...p)
const core = new Core({
  singBox: r('core', 'sing-box.exe'), xray: r('xray', 'xray.exe'), rulesDir: r('rules'), aether: r('aether', 'aether.exe'), psiphon: r('aether', 'pt', 'psiphon-tunnel-core.exe'),
  fox: r('fox', 'bridge-fox.exe'), hello: r('hello', 'bridge-hello.exe'), free: r('free', 'bridge-free.exe'), tor: r('tor', 'tor.exe'), dataDir, manageSystemProxy: false
})
if (process.argv.includes('--verbose')) core.on('log', (l: { text: string }) => console.log('   ', l.text))

const own = arg('--own') ? extractLinks(readFileSync(arg('--own')!, 'utf8')).map((l, i) => ({ ...parseLink(l), id: String(i) })) : []
core.findServer = (id) => own.find((s) => s.id === id)
const hops = (text: string): Hop[] => text.split('>').map((h) => (h.startsWith('server:') ? { kind: 'server', serverId: h.slice(7) } : { kind: h.split('@')[0] as WayKind, location: h.split('@')[1] }))
const name = (h: Hop[]) => h.map((x) => x.kind + (x.location ? `@${x.location}` : '')).join('>')
const only = arg('--only')?.split(',').map(hops)

async function all(): Promise<number> {
  const free: WayKind[] = ['warp', 'opera', 'veepn', 'tor']
  const ways = only ?? free.flatMap((outer): Hop[][] => [[{ kind: outer }], ...INNER_KINDS.filter((k) => k !== 'firefox' && k !== 'server' && canNest({ kind: outer }, { kind: k })).map((k) => [{ kind: outer }, { kind: k }])])
  const test = await core.testWays(ways.map((h) => ({ hops: h })), () => undefined)
  const show = (t: WayTry) => `${name(t.hops).padEnd(18)} ${t.state.padEnd(5)} ready ${((t.readyMs ?? 0) / 1000).toFixed(1)} s  ${t.pingMs ?? '-'}±${t.jitterMs ?? '-'} ms  ${t.mbps ?? '-'}/${t.upMbps ?? '-'} Mbps  ${t.sites?.map((s) => `${s.name[0]}${s.state === 'ok' ? '+' : s.state === 'refused' ? '!' : '-'}`).join('') ?? '-'}  udp ${t.udp ?? '-'}  lost ${t.lost ?? '-'}/${t.probes ?? '-'}  ${t.exit ?? '-'}  ${t.via ?? ''} ${t.error ?? ''}`
  for (const t of test.tries) console.log(show(t))
  console.log(`best: ${test.best === undefined ? 'none' : name(test.tries[test.best].hops)}${test.confirmed ? ' (confirmed)' : ''}, took ${Math.round((test.finishedAt! - test.startedAt) / 1000)} s`)
  return test.tries.filter((t) => t.state !== 'ok').length
}

async function connect(): Promise<number> {
  let failed = 0
  for (const h of only ?? [hops('opera'), hops('veepn'), hops('tor'), hops('tor@DE'), hops('warp>opera'), hops('opera>warp')]) {
    const port = 20000 + Math.floor(Math.random() * 20000)
    const t0 = Date.now()
    try {
      await core.start(newWayServer('way', h), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, [])
      const took = ((Date.now() - t0) / 1000).toFixed(1)
      const exit = await quickExit(port)
      const ok = core.status.state === 'running' && (await quickPing(port)) !== undefined && core.status.hops?.length === h.length
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name(h)}: connected in ${took} s, exit ${exit}`)
      if (!ok) failed++
    } catch (e) {
      failed++
      console.log(`FAIL ${name(h)}: ${e instanceof Error ? e.message : e}`)
    }
    await core.stop()
  }
  return failed
}

void (process.argv.includes('--connect') ? connect() : all()).then(
  (failed) => process.exit(failed ? 1 : 0),
  (e) => (console.error(e), process.exit(1))
)
