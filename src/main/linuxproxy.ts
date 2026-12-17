// The system proxy on Linux. There is no single one: GNOME and the desktops built on it keep it in
// gsettings, KDE in kioslaverc, and others have none, which Bridge says instead of pretending.
//
// What was there before is written down first and put back afterwards, also after a shutdown or a
// crash while connected: until Bridge clears it, an autostart entry stands by for the next sign-in
// (what RunOnce does on Windows), or every browser would look offline.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export type ProxyDesktop = 'gnome' | 'kde'
/** A program and its arguments. */
export type Command = string[]

const GS = 'org.gnome.system.proxy'
/** `mode` last: the desktop must never be on "manual" with half of it written. */
const GNOME_KEYS: [string, string][] = [
  [GS, 'ignore-hosts'],
  [`${GS}.http`, 'host'],
  [`${GS}.http`, 'port'],
  [`${GS}.https`, 'host'],
  [`${GS}.https`, 'port'],
  [`${GS}.socks`, 'host'],
  [`${GS}.socks`, 'port'],
  [GS, 'mode']
]
const KDE_KEYS = ['httpProxy', 'httpsProxy', 'socksProxy', 'NoProxyFor', 'ProxyType']
const KDE_GROUP = ['--file', 'kioslaverc', '--group', 'Proxy Settings', '--key']
/** Tells KDE's running programs to read the file again. */
const KDE_RELOAD: Command = ['dbus-send', '--type=signal', '/KIO/Scheduler', 'org.kde.KIO.Scheduler.reparseSlaveConfiguration', 'string:']

const PRIVATE = ['localhost', '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '::1']

/** Which kind of proxy setting this desktop has. Electron renames some desktops for its tray and keeps the real name beside it. */
export function proxyDesktop(env: NodeJS.ProcessEnv = process.env): ProxyDesktop | undefined {
  const names = (env.ORIGINAL_XDG_CURRENT_DESKTOP || env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION || '').toLowerCase().split(':')
  if (names.some((n) => /^(kde|plasma)/.test(n))) return 'kde'
  if (names.some((n) => /^(gnome|ubuntu|unity|x-cinnamon|cinnamon|budgie|pantheon|mate|deepin|dde|ukui|pop|zorin)/.test(n))) return 'gnome'
  return undefined
}

/** The values as they are now, in GNOME_KEYS' or KDE_KEYS' order. */
export interface ProxyBefore {
  desktop: ProxyDesktop
  values: string[]
}

export function setCommands(desktop: ProxyDesktop, port: number, kde = '6'): Command[] {
  if (desktop === 'gnome') {
    const host = "'127.0.0.1'"
    const values = [`[${PRIVATE.map((p) => `'${p}'`).join(', ')}]`, host, String(port), host, String(port), host, String(port), "'manual'"]
    return restoreCommands({ desktop, values })
  }
  return restoreCommands({ desktop, values: [`http://127.0.0.1 ${port}`, `http://127.0.0.1 ${port}`, `socks://127.0.0.1 ${port}`, PRIVATE.join(','), '1'] }, kde)
}

export function restoreCommands(before: ProxyBefore, kde = '6'): Command[] {
  if (before.desktop === 'gnome') return GNOME_KEYS.map(([schema, key], i) => ['gsettings', 'set', schema, key, before.values[i]])
  return [...KDE_KEYS.map((key, i) => [`kwriteconfig${kde}`, ...KDE_GROUP, key, ...(before.values[i] ? [before.values[i]] : ['--delete'])]), KDE_RELOAD]
}

/** The command whose answer says which proxy is set, and whether that answer means Bridge's port. */
function checkCommand(desktop: ProxyDesktop, kde: string): Command {
  return desktop === 'gnome' ? ['gsettings', 'get', `${GS}.http`, 'port'] : [`kreadconfig${kde}`, ...KDE_GROUP, 'httpProxy']
}
export const ownAnswer = (desktop: ProxyDesktop, port: number) => (desktop === 'gnome' ? String(port) : `http://127.0.0.1 ${port}`)

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

/** What runs at the next sign-in if Bridge never got to put the proxy back. It removes itself. */
export function cleanupScript(before: ProxyBefore, port: number, files: string[], kde = '6'): string {
  return [
    '#!/bin/sh',
    '# Bridge was connected in System Proxy mode when this computer went off. This puts the proxy',
    '# setting back as it was, unless something else has changed it since.',
    `if [ "$(${checkCommand(before.desktop, kde).map(quote).join(' ')})" = ${quote(ownAnswer(before.desktop, port))} ]; then`,
    ...restoreCommands(before, kde).map((c) => `  ${c.map(quote).join(' ')}`),
    'fi',
    `rm -f ${files.map(quote).join(' ')}`,
    ''
  ].join('\n')
}

const run = (c: Command) => exec(c[0], c.slice(1), { timeout: 5000 }).then(({ stdout }) => stdout.trim())
const found = (tool: string) => (process.env.PATH || '/usr/bin:/bin').split(':').some((d) => existsSync(join(d, tool)))
const kdeVersion = () => (found('kwriteconfig6') ? '6' : found('kwriteconfig5') ? '5' : undefined)

/** Whether Bridge can set this desktop's proxy. */
export function systemProxySupported(): boolean {
  const desktop = proxyDesktop()
  return desktop === 'gnome' ? found('gsettings') : desktop === 'kde' ? !!kdeVersion() : false
}

const config = () => process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
const beforeFile = () => join(config(), 'Bridge', 'proxy-before.json')
const scriptFile = () => join(config(), 'Bridge', 'clear-proxy.sh')
const entryFile = () => join(config(), 'autostart', 'bridge-clear-proxy.desktop')

async function readNow(desktop: ProxyDesktop, kde: string): Promise<ProxyBefore> {
  const ask: Command[] = desktop === 'gnome' ? GNOME_KEYS.map(([schema, key]) => ['gsettings', 'get', schema, key]) : KDE_KEYS.map((key) => [`kreadconfig${kde}`, ...KDE_GROUP, key])
  const values: string[] = []
  for (const c of ask) values.push(await run(c))
  return { desktop, values }
}

export async function setLinuxProxy(port: number): Promise<void> {
  const desktop = proxyDesktop()
  if (!desktop || !systemProxySupported()) throw new Error('System Proxy works on GNOME, KDE and the desktops built on them. Here, use Full VPN, Per-App or Proxy only.')
  const kde = kdeVersion() ?? '6'
  const isOurs = (await run(checkCommand(desktop, kde))) === ownAnswer(desktop, port)
  // Left on by a run that crashed: what was there before that one is still written down.
  if (!isOurs || !existsSync(beforeFile())) {
    const now = await readNow(desktop, kde)
    if (isOurs) now.values[now.values.length - 1] = desktop === 'gnome' ? "'none'" : '0'
    mkdirSync(dirname(beforeFile()), { recursive: true })
    writeFileSync(beforeFile(), JSON.stringify(now))
  }
  const before = JSON.parse(readFileSync(beforeFile(), 'utf8')) as ProxyBefore
  mkdirSync(dirname(entryFile()), { recursive: true })
  writeFileSync(scriptFile(), cleanupScript(before, port, [entryFile(), scriptFile(), beforeFile()], kde), { mode: 0o700 })
  writeFileSync(entryFile(), ['[Desktop Entry]', 'Type=Application', 'Name=Bridge: put the proxy setting back', `Exec=sh "${scriptFile()}"`, 'NoDisplay=true', 'X-GNOME-Autostart-enabled=true', ''].join('\n'))
  for (const c of setCommands(desktop, port, kde)) await run(c)
}

/** Puts the proxy back as it was, but only if it still points at our local port. */
export async function clearLinuxProxy(port: number): Promise<void> {
  const desktop = proxyDesktop()
  if (!desktop || !systemProxySupported()) return
  const kde = kdeVersion() ?? '6'
  if (existsSync(beforeFile()) && (await run(checkCommand(desktop, kde))) === ownAnswer(desktop, port)) {
    const before = JSON.parse(readFileSync(beforeFile(), 'utf8')) as ProxyBefore
    for (const c of restoreCommands(before, kde)) await run(c)
  }
  for (const f of [entryFile(), scriptFile(), beforeFile()]) rmSync(f, { force: true })
}
