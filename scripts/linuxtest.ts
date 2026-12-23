// The built Linux app, tested for real: starts it on a virtual screen, works it through its own
// window, and looks at where this computer's traffic goes. It turns a VPN on, so it is for a
// computer made for that (GitHub's), never one reached over the network.
//
// The "VPN server" is a sing-box here that answers every web page with its own text, so a program's
// page shows which way it went.
//
// Usage: tsx scripts/linuxtest.ts <AppImage or program> <folder for screenshots> [--ways]
// --ways also tries the real free networks, which report but never fail the test.
// EXPECT_REFUSAL=1: the permission for the VPN adapter is not there yet, and is given halfway.
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BridgeApi, CoreStatus } from '../src/shared/types'

const [target, shots] = process.argv.slice(2)
const tryWays = process.argv.includes('--ways')
const root = join(__dirname, '..')
/** Another one for every start: a Bridge that was killed can hold its port a little longer. */
let debugPort = 9333
const SERVER_PORT = 18443
const PAGE_PORT = 18080
const PROXY_PORT = 2080
const ID = 'b831381d-6324-4d53-ad4f-8cda48b30811'
const SITE = 'http://example.com/'
const config = mkdtempSync(join(tmpdir(), 'bridge-test-'))
mkdirSync(shots, { recursive: true })

let failed = 0
const check = (ok: boolean, what: string, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `: ${detail}` : ''}`)
  if (!ok) failed++
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(what: () => boolean | Promise<boolean>, ms = 20_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await wait(250)) if (await what()) return true
  return false
}

/** Runs a program without holding this one up, which also is the page the VPN answers with. */
function sh(cmd: string, args: string[], timeout = 20_000): Promise<string> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { timeout })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('error', (e) => resolve(String(e)))
    p.on('close', () => resolve(out))
  })
}

const CURL = '/usr/bin/curl'
const PYTHON = process.platform === 'linux' ? execFileSync('readlink', ['-f', '/usr/bin/python3'], { encoding: 'utf8' }).trim() : ''
const way = (page: string) => (page.includes('through the VPN') ? 'vpn' : page.includes('Example Domain') ? 'direct' : `nothing (${page.trim().slice(0, 120)})`)
const viaCurl = async (...args: string[]) => way(await sh(CURL, ['-sS', '-4', '-m', '12', ...args, SITE]))
const viaPython = async () => way(await sh(PYTHON, ['-c', `import urllib.request as u; print(u.urlopen('${SITE}', timeout=12).read().decode())`]))
const address = async () => (await sh('getent', ['ahostsv4', 'example.com'])).split(/\s/)[0]
const rules = async () => `${await sh('ip', ['rule'])}${await sh('ip', ['-6', 'rule'])}`
const adapterUp = () => existsSync('/sys/class/net/Bridge')
/** Bridge's engines that run now, as "pid command". By command line: which program a process with extra rights runs can't be read. */
const engines = async () =>
  (await sh('ps', ['-ww', '-eo', 'pid=,args='])).split('\n').map((l) => l.trim()).filter((l) => /\/resources\/(core|xray|aether|tor|fox|free|hello|tun|ownways|lantern|proton)\/|\/local\/lib\/bridge\/|lyrebird/.test(l) && !l.includes(root))
const singBox = async () => Number((await engines()).find((l) => /^\d+ \S*\/sing-box run/.test(l))?.split(' ')[0])
const disk = async (when: string) => console.log(`    disk ${when}: ${(await sh('df', ['-h', '--output=used,avail', '/'])).split('\n')[1]?.trim()}`)

const started: App[] = []

class App {
  private socket!: WebSocket
  private next = 1
  private waiting = new Map<number, (r: { result?: any; error?: { message: string } }) => void>()
  readonly process: ChildProcess
  private readonly port = debugPort++
  ended = false
  private said = ''

  constructor(env: NodeJS.ProcessEnv = {}) {
    this.process = spawn(target, [`--remote-debugging-port=${this.port}`], { env: { ...process.env, XDG_CONFIG_HOME: config, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const s of [this.process.stdout!, this.process.stderr!]) s.on('data', (d) => (this.said = (this.said + d).slice(-4000)))
    this.process.on('exit', () => (this.ended = true))
    started.push(this)
  }

  async open(): Promise<void> {
    let page: { webSocketDebuggerUrl: string } | undefined
    const found = await until(async () => {
      const list = (await fetch(`http://127.0.0.1:${this.port}/json`).then((r) => r.json(), () => [])) as { type: string; webSocketDebuggerUrl: string }[]
      return !!(page = list.find((t) => t.type === 'page'))
    }, 60_000)
    if (!found) {
      console.log(this.said, this.ended ? '(ended)' : '(still running)')
      throw new Error('The window did not open')
    }
    this.socket = new WebSocket(page!.webSocketDebuggerUrl)
    this.socket.onmessage = (m) => {
      const msg = JSON.parse(String(m.data))
      this.waiting.get(msg.id)?.(msg)
      this.waiting.delete(msg.id)
    }
    await new Promise((resolve, reject) => ((this.socket.onopen = resolve), (this.socket.onerror = reject)))
    await until(() => this.run<boolean>('!!document.querySelector("aside")'))
    await wait(1500)
  }

  private call(method: string, params: object): Promise<any> {
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.waiting.set(id, (r) => (r.error ? reject(new Error(r.error.message)) : resolve(r.result)))
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async run<T>(expression: string): Promise<T> {
    const r = await this.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value as T
  }

  /** Calls the app the way its window does. */
  api<K extends keyof BridgeApi>(name: K, ...args: unknown[]): Promise<any> {
    return this.run(`window.bridge.${name}(${args.map((a) => JSON.stringify(a)).join(',')})`)
  }

  status(): Promise<CoreStatus> {
    return this.api('getStatus')
  }

  /** Closes the window as a click on its X does. The answer is lost when that ends Bridge. */
  close(): void {
    void this.run('window.close()').catch(() => undefined)
  }

  async shot(name: string): Promise<void> {
    const { data } = await this.call('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shots, `${name}.png`), Buffer.from(data, 'base64'))
  }

  /** Opens a page of the window by its place in the side bar. */
  async page(index: number, name: string): Promise<void> {
    // A notice about Bridge's channel can lie over the page.
    await this.run(`[...document.querySelectorAll('[role=dialog] button')].find((b) => /Not now|فعلاً نه/.test(b.textContent))?.click()`)
    await this.run(`document.querySelectorAll('aside nav button')[${index}]?.click()`)
    await wait(900)
    await this.shot(name)
  }

  async logs(lines = 60): Promise<string> {
    return ((await this.api('getLogs')) as { text: string }[]).slice(-lines).map((l) => `    ${l.text}`).join('\n')
  }
}

async function connected(app: App, what: string): Promise<boolean> {
  const error = await app.api('connect').then(() => '', (e: Error) => e.message)
  const s = await app.status()
  check(s.state === 'running', what, error || s.error || s.state)
  if (s.state !== 'running') console.log(await app.logs())
  return s.state === 'running'
}

async function clean(what: string): Promise<void> {
  await disk(what)
  const gone = await until(async () => !adapterUp() && !(await rules()).includes('2022') && !(await engines()).length, 12_000)
  check(gone, `${what}: no adapter, routing rule or program is left`, `${adapterUp() ? 'adapter ' : ''}${(await rules()).includes('2022') ? 'rules ' : ''}${(await engines()).join(' ')}`)
  const ip = await address()
  check(!!ip && !ip.startsWith('198.18.'), `${what}: names resolve as before`, ip)
  const now = await viaCurl()
  check(now === 'direct', `${what}: the internet works as before`, now)
}

/** Only the real network counts as moving: not the VPN's own adapter, nor a container's that starts. */
async function networkMoves(app: App, card: string): Promise<void> {
  const moves = async () => (await app.logs(2000)).match(/moved to another network|back on a network/g)?.length ?? 0
  const sudo = (...args: string[]) => execFileSync('sudo', args)
  const own = await moves()
  check(own === 0, 'turning the VPN on is no move to another network', String(own))
  sudo('ip', 'link', 'add', 'br-test0', 'type', 'dummy')
  sudo('ip', 'addr', 'add', '172.30.9.1/24', 'dev', 'br-test0')
  sudo('ip', 'link', 'set', 'br-test0', 'up')
  await wait(7000)
  const container = await moves()
  sudo('ip', 'link', 'del', 'br-test0')
  check(container === 0, "nor is a container's network that starts", String(container))
  sudo('ip', 'addr', 'add', '10.77.9.2/24', 'dev', card)
  const seen = await until(async () => (await moves()) > 0, 8000)
  sudo('ip', 'addr', 'del', '10.77.9.2/24', 'dev', card)
  check(seen, 'a new address on the real adapter is')
}

async function adapterTests(app: App): Promise<void> {
  console.log('\nFull VPN')
  await app.api('updateSettings', { mode: 'tun' })
  if (!(await connected(app, 'connects'))) return
  const status = await sh('grep', ['-E', '^(Uid|CapEff)', `/proc/${await singBox()}/status`])
  check(new RegExp(`Uid:\\s+${process.getuid!()}\\b`).test(status) && status.includes('0000000000003000'), 'sing-box runs as the user, with the network rights only', status.replace(/\s+/g, ' '))
  const first = await viaCurl()
  check(first === 'vpn', 'a program goes through the VPN', first)
  const second = await viaPython()
  check(second === 'vpn', 'and another one', second)
  const ip = await address()
  check(ip.startsWith('198.18.'), "the system's names come from Bridge", `${ip} ${await sh('resolvectl', ['status', 'Bridge'])}`)
  const card = (await sh('sh', ['-c', "ip -4 route show default | sed -n 's/.* dev \\([^ ]*\\).*/\\1/p' | head -1"])).trim()
  const network = await sh(join(root, 'resources/hello/bridge-hello'), ['network'])
  check(network.includes(`"${card}"`), 'the hidden-name helper finds the real network', network)
  await app.api('saveAppRule', { id: 'py', name: 'Python', path: PYTHON, action: 'direct', enabled: true })
  await wait(1500)
  const now = [await viaCurl(), await viaPython()]
  check(now.join() === 'vpn,direct', 'a program set to Direct leaves the VPN at once, the others stay', now.join())
  await wait(2000)
  await app.page(0, 'connected')
  await app.page(4, 'logs')
  await networkMoves(app, card)
  await app.api('disconnect')
  await clean('after disconnecting')

  console.log('\nPer-App')
  await app.api('updateSettings', { mode: 'per-app' })
  await app.api('removeAppRule', 'py')
  await app.api('saveAppRule', { id: 'curl', name: 'curl', path: CURL, action: 'proxy', enabled: true })
  if (await connected(app, 'connects')) {
    const both = [await viaCurl(), await viaPython()]
    check(both.join() === 'vpn,direct', 'only the chosen program goes through the VPN', both.join())
    await app.api('saveAppRule', { id: 'curl', name: 'curl', path: CURL, action: 'block', enabled: true })
    await wait(1500)
    const blocked = await viaCurl()
    check(blocked.startsWith('nothing'), 'a blocked program gets nothing', blocked)
    await app.api('setVpnSites', ['example.com'])
    await wait(2500)
    const site = await viaPython()
    check(site === 'vpn', 'a site on the VPN goes through it from every program', site)
    await app.api('setVpnSites', [])
    await app.api('disconnect')
    await clean('after disconnecting')
  }

  console.log('\nWhen something is killed')
  await app.api('removeAppRule', 'curl')
  await app.api('updateSettings', { mode: 'tun' })
  if (await connected(app, 'connects')) {
    process.kill(await singBox(), 'SIGKILL')
    check(await until(async () => (await app.status()).state === 'stopped'), 'Bridge notices that sing-box is gone')
    await clean('after sing-box was killed')
  }
  if (await connected(app, 'connects again')) {
    spawnSync('pkill', ['-9', '-x', 'bridge-vpn'])
    await until(() => app.ended, 5000)
    await clean('after Bridge was killed')
  }
}

/** Bridge starts after a crash that left the proxy on, and the user connects while a slow desktop is still putting it back. */
async function connectDuringCleanup(env: NodeJS.ProcessEnv, read: () => Promise<string>, before: string): Promise<void> {
  const crashed = new App(env)
  await crashed.open()
  if (!(await connected(crashed, 'connects, then crashes'))) return
  spawnSync('pkill', ['-9', '-x', 'bridge-vpn'])
  await until(() => crashed.ended, 5000)
  const slow = join(config, 'slow')
  mkdirSync(join(config, 'bin'), { recursive: true })
  writeFileSync(slow, '')
  writeFileSync(join(config, 'bin', 'gsettings'), `#!/bin/sh\n[ -e '${slow}' ] && sleep 2\nexec /usr/bin/gsettings "$@"\n`, { mode: 0o755 })
  const app = new App({ ...env, PATH: `${join(config, 'bin')}:${process.env.PATH}` })
  await app.open()
  const left = join(config, 'Bridge', 'proxy-before.json')
  const asked = app.api('connect').then(() => '', (e: Error) => e.message)
  await wait(500)
  check(existsSync(left) && (await app.status()).state !== 'running', 'the window is there while the crash is still being cleaned up, and connecting waits for it')
  rmSync(slow)
  const error = await asked
  const on = await read()
  check(!error && (await app.status()).state === 'running' && on.includes("'manual'") && on.includes(String(PROXY_PORT)), 'the cleanup does not undo the new connection', error || on)
  await app.api('disconnect')
  const off = await read()
  check(off === before && !existsSync(left), 'and disconnecting still brings back what was there before the crash', off)
  app.close()
  await until(() => app.ended, 10_000)
}

/** Both desktops' settings are changed by the same programs the app calls, so they need no desktop running. */
async function systemProxy(): Promise<void> {
  process.env.XDG_CONFIG_HOME = config
  // The settings service is started by the session, which has to mean the same folder.
  await sh('dbus-update-activation-environment', [`XDG_CONFIG_HOME=${config}`])
  const desktops: [string, NodeJS.ProcessEnv, () => Promise<string>][] = [
    ['GNOME', { XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, async () => `${await sh('gsettings', ['get', 'org.gnome.system.proxy', 'mode'])}${await sh('gsettings', ['get', 'org.gnome.system.proxy.http', 'port'])}`],
    ['KDE', { XDG_CURRENT_DESKTOP: 'KDE', KDE_SESSION_VERSION: '5' }, () => sh('sh', ['-c', `cat ${config}/kioslaverc 2>/dev/null || true`])]
  ]
  for (const [name, env, read] of desktops) {
    console.log(`\nSystem Proxy on ${name}`)
    await disk('before')
    const app = new App(env)
    await app.open()
    const before = await read()
    check(!(await engines()).length, 'nothing an earlier Bridge started is left', (await engines()).join(' '))
    check((await app.api('systemProxySupported')) === true, 'it is offered')
    await app.api('updateSettings', { mode: 'system-proxy' })
    if (await connected(app, 'connects')) {
      const on = await read()
      check(on !== before && on.includes(String(PROXY_PORT)), 'the desktop points at Bridge', on)
      const page = way(await sh(CURL, ['-sS', '-m', '12', '-x', `http://127.0.0.1:${PROXY_PORT}`, SITE]))
      check(page === 'vpn', 'the proxy leads into the VPN', page)
      const script = join(config, 'Bridge', 'clear-proxy.sh')
      check(existsSync(script) && existsSync(join(config, 'autostart', 'bridge-clear-proxy.desktop')), 'it would be put back at the next sign-in')
      if (name === 'GNOME') {
        // As if the computer had lost power: only the script is left to put it back.
        spawnSync('pkill', ['-9', '-x', 'bridge-vpn'])
        await until(() => app.ended, 5000)
        await sh('sh', [script])
        const off = await read()
        check(off === before && !existsSync(script), 'the sign-in script puts it back and removes itself', off)
        await connectDuringCleanup(env, read, before)
        continue
      }
      await app.api('disconnect')
      const off = await read()
      check(!off.includes(String(PROXY_PORT)), 'disconnecting puts it back', off)
    }
    app.close()
    check(await until(() => app.ended, 10_000), 'without a tray, closing the window ends Bridge')
  }
}

async function freeNetworks(app: App): Promise<void> {
  console.log("\nThe free networks (for the record; GitHub's network decides much of this)")
  await app.api('updateSettings', { mode: 'proxy-only' })
  const ways: [string, () => Promise<unknown>][] = [
    ['Free WARP', () => app.api('addWarpServer')],
    ['Psiphon', () => app.api('useFreeWay', 'psiphon', '', 'none')],
    ['Opera', () => app.api('useFreeWay', 'opera', '', 'none')],
    ['VeePN', () => app.api('useFreeWay', 'veepn', '', 'none')],
    ['VPN Gate', () => app.api('useFreeWay', 'vpngate', '', 'none')],
    ['Tor', () => app.api('useFreeWay', 'tor', '', 'none')],
    ['Psiphon inside WARP', () => app.api('useAdvanced', [{ kind: 'warp' }, { kind: 'psiphon' }])]
  ]
  for (const [name, pick] of ways) {
    const began = Date.now()
    let result: string
    try {
      await pick()
      await Promise.race([app.api('connect'), wait(150_000).then(() => Promise.reject(new Error('no connection in 150 s')))])
      const s = await app.status()
      const trace = () => sh(CURL, ['-sS', '-m', '40', '-x', `socks5h://127.0.0.1:${PROXY_PORT}`, 'https://www.cloudflare.com/cdn-cgi/trace'], 45_000)
      result = s.state === 'running' ? ((await trace()).match(/^loc=\w+|^warp=\w+|curl:.*/gm)?.join(' ') ?? 'no answer') : `not connected: ${s.error}`
    } catch (e) {
      result = e instanceof Error ? e.message.split('\n')[0] : String(e)
    }
    const ok = /loc=/.test(result)
    console.log(`  ${ok ? 'ok  ' : 'note'} ${name}: ${result} (${Math.round((Date.now() - began) / 1000)} s)`)
    if (!ok) console.log(await app.logs(12))
    await app.api('disconnect')
    check(await until(async () => !(await engines()).some((p) => !p.includes('/fox/')), 8000), `${name}: its programs end with it`, (await engines()).join(' '))
  }
  const firefox = await app.api('firefoxInfo').then(() => 'answers', (e: Error) => e.message)
  check(firefox === 'answers', "Firefox VPN's program runs", firefox)
}

async function main() {
  const page = createServer((_q, r) => r.end('through the VPN')).listen(PAGE_PORT, '127.0.0.1')
  const serverConfig = join(config, 'server.json')
  writeFileSync(
    serverConfig,
    JSON.stringify({
      log: { level: 'error' },
      inbounds: [{ type: 'vless', listen: '127.0.0.1', listen_port: SERVER_PORT, users: [{ uuid: ID }] }],
      outbounds: [{ type: 'direct', tag: 'direct' }],
      route: { rules: [{ port: 80, action: 'route', outbound: 'direct', override_address: '127.0.0.1', override_port: PAGE_PORT }, { action: 'reject' }] }
    })
  )
  const server = spawn(join(root, 'resources/core/sing-box'), ['run', '-c', serverConfig], { stdio: 'inherit' })
  const before = await viaCurl()
  if (before !== 'direct') throw new Error(`This computer can't open ${SITE}: ${before}`)

  console.log(`\nThe window (${target})`)
  let app = new App()
  await app.open()
  check((await app.api('getState')).settings.tunStack === 'gvisor', 'starts with the settings for Linux')
  await app.api('importText', `vless://${ID}@127.0.0.1:${SERVER_PORT}?security=none&type=tcp#Test`)
  await app.api('updateSettings', { autoPing: false, showInDiscord: false, mode: 'tun' })
  await wait(800)
  await app.page(0, 'dashboard')
  await app.page(1, 'servers')
  await app.page(2, 'apps')
  await app.page(5, 'settings')
  const apps = (await app.api('listProcesses')) as { name: string; path: string; icon?: string }[]
  console.log(`    apps: ${apps.map((a) => `${a.name}${a.icon ? '*' : ''}`).join(', ').slice(0, 600)}`)
  const chrome = apps.find((a) => a.path === '/opt/google/chrome/chrome')
  check(!existsSync('/opt/google/chrome/chrome') || (chrome?.name === 'Google Chrome' && !!chrome.icon), 'an installed app is offered by its real program, name and icon', JSON.stringify(chrome)?.slice(0, 200))
  await app.api('updateSettings', { language: 'fa' })
  await app.page(0, 'dashboard-fa')
  await app.page(2, 'apps-fa')
  await app.api('updateSettings', { language: 'en' })

  if (process.env.EXPECT_REFUSAL) {
    console.log('\nWithout the permission')
    const error = await app.api('connect').then(() => '', (e: Error) => e.message)
    check(/password window|Permission was not given/.test(error), 'it says why it did not connect', error)
    // From here on this computer answers yes, as its user would.
    const rule = `polkit.addRule(function (a, s) { if (s.user == "${process.env.USER}") return polkit.Result.YES; });`
    execFileSync('sudo', ['sh', '-c', 'mkdir -p /etc/polkit-1/rules.d && printf "%s\\n" "$1" > /etc/polkit-1/rules.d/00-test.rules && chmod 644 /etc/polkit-1/rules.d/00-test.rules', 'sh', rule])
    await wait(2000)
    const given = await app.api('relaunchAsAdmin').then(() => '', (e: Error) => e.message)
    check(!given && (await app.api('isAdmin')) === true, 'after the permission it may', given)
  }
  await adapterTests(app)
  if (!app.ended) app.close()
  await until(() => app.ended, 10_000)

  await systemProxy()

  if (tryWays) {
    app = new App()
    await app.open()
    await freeNetworks(app)
    app.close()
    check(await until(async () => app.ended && !(await engines()).length, 15_000), 'nothing runs on after Bridge has ended', (await engines()).join(' '))
  }
  server.kill()
  page.close()
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
  process.exit(failed ? 1 : 0)
}

main().catch(async (e) => {
  console.error(e)
  for (const a of started) if (!a.ended) a.process.kill()
  await wait(3000)
  process.exit(1)
})
