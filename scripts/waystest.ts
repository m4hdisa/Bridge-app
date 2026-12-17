// Opens the free ways in and the combined tunnels for real, with only local ports on 127.0.0.1 (no TUN,
// no system proxy change), and prints what each carries. Safe to run on a VPS.
//   npx tsx scripts/waystest.ts               every way and combination, as the app's full test does
//   npx tsx scripts/waystest.ts --interrupt   connects while the full test runs
//   npx tsx scripts/waystest.ts --alone       pretend networks on which WARP fails while other ways are tested
//   npx tsx scripts/waystest.ts --connect     connects Bridge's core through some of them, as the app does
//   npx tsx scripts/waystest.ts --cut         the WARP tunnel in use goes silent: another has to take over
//   npx tsx scripts/waystest.ts --emergency   emergency mode, and its way going silent twice
//   npx tsx scripts/waystest.ts --cancel      disconnects in the middle of connecting
//   npx tsx scripts/waystest.ts --only warp>opera,tor
//   npx tsx scripts/waystest.ts --own links.txt --connect --only opera>server:1   also the servers of these links
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { connect as dial, createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { Core } from '../src/main/core'
import { extractLinks, parseLink } from '../src/main/parser'
import { quickExit, quickPing } from '../src/main/speedtest'
import { DEFAULT_SETTINGS } from '../src/main/store'
import { newWayServer, type Opened } from '../src/main/ways'
import { newWarpServer } from '../src/main/warp'
import { runWayTest } from '../src/main/waytest'
import type { ServerProfile } from '../src/shared/types'
import { waysToTest, type Hop, type WayKind, type WayTest, type WayTry } from '../src/shared/ways'

const root = join(__dirname, '..')
const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)
const dataDir = arg('--dir') ?? join(root, 'out', 'waystest')
mkdirSync(dataDir, { recursive: true })
const r = (...p: string[]) => join(root, 'resources', ...p)
const core = new Core({
  singBox: r('core', 'sing-box.exe'), xray: r('xray', 'xray.exe'), rulesDir: r('rules'), aether: r('aether', 'aether.exe'), psiphon: r('aether', 'pt', 'psiphon-tunnel-core.exe'),
  fox: r('fox', 'bridge-fox.exe'), hello: r('hello', 'bridge-hello.exe'), free: r('free', 'bridge-free.exe'), tor: r('tor', 'tor.exe'), ownways: r('ownways'), dataDir, manageSystemProxy: false
})
if (process.argv.includes('--verbose')) core.on('log', (l: { text: string }) => console.log('   ', new Date().toISOString().slice(14, 21), l.text))

const own = arg('--own') ? extractLinks(readFileSync(arg('--own')!, 'utf8')).map((l, i) => ({ ...parseLink(l), id: String(i) })) : []
core.findServer = (id) => own.find((s) => s.id === id)
const hops = (text: string): Hop[] => text.split('>').map((h) => (h.startsWith('server:') ? { kind: 'server', serverId: h.slice(7) } : { kind: h.split('@')[0] as WayKind, location: h.split('@')[1] }))
const name = (h: Hop[]) => h.map((x) => x.kind + (x.location ? `@${x.location}` : '')).join('>')
const only = arg('--only')?.split(',').map(hops)

async function all(): Promise<number> {
  const test = await core.testWays(only ?? waysToTest(false), () => undefined)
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
      const ok = core.status.state === 'running' && (await quickPing(port)) !== undefined && (h.length > 1 ? core.status.hops?.length === h.length : core.status.hops?.slice(-1)[0].kind === h[0].kind)
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name(h)}: connected in ${took} s as ${name(core.status.hops ?? [])}, exit ${exit}${core.status.relaysFailed ? `, no answer: ${core.status.relaysFailed.join(', ')}` : ''}`)
      if (!ok) failed++
    } catch (e) {
      failed++
      console.log(`FAIL ${name(h)}: ${e instanceof Error ? e.message : e}`)
    }
    await core.stop()
  }
  return failed
}

/** Connect pressed while the full test is busy: it must end the test and connect. */
async function interrupt(): Promise<number> {
  const test = core.testWays(waysToTest(false), () => undefined)
  await new Promise((r) => setTimeout(r, 12000))
  const t0 = Date.now()
  await core.start(newWayServer('way', hops('opera')), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: 23456 }, [])
  const took = (Date.now() - t0) / 1000
  const ok = core.status.state === 'running' && (await quickPing(23456)) !== undefined
  console.log(`${ok ? 'ok  ' : 'FAIL'} connected ${took.toFixed(1)} s after pressing Connect during the test; test running: ${(await test).running}`)
  await new Promise((r) => setTimeout(r, 4000))
  const still = (await quickPing(23456)) !== undefined
  console.log(`${still ? 'ok  ' : 'FAIL'} still connected after the test cleaned up`)
  await core.stop()
  return ok && still ? 0 : 1
}

/** A local SOCKS proxy on the plain internet; it goes silent `cutAfterMs` after opening. */
function plainProxy(cutAfterMs = Infinity): Promise<Opened> {
  const openedAt = Date.now()
  const silent = () => Date.now() - openedAt > cutAfterMs
  const server = createServer((c) => {
    c.on('error', () => undefined)
    let got = Buffer.alloc(0)
    let greeted = false
    const read = (d: Buffer) => {
      got = Buffer.concat([got, d])
      if (!greeted && got.length >= 3) (greeted = true), (got = got.subarray(2 + got[1])), c.write(Buffer.from([5, 0]))
      if (!greeted || got.length < 10) return
      if (got[1] !== 1) return void c.end(Buffer.from([5, 7, 0, 1, 0, 0, 0, 0, 0, 0]))
      const name = got[3] === 3
      const end = name ? 5 + got[4] : 8
      if (got.length < end + 2) return
      const host = name ? got.subarray(5, end).toString() : got.subarray(4, 8).join('.')
      c.off('data', read)
      const out = dial({ host, port: got.readUInt16BE(end) }, () => c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])))
      out.on('error', () => c.destroy())
      out.on('close', () => c.destroy())
      c.on('close', () => out.destroy())
      c.on('data', (b) => !silent() && out.write(b))
      out.on('data', (b) => !silent() && c.write(b))
    }
    c.on('data', read)
  })
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ port: (server.address() as AddressInfo).port, stop: async () => void server.close() } as Opened)))
}

/** What the full test makes of WARP when it does badly in the crowd: each opening of WARP does what its turn in `turns` says. */
async function alone(): Promise<number> {
  let failed = 0
  const cases: { name: string; turns: ('fails' | 'cut' | 'holds')[]; state: string; opened: number }[] = [
    { name: 'fails among the others, works alone', turns: ['fails', 'fails', 'holds'], state: 'ok', opened: 3 },
    { name: 'cut among the others, works alone', turns: ['cut', 'holds'], state: 'ok', opened: 2 },
    { name: 'cut alone once, then holds', turns: ['cut', 'cut', 'holds'], state: 'ok', opened: 3 },
    { name: 'never works', turns: ['fails', 'fails', 'fails'], state: 'fail', opened: 3 },
    { name: 'always cut', turns: ['cut', 'cut', 'cut'], state: 'cut', opened: 3 },
    { name: 'works at once: not tried again', turns: ['holds'], state: 'ok', opened: 1 }
  ]
  const results = await Promise.all(
    cases.map(async (c) => {
      const test: WayTest = { running: true, startedAt: Date.now(), tries: [{ hops: [{ kind: 'warp' }], state: 'waiting' }, { hops: [{ kind: 'opera' }], state: 'waiting' }] }
      let turn = 0
      let before = 0
      await runWayTest(test, {
        // The last opening is the one that confirms the winner.
        open: async (hop) => {
          if (hop.kind !== 'warp') return plainProxy()
          if (test.step !== 'confirm') before++
          const does = c.turns[Math.min(turn++, c.turns.length - 1)]
          if (does === 'fails') throw new Error('no working gateway')
          return plainProxy(does === 'cut' ? 12_000 : undefined)
        },
        name: (h) => h.kind, log: (text) => process.argv.includes('--verbose') && console.log('   ', c.name, '|', text), show: () => undefined, stopped: () => false
      })
      return { c, x: test.tries[0], before, best: test.best }
    })
  )
  for (const { c, x, before, best } of results) {
    const ok = x.state === c.state && before === c.opened && best !== undefined
    if (!ok) failed++
    console.log(`${ok ? 'ok  ' : 'FAIL'} WARP ${c.name}: ${x.state}, opened ${before} times${x.error ? ` (${x.error})` : ''}`)
  }
  return failed
}

/** Freezes or wakes a program, the way a tunnel goes silent on a filtered line: it runs on and nothing comes back. */
function freeze(pid: number, on: boolean): void {
  const call = on ? 'NtSuspendProcess' : 'NtResumeProcess'
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `$t = Add-Type -PassThru -Name F -Namespace N -MemberDefinition '[DllImport("ntdll.dll")] public static extern int ${call}(IntPtr h);'; [void]$t::${call}((Get-Process -Id ${pid}).Handle)`], { windowsHide: true, stdio: 'ignore' })
}

/** The WARP tunnel in use goes silent while connected: apps have to be on another one within seconds, without a new connect. */
async function cut(): Promise<number> {
  let failed = 0
  for (const h of only ?? [hops('opera>warp'), hops('warp>opera'), hops('warp')]) {
    const port = 20000 + Math.floor(Math.random() * 20000)
    await core.start(newWayServer('way', h), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, [])
    const since = core.status.startedAt
    const steady = [...(core as unknown as { steady: Set<{ active: Opened; spare?: Opened; moves: number }> }).steady][0]
    for (const round of ['with a spare ready', 'with none yet']) {
      for (let i = 0; i < 400 && round === 'with a spare ready' && !steady.spare; i++) await new Promise((r) => setTimeout(r, 100))
      const pid = steady.active.child!.pid!
      const spare = !!steady.spare
      const moves = steady.moves
      const t0 = Date.now()
      freeze(pid, true)
      let back: number | undefined
      while (back === undefined && Date.now() - t0 < 40_000) if (steady.moves > moves && (await quickPing(port, 2000)) !== undefined) back = Date.now() - t0
        else await new Promise((r) => setTimeout(r, 100))
      const ok = back !== undefined && core.status.state === 'running' && core.status.startedAt === since
      if (!ok) failed++
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name(h)}, ${round}${spare ? '' : ' (none there)'}: apps were back after ${back === undefined ? 'never' : `${(back / 1000).toFixed(1)} s`}, ${core.status.state}, ${core.status.startedAt === since ? 'same connection' : 'connected anew'}`)
      try {
        process.kill(pid)
      } catch {
        // Bridge ended it already.
      }
    }
    await core.stop()
  }
  return failed
}

/** Disconnecting at any moment of connecting has to end that connect: before 0.9.8 it could wait for ever ("reply was never sent"). */
async function cancel(): Promise<number> {
  let failed = 0
  const ways: [string, ServerProfile][] = [['warp', { ...newWarpServer(), id: 'w' }], ['opera>warp', newWayServer('way', hops('opera>warp'))]]
  for (const [title, server] of ways)
    for (const after of [100, 400, 800, 1300, 2000]) {
      const started = core.start(server, { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: 20000 + Math.floor(Math.random() * 20000) }, []).then(() => 'connected', (e) => `ended (${e instanceof Error ? e.message : e})`)
      await new Promise((r) => setTimeout(r, after))
      await core.stop()
      const end = await Promise.race([started, new Promise<string>((r) => setTimeout(() => r('still waiting'), 8000))])
      if (end === 'still waiting') failed++
      console.log(`${end === 'still waiting' ? 'FAIL' : 'ok  '} ${title}, disconnected after ${after} ms: ${end}`)
      await core.stop()
    }
  return failed
}

/** One that ended in the meantime is as good as silent. */
function tryFreeze(pid: number): void {
  try {
    freeze(pid, true)
  } catch {
    // Ended.
  }
}

/** Emergency mode: it connects by itself, and when its way goes silent it moves to another without disconnecting. */
async function emergency(): Promise<number> {
  const port = 20000 + Math.floor(Math.random() * 20000)
  const inner = core as unknown as { emergency?: { way: { name: string }; opened: Opened } }
  let failed = 0
  const say = (ok: boolean, text: string) => (ok || failed++, console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`))
  say((await core.withAnyWay((p) => quickPing(p))) !== undefined && core.status.state === 'stopped', 'disconnected: one thing goes through whichever way opens')
  const ended = core.withAnyWay((_, signal) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('ended'))))).catch((e: Error) => e.message)
  await new Promise((r) => setTimeout(r, 6000))
  const t0 = Date.now()
  await core.start(newWayServer('e', []), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, [])
  say((await ended) === 'ended', 'connecting meanwhile ends it')
  say(core.status.state === 'running' && (await quickPing(port)) !== undefined, `emergency mode connected with ${inner.emergency?.way.name} in ${((Date.now() - t0) / 1000).toFixed(1)} s, exit ${await quickExit(port)}`)
  const began = core.status.startedAt
  for (let i = 0; i < 2; i++) {
    await new Promise((r) => setTimeout(r, 4000))
    const was = inner.emergency!.way.name
    // All of the way's tunnels, also the ones it opens in place of the silent ones: the whole network is blocked.
    const frozen = new Set<number>()
    const children = () => [...(core as unknown as { warpChildren: Set<{ pid?: number; spawnargs: string[] }> }).warpChildren].filter((c) => c.pid && (was === 'WARP' ? /aether\.exe/.test(c.spawnargs[0]) && !c.spawnargs.includes('--psiphon-only') : was === 'Psiphon' ? c.spawnargs.includes('--psiphon-only') : c.spawnargs[1] === was.toLowerCase()))
    const t1 = Date.now()
    while (inner.emergency?.way.name === was && Date.now() - t1 < 90_000) {
      for (const c of children()) if (!frozen.has(c.pid!)) (frozen.add(c.pid!), tryFreeze(c.pid!))
      await new Promise((r) => setTimeout(r, 100))
    }
    const back = (await quickPing(port, 10_000)) !== undefined
    say(back && core.status.state === 'running' && core.status.startedAt === began, `${was} went silent: moved to ${inner.emergency?.way.name} after ${((Date.now() - t1) / 1000).toFixed(1)} s, ${core.status.emergency?.map((e) => `${e.hops[0].kind} ${e.state}`).join(', ')}`)
  }
  await core.stop()
  // The silent ones too: one left behind would hold its files.
  say(!(core as unknown as { warpChildren: Set<unknown> }).warpChildren.size, 'nothing is left running')
  return failed
}

void (process.argv.includes('--emergency') ? emergency() : process.argv.includes('--cancel') ? cancel() : process.argv.includes('--cut') ? cut() : process.argv.includes('--alone') ? alone() : process.argv.includes('--connect') ? connect() : process.argv.includes('--interrupt') ? interrupt() : all()).then(
  (failed) => process.exit(failed ? 1 : 0),
  (e) => (console.error(e), process.exit(1))
)
