// Proton VPN with the user's own Proton account (the free plan is enough), through Bridge's own
// bridge-proton.exe (native/proton, the same source as the Android app's libproton.so): it signs in,
// keeps the session and this computer's WireGuard key in Bridge's data folder, and opens Proton's
// WireGuard servers as a local SOCKS5 port, like the other free ways. Bridge never keeps the password:
// it goes to the program once, on its input, and only the session stays.
//
// Proton's site is filtered in Iran, so signing in, the server list and this computer's key are asked
// for through another of Bridge's ways (see protonRoute in core.ts); WireGuard itself goes straight,
// since Proton's servers often answer where its site doesn't. Where WireGuard is blocked, it goes through
// a relay whose local SOCKS carries UDP (WARP, Firefox VPN where it can, the user's own configs): the
// program's --relay sends WireGuard (and the API) through SOCKS5 UDP ASSOCIATE, and fails at once with
// "<relay> can't carry WireGuard's UDP" when that relay can't. Proton VPN never carries another way.
// Not made, sponsored or endorsed by Proton AG.
import { type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProtonInfo, ProtonStep } from '../shared/types'
import type { FreePlace, Opened, OpenOptions } from './ways'
import { spawnEngine } from './platform'
import { quickPing } from './speedtest'
import { freePort } from './system'

/** Every line meant for Bridge starts with this. */
const LINE = 'BRIDGE-PROTON '
/** How long connecting gets: up to three servers on several ports each, and Proton's API through a way in first. */
const PROTON_READY_MS = 130_000
/** Through a relay: up to three servers on two ports each, 15 s per handshake, and the API through the relay. */
const PROTON_RELAY_READY_MS = 150_000
/** A sign-in that hasn't ended by then is stopped, so nothing waits forever. */
const LOGIN_LIMIT_MS = 10 * 60_000
/** Telling Proton to end a session after signing out is only a courtesy; it gets this long. */
const SIGN_OUT_MS = 90_000

/** Bridge's own codes for a failed sign-in, next to Proton's (8002, 2028, ...). */
export const PROTON_UNREACHABLE = -1
export const PROTON_TIMED_OUT = -2

/** Proton's own check that a person is signing in: its token and the kind of check. */
export interface ProtonCheckAnswer {
  token: string
  type: string
}

/**
 * A tunnel only for Proton's API, where the API is blocked: `halt` says when to give up, `onVia` names the
 * way being tried. Undefined when none opened, and Proton is then asked straight.
 */
export type ProtonRoute = (halt: () => boolean, onVia?: (name: string) => void, skip?: Set<string>, only?: string) => Promise<(Opened & { via?: string }) | undefined>

/** Whether the program's answer means Proton's API couldn't be reached at all. */
const unreachable = (why: string) => why.includes("didn't answer")
/** The way in opened, but Proton's site was cut on it (EOF, reset, timeout): another way may still reach it. */
const cut = (why: string) => /didn't answer|EOF|reset|timeout|timed out|refused|handshake/i.test(why)

/** Hands over a program's lines, whichever stream they come on. */
function readLines(child: ChildProcess, onLine: (line: string) => void): void {
  for (const stream of [child.stdout, child.stderr]) {
    let rest = ''
    stream?.setEncoding('utf8')
    stream?.on('data', (chunk: string) => {
      const lines = (rest + chunk).split(/\r?\n/)
      rest = lines.pop() ?? ''
      for (const l of lines) if (l.trim()) onLine(l.trim())
    })
  }
}

interface Login {
  cancelled: boolean
  child?: ChildProcess
  route?: Opened & { via?: string }
  write?: (line: string) => void
  /** Ends Proton's check window, if it is open. */
  abort: AbortController
}

type Failed = Extract<ProtonStep, { state: 'failed' }>

export class ProtonVpn {
  private step: ProtonStep = { state: 'idle' }
  private login?: Login
  /** Told whenever who is signed in, or where signing in stands, changes. */
  onChange?: (info: ProtonInfo) => void
  /**
   * Shows Proton's check in a window of its own (see protoncheck.ts), through the same way in as the sign-in
   * (`proxyPort`), since its token only counts from the address that asked. Undefined when it was closed.
   */
  showCheck?: (url: string, proxyPort: number | undefined, signal: AbortSignal) => Promise<ProtonCheckAnswer | undefined>

  constructor(
    private readonly exe: string | undefined,
    /** The program's --data folder: session.json, key.json and servers.json are its own files. */
    private readonly dir: string,
    private readonly log: (text: string, level?: 'info' | 'warn' | 'error') => void,
    private readonly route: ProtonRoute,
    /** Told of the connection's program, so a disconnect ends it. */
    private readonly track: (child: ChildProcess) => void,
    private readonly kill: (child?: ChildProcess) => Promise<void>
  ) {}

  get installed(): boolean {
    return !!this.exe && existsSync(this.exe)
  }

  private file(name: string): string {
    return join(this.dir, name)
  }

  /** The account signed in, or undefined. */
  get user(): string | undefined {
    if (!existsSync(this.file('session.json'))) return undefined
    try {
      return readFileSync(this.file('bridge-user.txt'), 'utf8').trim() || undefined
    } catch {
      return undefined
    }
  }

  info(): ProtonInfo {
    return { installed: this.installed, user: this.user, step: this.step }
  }

  private set(step: ProtonStep): void {
    this.step = step
    this.onChange?.(this.info())
  }

  private start(args: string[], data = this.dir): ChildProcess {
    if (!this.installed) throw new Error('Proton VPN (bridge-proton.exe) is missing; reinstall Bridge')
    mkdirSync(data, { recursive: true })
    const child = spawnEngine(this.exe!, [...args, '--data', data], { cwd: data })
    // Writing to a program that has just ended must not bring Bridge down.
    child.stdin?.on('error', () => undefined)
    child.on('error', (e) => this.log(`bridge-proton.exe: ${e.message}`, 'error'))
    return child
  }

  private static proxyArgs(route?: Opened): string[] {
    return route ? ['--api-proxy', `127.0.0.1:${route.port}`] : []
  }

  // ---------- the countries ----------

  /** The countries this account can use, as the program reported them last. */
  knownPlaces(): FreePlace[] {
    try {
      return (JSON.parse(readFileSync(this.file('places.json'), 'utf8')) as FreePlace[]).filter((p) => /^[A-Z]{2}$/.test(p.code))
    } catch {
      return []
    }
  }

  private savePlaces(text: string): void {
    try {
      const places = (JSON.parse(text) as { code?: string; country?: string; name?: string }[])
        .map((p) => String(p.code ?? '').toUpperCase())
        .filter((code) => /^[A-Z]{2}$/.test(code))
        .map((code): FreePlace => ({ code, country: code, name: code }))
      if (places.length) writeFileSync(this.file('places.json'), JSON.stringify(places))
    } catch {
      // A line cut short: the next sign-in or connection reports them again.
    }
  }

  private findingPlaces?: Promise<FreePlace[]>

  /** Asks Proton for the countries, through a way in, when none are known yet. Empty when signed out. */
  findPlaces(): Promise<FreePlace[]> {
    const known = this.knownPlaces()
    if (known.length || !this.user || !this.installed) return Promise.resolve(known)
    this.findingPlaces ??= (async () => {
      const route = await this.route(() => false)
      try {
        const child = this.start(['places', ...ProtonVpn.proxyArgs(route)])
        readLines(child, (line) => {
          if (line.startsWith(`${LINE}PLACES `)) this.savePlaces(line.slice(LINE.length + 7))
          else if (line.startsWith(`${LINE}ERROR `)) this.log(`Proton VPN: no countries (${line.slice(LINE.length + 6)})`, 'warn')
        })
        await new Promise<void>((resolve) => child.once('close', () => resolve()))
      } finally {
        await route?.stop()
      }
      return this.knownPlaces()
    })().finally(() => (this.findingPlaces = undefined))
    return this.findingPlaces
  }

  // ---------- signing in ----------

  /**
   * Whether connecting needs Proton's API: not while this computer's key is good for over an hour and the
   * server list from last time is kept.
   */
  private needsApi(): boolean {
    try {
      if (!existsSync(this.file('servers.json'))) return true
      const expires = Number((JSON.parse(readFileSync(this.file('key.json'), 'utf8')) as { Expires?: number }).Expires ?? 0)
      return expires * 1000 < Date.now() + 3_600_000
    } catch {
      return true
    }
  }

  /** Starts signing in; where it stands arrives through onChange. */
  signIn(user: string, password: string, via = 'auto'): void {
    user = user.trim()
    if (!user || !password) throw new Error('The e-mail and the password are both needed')
    if (this.login || (this.step.state !== 'idle' && this.step.state !== 'failed')) return
    if (!this.installed) throw new Error('Proton VPN (bridge-proton.exe) is missing; reinstall Bridge')
    const login: Login = { cancelled: false, abort: new AbortController() }
    this.login = login
    const alive = () => this.login === login && !login.cancelled
    const update = (step: ProtonStep) => alive() && this.set(step)
    // A watchdog: a sign-in still going after the limit is stopped and reported.
    const watchdog = setTimeout(() => {
      if (!alive()) return
      this.log(`Proton VPN sign-in: stopped after ${LOGIN_LIMIT_MS / 60_000} minutes`, 'warn')
      this.cancel()
      this.set({ state: 'failed', why: 'Signing in took too long', code: PROTON_TIMED_OUT })
    }, LOGIN_LIMIT_MS)
    void (async () => {
      try {
        // Proton's site is filtered in Iran: it is reached through another of Bridge's ways first, and
        // straight only when none of them opens.
        // A way that opens but whose line to Proton is cut (EOF) is dropped, and the next one is tried.
        const skip = new Set<string>()
        for (let round = 0; ; round++) {
          update({ state: 'routing' })
          // Chosen by the user: straight, or only the one way they picked (Proton is asked straight if it doesn't open).
          login.route = via === 'direct' ? undefined : await this.route(() => !alive(), (name) => update({ state: 'routing', via: name }), skip, via === 'auto' ? undefined : via)
          if (via === 'direct') this.log('Proton VPN sign-in: straight to Proton, as chosen')
          if (!alive()) return
          update({ state: 'working' })
          const failed = await this.attempt(login, user, password, update)
          // "Too many tries" (2028) is often about the address: once, it is asked again through another way.
          // Not when Proton has locked the account itself ("unusual activity"): each new try from another address keeps the lock on.
          const limited = failed?.code === 2028 && round < 1 && !/unusual activity|limited access/i.test(failed.why)
          if (failed && login.route?.via && (cut(failed.why) || limited) && round < 2 && alive()) {
            this.log(`Proton VPN sign-in: through ${login.route.via}: ${failed.why}; trying another way`, 'warn')
            skip.add(login.route.via)
            const r = login.route
            login.route = undefined
            await r.stop().catch(() => undefined)
            continue
          }
          if (alive()) this.set(failed ?? { state: 'idle' })
          break
        }
      } catch (e) {
        if (alive()) this.set({ state: 'failed', why: e instanceof Error ? e.message : String(e) })
      } finally {
        clearTimeout(watchdog)
        // Whatever the end (signed in, failed or cancelled), the way in and the program go.
        await this.close(login)
        if (this.login === login) this.login = undefined
      }
    })()
  }

  /** One run of the sign-in; undefined when it worked, else why not. */
  private attempt(login: Login, user: string, password: string, update: (step: ProtonStep) => void): Promise<Failed | undefined> {
    return new Promise((resolve) => {
      let child: ChildProcess
      try {
        child = this.start(['login', ...ProtonVpn.proxyArgs(login.route)])
      } catch (e) {
        return resolve({ state: 'failed', why: e instanceof Error ? e.message : String(e) })
      }
      login.child = child
      login.write = (line) => {
        if (child.exitCode === null && child.stdin?.writable) child.stdin.write(`${line}\n`, 'utf8')
      }
      login.write(user)
      login.write(password)
      let last = ''
      let result: string | undefined = "Proton's sign-in stopped"
      readLines(child, (line) => {
        if (!line.startsWith(LINE)) {
          last = line.slice(0, 200)
          return
        }
        const t = line.slice(LINE.length)
        if (t === 'CODE') update({ state: 'code' })
        else if (t.startsWith('CODE ')) update({ state: 'code', again: true })
        else if (t.startsWith('CHECK ')) void this.check(login, t.slice(6), update)
        // The countries come during the sign-in, through the same way in, so no second way is opened for them.
        else if (t.startsWith('PLACES ')) this.savePlaces(t.slice(7))
        else if (t.startsWith('OK ')) {
          result = undefined
          let who = user
          try {
            who = String((JSON.parse(t.slice(3)) as { user?: string }).user ?? '') || user
          } catch {
            // The name typed is the same account.
          }
          writeFileSync(this.file('bridge-user.txt'), who)
        } else if (t.startsWith('ERROR ')) result = t.slice(6)
      })
      child.once('error', (e) => (result = e.message))
      child.once('close', () => {
        this.log(`Proton VPN sign-in: ${result ?? 'signed in'}`, result ? 'warn' : 'info')
        if (result === undefined) return resolve(undefined)
        if (result === "Proton's sign-in stopped" && last) return resolve({ state: 'failed', why: last })
        // "8002 the e-mail or the password is wrong": Proton's number first, when it gave one.
        const coded = result.match(/^(\d{3,6}) (.*)$/)
        const text = coded ? coded[2] : result
        if (!login.route && unreachable(text)) return resolve({ state: 'failed', why: "Proton's site doesn't answer on this network, and none of Bridge's ways reached it", code: PROTON_UNREACHABLE })
        resolve({ state: 'failed', why: text, code: coded ? Number(coded[1]) : undefined })
      })
    })
  }

  /** Proton wants to see a person: its check in a window, then its answer goes to the program. */
  private async check(login: Login, url: string, update: (step: ProtonStep) => void): Promise<void> {
    if (!/^https:\/\/verify\.proton\.me\//.test(url)) {
      this.log("Proton VPN sign-in: Proton's check came with an address Bridge doesn't open", 'warn')
      return this.cancel()
    }
    update({ state: 'check' })
    const answer = await this.showCheck?.(url, login.route?.port, login.abort.signal).catch((e: Error) => {
      this.log(`Proton VPN sign-in: the check window failed (${e.message})`, 'warn')
      return undefined
    })
    if (login.cancelled || this.login !== login) return
    if (!answer) return this.cancel()
    update({ state: 'working' })
    login.write?.(`${answer.token} ${answer.type}`)
  }

  /** The code from the authenticator app, or a recovery code. */
  code(code: string): void {
    const login = this.login
    if (!login || this.step.state !== 'code') return
    this.set({ state: 'working' })
    login.write?.(code.trim())
  }

  /** Stops the program, the check window and the way in, once. */
  private async close(login: Login): Promise<void> {
    login.abort.abort()
    const child = login.child
    login.child = undefined
    if (child && child.exitCode === null) await this.kill(child)
    const route = login.route
    login.route = undefined
    await route?.stop().catch(() => undefined)
  }

  cancel(): void {
    const login = this.login
    this.login = undefined
    if (login) {
      login.cancelled = true
      void this.close(login)
    }
    this.set({ state: 'idle' })
  }

  /**
   * Signs out at once on this computer: the session moves to a folder of its own, so the page shows
   * signed-out right away and a new sign-in can't be wiped by this one. Telling Proton to end the
   * session then runs in the background, through a way in, with a short limit; if it fails, the
   * session just expires on Proton's side.
   */
  signOut(): void {
    this.cancel()
    const out = this.file(`signing-out-${Date.now()}`)
    const session = this.file('session.json')
    let moved = false
    try {
      if (existsSync(session)) {
        mkdirSync(out, { recursive: true })
        renameSync(session, join(out, 'session.json'))
        moved = true
      }
    } catch {
      // Removed below all the same.
    }
    for (const name of ['session.json', 'key.json', 'servers.json', 'bridge-user.txt', 'places.json']) rmSync(this.file(name), { force: true })
    this.set({ state: 'idle' })
    if (!moved) {
      rmSync(out, { recursive: true, force: true })
      return
    }
    const until = Date.now() + SIGN_OUT_MS
    void (async () => {
      let route: Opened | undefined
      let child: ChildProcess | undefined
      try {
        route = await this.route(() => Date.now() > until)
        child = this.start(['logout', ...ProtonVpn.proxyArgs(route)], out)
        child.stdout?.resume()
        child.stderr?.resume()
        while (Date.now() < until && child.exitCode === null) await new Promise((r) => setTimeout(r, 250))
      } catch {
        // Ending the session on Proton's side is only a courtesy; this computer is signed out already.
      } finally {
        if (child && child.exitCode === null) await this.kill(child)
        await route?.stop().catch(() => undefined)
        rmSync(out, { recursive: true, force: true })
      }
    })()
  }

  // ---------- connecting ----------

  /**
   * Proton's WireGuard servers in the program's own network stack, as a local SOCKS port. With this
   * computer's key and the saved server list Proton's site isn't needed; otherwise it is asked through
   * another of Bridge's ways, and WireGuard still goes straight to the server. Inside another way
   * (`o.through`), WireGuard and the API both go through that way's local SOCKS (--relay).
   */
  async open(location: string | undefined, o: OpenOptions): Promise<Opened> {
    if (!this.installed) throw new Error('Proton VPN (bridge-proton.exe) is missing; reinstall Bridge')
    if (!this.user) throw new Error('Sign in to Proton VPN first, on the Free page')
    if (o.through) return this.connect(location, o, undefined, o.through)
    if (!this.needsApi()) {
      try {
        return await this.connect(location, o)
      } catch (e) {
        if (o.cancelled() || !unreachable(e instanceof Error ? e.message : String(e))) throw e
      }
    }
    this.log("Proton VPN: its site is filtered here, so Bridge reaches it through another of its ways")
    o.progress?.("Reaching Proton's site through another way")
    const route = await this.route(o.cancelled)
    if (o.cancelled()) {
      await route?.stop()
      throw new Error('Cancelled')
    }
    try {
      return await this.connect(location, o, route)
    } finally {
      // The API is only needed until the program is connected.
      await route?.stop().catch(() => undefined)
    }
  }

  private async connect(location: string | undefined, o: OpenOptions, route?: Opened, relay?: number): Promise<Opened> {
    const port = await freePort()
    const country = location && /^[A-Za-z]{2}$/.test(location) ? location.toUpperCase() : undefined
    this.log(`Proton VPN: connecting${country ? `, leaving from ${country}` : ''}${relay ? ` through the relay on local SOCKS ${relay}` : ''}`)
    o.progress?.('Connecting to Proton VPN')
    let ready = false
    let problem = ''
    const child = this.start(['connect', '--port', String(port), ...(country ? ['--country', country] : []), ...(relay ? ['--relay', `127.0.0.1:${relay}`] : ProtonVpn.proxyArgs(route))])
    this.track(child)
    readLines(child, (line) => {
      if (!line.startsWith(LINE)) return this.log(`[proton] ${line.slice(0, 300)}`)
      const t = line.slice(LINE.length)
      if (t.startsWith('READY')) {
        ready = true
        this.log(`Proton VPN: connected (local SOCKS ${port})`)
      } else if (t.startsWith('SERVER ')) this.log(`Proton VPN: server ${t.slice(7)}`)
      else if (t.startsWith('PLACES ')) this.savePlaces(t.slice(7))
      else if (t.startsWith('ERROR ')) {
        problem = t.slice(6)
        this.log(`[proton] ${t}`, 'warn')
      } else this.log(`[proton] ${t.slice(0, 300)}`)
    })
    const limit = relay ? PROTON_RELAY_READY_MS : PROTON_READY_MS
    const deadline = Date.now() + limit
    while (Date.now() < deadline && !o.cancelled() && child.exitCode === null) {
      if (ready && (await quickPing(port, 10_000)) !== undefined) return { port, child, stop: () => this.kill(child) }
      await new Promise((r) => setTimeout(r, 250))
    }
    const ended = child.exitCode !== null
    // Its reason may come just after it ended.
    if (ended && !problem) await new Promise((r) => setTimeout(r, 300))
    await this.kill(child)
    if (o.cancelled()) throw new Error('Cancelled')
    throw new Error(problem ? `Proton VPN: ${problem.slice(0, 200)}` : ended ? 'Proton VPN stopped' : ready ? 'Proton VPN connected, but nothing passed through it' : `Proton VPN did not connect within ${limit / 1000} s`)
  }
}
