// The server for Cloudflare (see src/main/cloudworker.ts), run by Cloudflare's own runtime on this computer and
// opened with Bridge's engine; everything on 127.0.0.1, no account:
//   npx tsx scripts/cloudtest.ts <workerd.exe, from the npm package @cloudflare/workerd-windows-64>
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { Core } from '../src/main/core'
import { WORKER } from '../src/main/cloudworker'
import { parseLink } from '../src/main/parser'
import { quickPing, quickSpeed } from '../src/main/speedtest'
import { DEFAULT_SETTINGS } from '../src/main/store'
import { checkSites } from '../src/main/waytest'
import { freePort } from '../src/main/system'

const root = join(__dirname, '..')
const workerd = process.argv[2]
const dataDir = join(root, 'out', 'cloudtest')
rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dataDir, { recursive: true })
const r = (...p: string[]) => join(root, 'resources', ...p)
const core = new Core({ singBox: r('core', 'sing-box.exe'), rulesDir: r('rules'), dataDir, manageSystemProxy: false })
core.on('log', (l: { text: string }) => process.argv.includes('--verbose') && console.log('   ', l.text))
let failed = 0
const say = (ok: boolean, text: string) => (ok || failed++, console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`))

async function main(): Promise<void> {
  const id = randomUUID()
  const at = await freePort()
  // 1.2.3.4 stands for this computer, whose own address Bridge would never send through a server. The second one
  // is led to 127.0.0.9 first, as if Cloudflare refused, and then through the "gateway".
  const at2 = await freePort()
  // A stand-in for nat64.net's DNS server: its "gateway" is ::ffff:, and what it makes of 1.2.3.4 leads here too.
  let asked = 0
  const dns = createServer((s) =>
    s.once('data', (q: Buffer) => {
      asked++
      if (q.readUInt16BE(0) !== q.length - 2) return s.destroy()
      const answer = Buffer.concat([q.subarray(2, 4), Buffer.from([0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0]), q.subarray(14), Buffer.from([0xc0, 12, 0, 28, 0, 1, 0, 0, 0, 60, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 192, 0, 0, 170])])
      s.write(Buffer.from([answer.length >> 8, answer.length & 255]))
      s.write(answer)
    })
  ).listen(0, '127.0.0.1')
  await new Promise((x) => dns.once('listening', x))
  const dnsPort = (dns.address() as { port: number }).port
  const lead = (to: string) => WORKER.replace('yield host\n', `yield host.replace('1.2.3.4', '${to}')\n`).replace('yield ipv6(', "yield ((x) => (ipv6(x) === '[0:0:0:0:0:ffff:102:304]' ? '127.0.0.1' : ipv6(x)))(")
  writeFileSync(join(dataDir, 'worker.js'), lead('127.0.0.1'))
  writeFileSync(join(dataDir, 'refused.js'), lead('127.0.0.9'))
  writeFileSync(
    join(dataDir, 'config.capnp'),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "main", worker = (modules = [(name = "worker", esModule = embed "worker.js")], compatibilityDate = "2026-01-01", bindings = [(name = "ID", text = "${id}"), (name = "DNS64", text = "")])),
    (name = "refused", worker = (modules = [(name = "worker", esModule = embed "refused.js")], compatibilityDate = "2026-01-01", bindings = [(name = "ID", text = "${id}"), (name = "DNS64", text = "127.0.0.1:${dnsPort}")])),
    (name = "internet", network = (allow = ["public", "private"], tlsOptions = (trustBrowserCas = true)))
  ],
  sockets = [(name = "http", address = "127.0.0.1:${at}", http = (), service = "main"), (name = "http2", address = "127.0.0.1:${at2}", http = (), service = "refused")]
);`
  )
  const runtime = spawn(workerd, ['serve', 'config.capnp'], { cwd: dataDir, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] })
  const link = (uuid: string, to: number) => `vless://${uuid}@127.0.0.1:${to}?encryption=none&security=none&type=ws&path=%2F%3Fed%3D2048&tcpOnly=1#cf`
  const open = async (uuid: string, to = at) => {
    const port = await freePort()
    await core.start(parseLink(link(uuid, to)), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, [])
    return port
  }
  try {
    for (let i = 0; i < 50 && !(await fetch(`http://127.0.0.1:${at}/`).then(() => true, () => false)); i++) await new Promise((x) => setTimeout(x, 200))
    const page = await fetch(`http://127.0.0.1:${at}/`)
    say(page.status === 200 && (await page.text()).includes('Hello'), 'a visitor sees an ordinary page')
    const port = await open(id)
    say((await quickPing(port, 15_000)) !== undefined, 'connected through it')
    // Much at once, both ways, byte for byte.
    const body = Buffer.alloc(3_000_000, 'bridge!')
    const echo = createServer((s) => void s.pipe(s)).listen(0, '127.0.0.1')
    await new Promise((x) => echo.once('listening', x))
    const echoPort = (echo.address() as { port: number }).port
    const back = await throughSocks(port, '1.2.3.4', echoPort, body)
    say(back.equals(body), `3 MB there and back arrive whole (${back.length} bytes)`)
    console.log('     speed', await quickSpeed(port), 'sites', (await checkSites(port)).map((s) => `${s.name} ${s.state}`).join(', '))
    await core.stop()
    const second = await open(id, at2)
    say((await throughSocks(second, '1.2.3.4', echoPort, body)).equals(body), 'refused by the address: whole through the gateway')
    const mute = createServer((s) => s.end()).listen(echoPort, '127.0.0.9')
    await new Promise((x) => mute.once('listening', x))
    const small = Buffer.from('hello there')
    say((await throughSocks(second, '1.2.3.4', echoPort, small)).equals(small), 'closed without a word: the same bytes again through the gateway')
    say(asked === 1, `the gateway is asked once and remembered (${asked})`)
    mute.close()
    echo.close()
    await core.stop()
    const wrong = await open(randomUUID()).catch(() => undefined)
    say(wrong === undefined || (await quickPing(wrong, 4000)) === undefined, 'someone without the ID gets nothing')
    await core.stop()
  } finally {
    runtime.kill()
    dns.close()
  }
}

/** Sends `body` through the SOCKS port to an address and gives back as many bytes. */
function throughSocks(port: number, host: string, to: number, body: Buffer): Promise<Buffer> {
  const { connect } = require('node:net') as typeof import('node:net')
  return new Promise((resolve) => {
    const s = connect({ host: '127.0.0.1', port })
    let got = Buffer.alloc(0)
    const parts: Buffer[] = []
    let size = 0
    let step = 0
    const done = () => (clearTimeout(timer), s.destroy(), resolve(Buffer.concat(parts)))
    const timer = setTimeout(done, 30_000)
    s.on('error', done)
    s.on('close', done)
    s.on('connect', () => s.write(Buffer.from([5, 1, 0])))
    s.on('data', (d: Buffer) => {
      if (step === 2) {
        parts.push(d)
        size += d.length
        if (size >= body.length) done()
        return
      }
      got = Buffer.concat([got, d])
      if (step === 0 && got.length >= 2) {
        step = 1
        got = got.subarray(2)
        s.write(Buffer.from([5, 1, 0, 1, ...host.split('.').map(Number), to >> 8, to & 255]))
      }
      if (step === 1 && got.length >= 10) {
        step = 2
        s.write(body)
      }
    })
  })
}

void main()
  .catch((e) => say(false, String(e?.stack ?? e)))
  .finally(async () => {
    await core.stop().catch(() => undefined)
    console.log(failed ? `${failed} failed` : 'All passed')
    process.exit(failed ? 1 : 0)
  })
