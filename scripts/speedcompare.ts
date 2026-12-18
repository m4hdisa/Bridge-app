// How fast a way carries data once connected, for comparing versions: it also runs on older ones.
//   npx tsx scripts/speedcompare.ts --only warp>opera,opera>warp [--rounds 3] [--dir X] [--verbose]
// --direct: without steady.ts in the path. --nospare: no second WARP tunnel standing by.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { connect } from 'node:net'
import { Core } from '../src/main/core'
import { DEFAULT_SETTINGS } from '../src/main/store'
import { newWayServer } from '../src/main/ways'
import type { Hop, WayKind } from '../src/shared/ways'

const root = join(__dirname, '..')
const arg = (name: string, other: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : other)
const dataDir = arg('--dir', join(root, 'out', 'speedcompare'))
mkdirSync(dataDir, { recursive: true })
const r = (...p: string[]) => join(root, 'resources', ...p)
const core = new Core({
  singBox: r('core', 'sing-box.exe'), xray: r('xray', 'xray.exe'), rulesDir: r('rules'), aether: r('aether', 'aether.exe'), psiphon: r('aether', 'pt', 'psiphon-tunnel-core.exe'),
  fox: r('fox', 'bridge-fox.exe'), hello: r('hello', 'bridge-hello.exe'), free: r('free', 'bridge-free.exe'), tor: r('tor', 'tor.exe'), ownways: r('ownways'), dataDir, manageSystemProxy: false
} as ConstructorParameters<typeof Core>[0])
let via = ''
if (process.argv.includes('--direct')) Object.assign(core, { steadyTunnel: (_: string, cancelled: () => boolean, open: (halt: () => boolean, spare: boolean) => unknown) => open(cancelled, false) })
if (process.argv.includes('--nospare')) void import('../src/main/steady').then((m) => (m.STEADY.spareAfterMs = 1e9))
core.on('log', (l: { text: string }) => {
  if (process.argv.includes('--verbose')) console.log('   ', new Date().toISOString().slice(14, 21), l.text)
  // Which kinds of tunnel were started, and which gateway each got to.
  const m = /^\[(warp[^\]]*)\].*(?:using cloudflare edge|wireguard (?:endpoint|peer)) (\S+)/i.exec(l.text)
  if (m) via += `${via ? ', ' : ''}${m[1]} ${m[2]}`
  if (/second tunnel is ready/.test(l.text)) via += ' +spare'
})

/** What the test site said instead of sending anything, if it did. */
let refused = ''

/** Mbit/s over `n` connections in `ms`, through the local HTTP proxy. */
async function down(port: number, n: number, ms: number): Promise<number> {
  let bytes = 0
  const began = Date.now()
  let first = 0
  await Promise.all(Array.from({ length: n }, () => new Promise<void>((done) => {
    const s = connect(port, '127.0.0.1')
    let up = false
    const end = () => (s.destroy(), done())
    s.on('connect', () => s.write('CONNECT edgedl.me.gvt1.com:80 HTTP/1.1\r\nHost: edgedl.me.gvt1.com:80\r\n\r\n'))
    s.on('data', (d) => {
      if (!up) return (up = true), void s.write('GET /edgedl/chrome/install/GoogleChromeStandaloneEnterprise64.msi HTTP/1.1\r\nHost: edgedl.me.gvt1.com\r\nConnection: close\r\n\r\n')
      if (!first && !/^HTTP\/1.1 200/.test(d.toString('latin1', 0, 12))) refused = d.toString('latin1', 9, 40).split('\r')[0]
      first ||= Date.now()
      bytes += d.length
    })
    s.on('error', end)
    s.on('close', end)
    setTimeout(end, ms)
  })))
  return first ? (bytes * 8) / 1000 / (began + ms - first) : 0
}

/** How long a tiny page takes, the middle of `n` in a row. */
async function ping(port: number, n: number): Promise<number> {
  const all: number[] = []
  for (let i = 0; i < n; i++) {
    const t0 = Date.now()
    await new Promise<void>((done) => {
      const s = connect(port, '127.0.0.1', () => s.write('GET http://www.gstatic.com/generate_204 HTTP/1.1\r\nHost: www.gstatic.com\r\nConnection: close\r\n\r\n'))
      s.once('data', () => (all.push(Date.now() - t0), s.destroy()))
      s.on('error', () => undefined)
      s.on('close', () => done())
      s.setTimeout(8000, () => s.destroy())
    })
  }
  return all.sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? -1
}

async function main(): Promise<void> {
  for (const way of arg('--only', 'warp>opera,opera>warp').split(',')) {
    for (let i = 0; i < Number(arg('--rounds', '3')); i++) {
      const hops: Hop[] = way.split('>').map((kind) => ({ kind: kind as WayKind }))
      const port = 20000 + Math.floor(Math.random() * 20000)
      const t0 = Date.now()
      via = ''
      try {
        await core.start(newWayServer('way', hops), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, [])
      } catch (e) {
        console.log(`${way}: did not connect (${e instanceof Error ? e.message : e})`)
        continue
      }
      const took = (Date.now() - t0) / 1000
      await new Promise((r) => setTimeout(r, 8000))
      refused = ''
      const ms = await ping(port, 9)
      const one = await down(port, 1, 6000)
      const six = await down(port, 6, 6000)
      console.log(`${way}: connected in ${took.toFixed(1)} s; page ${ms} ms; one connection ${one.toFixed(0)} Mbit/s, six ${six.toFixed(0)} Mbit/s${refused ? ` (the site said ${refused})` : ''} ${via ? `[${via}]` : ''}`)
      await core.stop()
    }
  }
}
void main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)))
