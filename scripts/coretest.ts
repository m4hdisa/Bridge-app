// Safe core test: starts sing-box with only a local proxy on 127.0.0.1 (no TUN, no
// system proxy change), checks the Clash API, sends a request through the local proxy,
// runs the latency test flow, then stops. Safe to run on a VPS.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Core } from '../src/main/core'
import { parseLink } from '../src/main/parser'
import { DEFAULT_SETTINGS } from '../src/main/store'
import type { TrafficStats } from '../src/shared/types'

const root = join(__dirname, '..')
const dataDir = mkdtempSync(join(tmpdir(), 'bridge-coretest-'))
const core = new Core({
  singBox: join(root, 'resources', 'core', 'sing-box.exe'),
  xray: join(root, 'resources', 'xray', 'xray.exe'),
  rulesDir: join(root, 'resources', 'rules'),
  dataDir,
  manageSystemProxy: false,
  lanListen: '127.0.0.1'
})

// A fake server: connecting through it will fail, which is expected.
const fake = parseLink('vless://b831381d-6324-4d53-ad4f-8cda48b30811@127.0.0.1:9?security=none&type=tcp#Fake')
const port = 20000 + Math.floor(Math.random() * 20000)

let failed = 0
const check = (cond: boolean, msg: string) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${msg}`)
  if (!cond) failed++
}

/** Sends an HTTP proxy request to the local mixed inbound; we only care that the proxy answered. */
function viaProxy(): Promise<number> {
  return new Promise((resolve) => {
    const req = request({ host: '127.0.0.1', port, method: 'GET', path: 'http://example.com/', headers: { Host: 'example.com' }, timeout: 8000 }, (res) => {
      res.resume()
      resolve(res.statusCode || 0)
    })
    req.on('error', () => resolve(-1))
    req.on('timeout', () => req.destroy())
    req.end()
  })
}

async function main() {
  const statuses: string[] = []
  let stats: TrafficStats | undefined
  core.on('status', (s) => statuses.push(s.state))
  core.on('stats', (s) => (stats = s))

  console.log('Start (system-proxy mode, system proxy NOT changed)')
  await core.start(fake, { ...DEFAULT_SETTINGS, mode: 'system-proxy', mixedPort: port, logLevel: 'debug' }, [])
  check(core.status.state === 'running', 'core is running')
  // "starting" repeats while connecting, once per progress step; what matters is the order.
  const states = statuses.filter((s, i) => s !== statuses[i - 1])
  check(states.join(',') === 'starting,running', `status events: ${states.join(',')}`)
  check(statuses.length > 2, `connecting reported progress (${statuses.length - 1} starting events)`)

  await viaProxy()
  // The fake server is unreachable, so we only check that the request reached sing-box and was routed to it.
  check(core.logs.some((l) => /example\.com/.test(l.text) && /outbound\/vless\[proxy\]|proxy/.test(l.text)), 'request through local proxy was routed to the proxy outbound')
  await new Promise((r) => setTimeout(r, 2500))
  check(stats !== undefined, 'traffic stats arrive from the Clash API')

  // The probe port must reach the VPN outbound regardless of mode / app rules.
  const beforeProbe = core.logs.length
  await new Promise<void>((resolve) => {
    const s = connect({ host: '127.0.0.1', port: core.probePort! }, () => {
      // SOCKS5 greeting + CONNECT example.com:80
      s.write(Buffer.from([5, 1, 0]))
      s.once('data', () => {
        const host = Buffer.from('example.com')
        s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, host.length]), host, Buffer.from([0, 80])]))
        setTimeout(() => {
          s.destroy()
          resolve()
        }, 1500)
      })
    })
    s.on('error', () => resolve())
  })
  check(core.logs.slice(beforeProbe).some((l) => /inbound\/socks\[probe-in\]/.test(l.text)) && core.logs.slice(beforeProbe).some((l) => /outbound\/vless\[proxy\]/.test(l.text)), 'probe port always exits through the VPN')

  await core.checkHealth()
  const h = core.status.health
  check(h?.server?.ok === false && !!h.server.error, `health: dead VPN server reported as down (${h?.server?.error})`)
  check(h?.internet?.ok === true, `health: direct internet reported as up (${h?.internet?.latency} ms)`)

  console.log('Stop')
  await core.stop()
  check(core.status.state === 'stopped', 'core stopped')
  check(statuses.at(-1) === 'stopped', 'stopped status event')

  console.log('Latency test flow')
  const results = await core.testLatency([fake], DEFAULT_SETTINGS.testUrl)
  check(results.get(fake.id) === -1, `fake server reports timeout (${results.get(fake.id)})`)

  // A server sing-box refuses to load must not break the test for the others.
  const broken = { ...fake, id: 'broken', name: 'Broken', outbound: { ...fake.outbound, flow: 'not-a-real-flow' } }
  const fake2 = { ...fake, id: 'fake2', name: 'Fake 2' }
  const mixed = await core.testLatency([fake, broken, fake2], DEFAULT_SETTINGS.testUrl)
  check(mixed.size === 3 && mixed.get('broken') === -1, `broken server skipped, others still tested (${[...mixed.entries()].map(([k, v]) => `${k.slice(0, 6)}=${v}`).join(' ')})`)
  check(core.logs.some((l) => /skipping "Broken"/.test(l.text)), 'skip is explained in the log')

  console.log('Sharing over LAN (listening on 127.0.0.1 only, for the test)')
  {
    const uuid = 'b831381d-6324-4d53-ad4f-8cda48b30811'
    const [vless, shared] = [port + 30, port + 31]
    const file = join(dataDir, 'lan-server.json')
    writeFileSync(file, JSON.stringify({ log: { disabled: true }, inbounds: [{ type: 'vless', listen: '127.0.0.1', listen_port: vless, users: [{ uuid }] }], outbounds: [{ type: 'direct' }] }))
    const child = spawn(join(root, 'resources', 'core', 'sing-box.exe'), ['run', '-c', file], { windowsHide: true })
    const own = createServer((_, res) => res.end('own')).listen(port + 33, '127.0.0.1')
    const get = (through: number, url: string, auth?: string) =>
      new Promise<number>((resolve) => {
        const req = request({ agent: false, host: '127.0.0.1', port: through, path: url, headers: { Host: new URL(url).host, ...(auth ? { 'Proxy-Authorization': `Basic ${Buffer.from(auth).toString('base64')}` } : {}) }, timeout: 8000 }, (res) => {
          res.resume()
          resolve(res.statusCode || 0)
        })
        req.on('error', () => resolve(-1))
        req.on('timeout', () => req.destroy())
        req.end()
      })
    const site = 'http://www.gstatic.com/generate_204'
    try {
      await new Promise((r) => setTimeout(r, 1500))
      const server = parseLink(`vless://${uuid}@127.0.0.1:${vless}?security=none&type=tcp#Lan`)
      const settings = { ...DEFAULT_SETTINGS, mode: 'proxy-only' as const, mixedPort: shared, lanShare: true }
      await core.start(server, settings, [])
      check(core.status.lan?.port === shared + 1, `shared on port ${core.status.lan?.port}`)
      check((await get(shared + 1, site)) === 204, 'another device reaches the internet through it')
      check((await get(shared, `http://127.0.0.1:${port + 33}/`)) === 200 && (await get(shared + 1, `http://127.0.0.1:${port + 33}/`)) !== 200 && (await get(shared + 1, `http://localhost:${port + 33}/`)) !== 200, "but not this computer's own programs")
      await core.stop()
      await core.start(server, { ...settings, lanPassword: 'secret' }, [])
      const asked = [await get(shared + 1, site), await get(shared + 1, site, 'bridge:wrong'), await get(shared + 1, site, 'bridge:secret')]
      // A wrong password is answered with 407, or the connection is simply dropped.
      check(asked[0] === 407 && asked[1] !== 204 && asked[2] === 204, `with a password, only those who have it get in (${asked.join()})`)
      check((await get(shared, site)) === 204, "this computer's own proxy still asks for none")
      await core.stop()
      const busy = createServer().listen(shared + 1, '127.0.0.1')
      await new Promise((r) => busy.once('listening', r))
      await core.start(server, settings, [])
      check(core.status.state === 'running' && !core.status.lan && core.logs.some((l) => /Sharing with other devices is off for now/.test(l.text)), 'a taken port turns only the sharing off')
      busy.close()
      await core.stop()
      await core.start(server, { ...settings, lanShare: false }, [])
      check(!core.status.lan && (await get(shared + 1, site)) === -1, 'off: nothing listens')
      await core.stop()
    } finally {
      await core.stop()
      own.close()
      child.kill()
    }
  }

  console.log('Switching servers without reconnecting (two local VLESS servers)')
  {
    const uuid = 'b831381d-6324-4d53-ad4f-8cda48b30811'
    const servers = [port + 11, port + 12].map((p, i) => {
      const log = join(dataDir, `server-${i}.log`)
      const file = join(dataDir, `server-${i}.json`)
      writeFileSync(file, JSON.stringify({
        log: { level: 'info', output: log },
        inbounds: [{ type: 'vless', listen: '127.0.0.1', listen_port: p, users: [{ uuid }] }],
        outbounds: [{ type: 'direct' }]
      }))
      const child = spawn(join(root, 'resources', 'core', 'sing-box.exe'), ['run', '-c', file], { windowsHide: true })
      return { child, log, profile: parseLink(`vless://${uuid}@127.0.0.1:${p}?security=none&type=tcp#Local-${i + 1}`) }
    })
    try {
      await new Promise((r) => setTimeout(r, 1500))
      const [a, b] = servers
      const swapPort = port + 13
      await core.start(a.profile, { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: swapPort, logLevel: 'info' }, [], [b.profile])
      const startedAt = core.status.startedAt
      const seen = (s: typeof a) => (existsSync(s.log) ? readFileSync(s.log, 'utf8').match(/example\.com/g)?.length ?? 0 : 0)
      const through = (p: number) =>
        new Promise<void>((resolve) => {
          const req = request({ host: '127.0.0.1', port: p, method: 'GET', path: 'http://example.com/', headers: { Host: 'example.com' }, timeout: 8000 }, (res) => {
            res.resume()
            res.on('end', resolve)
          })
          req.on('error', () => resolve())
          req.on('timeout', () => req.destroy())
          req.end()
        })
      await through(swapPort)
      await new Promise((r) => setTimeout(r, 500))
      const a1 = seen(a)
      check(a1 > 0 && seen(b) === 0, `first server carries the traffic (server 1: ${a1}, server 2: ${seen(b)})`)
      check(core.canSwitchTo(b.profile.id), 'second server is ready in the running config')
      check(await core.switchServer(b.profile), 'switched to the second server')
      await through(swapPort)
      await new Promise((r) => setTimeout(r, 500))
      check(seen(b) > 0 && seen(a) === a1, `after switching, the second server carries it (server 1: ${seen(a)}, server 2: ${seen(b)})`)
      check(core.status.state === 'running' && core.status.startedAt === startedAt && core.status.serverId === b.profile.id, 'no reconnect: same connection, now on server 2')
      check(!(await core.switchServer(fake)), 'a server not in the config asks for a reconnect instead')
      await core.stop()

      // sing-box remembers the last switch in its cache file; connecting again to server 1 must use server 1.
      const before2 = seen(b)
      const a2 = seen(a)
      await core.start(a.profile, { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: swapPort, logLevel: 'info' }, [], [b.profile])
      await through(swapPort)
      await new Promise((r) => setTimeout(r, 500))
      check(seen(a) > a2 && seen(b) === before2, `reconnecting uses the server asked for, not the last one switched to (server 1: +${seen(a) - a2}, server 2: +${seen(b) - before2})`)
      check(core.logs.some((l) => /^Connected in \d+\.\d s \(/.test(l.text)), 'the log says how long connecting took, step by step')
      await core.stop()

      // A server only Xray runs is kept ready too, through one shared xray.exe.
      const xp = port + 14
      const xlog = join(dataDir, 'xray-server.log')
      const xfile = join(dataDir, 'xray-server.json')
      writeFileSync(xfile, JSON.stringify({
        log: { loglevel: 'info', access: xlog },
        inbounds: [{ listen: '127.0.0.1', port: xp, protocol: 'vless', settings: { clients: [{ id: uuid }], decryption: 'none' }, streamSettings: { network: 'xhttp', xhttpSettings: { path: '/x' } } }],
        outbounds: [{ protocol: 'freedom' }]
      }))
      const xchild = spawn(join(root, 'resources', 'xray', 'xray.exe'), ['run', '-c', xfile], { windowsHide: true })
      try {
        await new Promise((r) => setTimeout(r, 1500))
        const xs = parseLink(`vless://${uuid}@127.0.0.1:${xp}?encryption=none&security=none&type=xhttp&path=%2Fx#Local-XHTTP`)
        check(xs.engine === 'xray', 'the xhttp server is run by Xray')
        await core.start(a.profile, { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: swapPort, logLevel: 'info' }, [], [xs])
        const startedX = core.status.startedAt
        check(core.canSwitchTo(xs.id), 'the Xray server is ready in the running config too')
        check(await core.switchServer(xs), 'switched from a sing-box server to the Xray server')
        await through(swapPort)
        await new Promise((r) => setTimeout(r, 800))
        const xseen = existsSync(xlog) ? (readFileSync(xlog, 'utf8').match(/example\.com/g)?.length ?? 0) : 0
        check(xseen > 0 && core.status.startedAt === startedX, `the Xray server carries it, with no reconnect (${xseen} request(s))`)
        await core.stop()
      } finally {
        xchild.kill()
      }
    } finally {
      for (const s of servers) s.child.kill()
    }
  }

  console.log('Xray server (proxy-only mode)')
  const xrayServer = parseLink('vless://b831381d-6324-4d53-ad4f-8cda48b30811@127.0.0.1:9?encryption=none&security=reality&sni=www.microsoft.com&fp=chrome&pbk=dLN2Ibq5VLAB9qG5RveB10JA-pJctpgW7BT7_cfC6Sw&sid=6ba8&type=xhttp&path=%2Fx#Fake-XHTTP')
  check(xrayServer.engine === 'xray', 'xhttp server is assigned to the Xray core')
  const xrayPort = port + 7
  await core.start(xrayServer, { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: xrayPort, logLevel: 'debug' }, [])
  check(core.status.state === 'running', 'connected with Xray behind sing-box')
  check(core.logs.some((l) => /Using Xray core for Fake-XHTTP/.test(l.text)), 'xray.exe started with a local SOCKS port')
  const before = core.logs.length
  await new Promise<void>((resolve) => {
    const req = request({ host: '127.0.0.1', port: xrayPort, method: 'GET', path: 'http://example.com/', headers: { Host: 'example.com' }, timeout: 6000 }, (res) => {
      res.resume()
      resolve()
    })
    req.on('error', () => resolve())
    req.on('timeout', () => req.destroy())
    req.end()
  })
  await new Promise((r) => setTimeout(r, 500))
  check(core.logs.slice(before).some((l) => /outbound\/socks\[proxy\]/.test(l.text)), 'traffic goes sing-box -> SOCKS hop into Xray')
  await core.stop()
  check(core.status.state === 'stopped', 'stopped (xray.exe stopped too)')
  const xr = await core.testLatency([xrayServer, fake], DEFAULT_SETTINGS.testUrl)
  check(xr.get(xrayServer.id) === -1 && xr.get(fake.id) === -1, 'latency test handles Xray and sing-box servers together')

  const errors = core.logs.filter((l) => l.level === 'error' && !/127\.0\.0\.1:9|connection refused|actively refused/i.test(l.text))
  check(!errors.some((l) => /FATAL|deprecated/i.test(l.text)), 'no fatal or deprecation errors in core log')
  const warnings = core.logs.filter((l) => /deprecated/i.test(l.text))
  if (warnings.length) console.log(warnings.map((w) => '    ' + w.text).join('\n'))
}

main()
  .catch((e) => {
    failed++
    console.log('  FAIL', e)
    console.log(core.logs.slice(-20).map((l) => '    ' + l.text).join('\n'))
  })
  .finally(async () => {
    await core.stop().catch(() => undefined)
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
    process.exit(failed ? 1 : 0)
  })
