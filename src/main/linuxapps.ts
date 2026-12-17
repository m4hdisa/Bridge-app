// The apps the Apps page offers on Linux: what is running, plus the installed apps whose program can
// be told from their menu entry (.desktop file). Menu entries also give running programs their real
// name and icon. A rule matches the program file, so a script that starts an app is never offered
// as the app: the program behind it is.
import { accessSync, closeSync, constants, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { RunningProcess } from '../shared/types'
import { userProcesses } from './linux'

export interface MenuEntry {
  name: string
  /** Icon=: a name in the icon theme, or a file. */
  icon?: string
  /** The program or script it starts. */
  exec?: string
  /** "snap:firefox" or "flatpak:org.mozilla.firefox", for apps that come as one. */
  bundle?: string
}

/** Splits an Exec= line into words, the way the Desktop Entry specification quotes them. */
export function execWords(line: string): string[] {
  return [...line.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]))
}

/** Reads one .desktop file; undefined when it isn't an app people see in the menu. */
export function parseMenuEntry(text: string): MenuEntry | undefined {
  const main = text.split(/^\[/m).find((s) => s.startsWith('Desktop Entry]'))
  if (!main) return undefined
  const get = (key: string) => main.match(new RegExp(`^${key}\\s*=\\s*(.*)$`, 'm'))?.[1].trim()
  if ((get('Type') ?? 'Application') !== 'Application' || get('NoDisplay') === 'true' || get('Hidden') === 'true' || get('Terminal') === 'true') return undefined
  const name = get('Name')
  const words = execWords(get('Exec') ?? '')
  if (!name || !words.length) return undefined
  // "env A=b program": the program is what counts.
  const start = basename(words[0]) === 'env' ? words.findIndex((w, i) => i > 0 && !/^-|^\w+=/.test(w)) : 0
  const exec = words[start]
  const flatpak = get('X-Flatpak')
  const snap = get('X-SnapInstanceName') ?? exec?.match(/^\/snap\/bin\/([^/.]+)/)?.[1]
  return { name, icon: get('Icon'), exec, bundle: flatpak ? `flatpak:${flatpak}` : snap ? `snap:${snap}` : undefined }
}

function menuFolders(): string[] {
  const home = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  const system = (process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean)
  return [...new Set([home, ...system, '/usr/share', '/var/lib/flatpak/exports/share', join(home, 'flatpak', 'exports', 'share'), '/var/lib/snapd/desktop'].map((d) => join(d, 'applications')))]
}

function menuEntries(): MenuEntry[] {
  const seen = new Set<string>()
  const out: MenuEntry[] = []
  for (const dir of menuFolders()) {
    let files: string[]
    try {
      files = readdirSync(dir)
    } catch {
      continue
    }
    for (const f of files) {
      // The first folder wins, as in the menu itself.
      if (!f.endsWith('.desktop') || seen.has(f)) continue
      seen.add(f)
      try {
        const entry = parseMenuEntry(readFileSync(join(dir, f), 'utf8'))
        if (entry) out.push(entry)
      } catch {
        // Unreadable.
      }
    }
  }
  return out
}

/** A compiled program, not a script. */
export function isProgram(file: string): boolean {
  let fd: number | undefined
  try {
    if (!statSync(file).isFile()) return false
    accessSync(file, constants.X_OK)
    fd = openSync(file, 'r')
    const head = Buffer.alloc(4)
    readSync(fd, head, 0, 4, 0)
    return head.toString('latin1') === '\x7fELF'
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function onPath(name: string): string | undefined {
  if (name.startsWith('/')) return name
  return (process.env.PATH || '/usr/local/bin:/usr/bin:/bin').split(':').map((d) => join(d, name)).find((p) => existsSync(p))
}

/** Folders full of unrelated programs: sharing one says nothing about two programs. */
const COMMON = /^(\/usr|\/usr\/local)?\/(s?bin|lib|lib64|libexec|games)$/

/**
 * The program behind what a menu entry starts: itself, or for a script the program of the same name
 * beside it (Chrome's google-chrome starts chrome, VS Code's bin/code starts ../code).
 */
export function programBehind(exec: string): string | undefined {
  const start = onPath(exec)
  if (!start) return undefined
  let real: string
  try {
    real = realpathSync(start)
  } catch {
    return undefined
  }
  if (isProgram(real)) return real
  const dir = dirname(real)
  const name = basename(real)
  const names = [name, name.split('-').pop()!, `${name}-bin`]
  return [dir, dirname(dir)]
    .filter((d) => !COMMON.test(d))
    .flatMap((d) => names.map((n) => join(d, n)))
    .find((p) => p !== real && isProgram(p))
}

const ICON_SIZES = ['64x64', '48x48', '128x128', '96x96', '256x256', '512x512', '32x32', 'scalable']

function iconFile(icon: string): string | undefined {
  if (icon.startsWith('/')) return existsSync(icon) ? icon : undefined
  const share = menuFolders().map(dirname)
  for (const dir of share) {
    for (const size of ICON_SIZES) {
      for (const ext of ['png', 'svg']) {
        const file = join(dir, 'icons', 'hicolor', size, 'apps', `${icon}.${ext}`)
        if (existsSync(file)) return file
      }
    }
    for (const ext of ['png', 'svg']) {
      const file = join(dir, 'pixmaps', `${icon}.${ext}`)
      if (existsSync(file)) return file
    }
  }
  return undefined
}

const ICON_MAX_BYTES = 200_000

function iconData(icon?: string): string | undefined {
  const file = icon && iconFile(icon)
  const type = file?.endsWith('.svg') ? 'image/svg+xml' : file?.endsWith('.png') ? 'image/png' : undefined
  if (!file || !type) return undefined
  try {
    const bytes = readFileSync(file)
    return bytes.length > ICON_MAX_BYTES ? undefined : `data:${type};base64,${bytes.toString('base64')}`
  } catch {
    return undefined
  }
}

/** The desktop itself, its services and command-line tools: nothing anyone would send through a VPN by itself. */
const SYSTEM = /^(\/usr)?\/(lib\/systemd|libexec|lib\/(gnome|gvfs|evolution|polkit|xdg|ibus|at-spi|bluetooth|x86_64-linux-gnu|NetworkManager)[^/]*|lib\/.*\/(libexec|kf\d))\/|\/(bash|sh|dash|zsh|fish|sudo|pkexec|bwrap|xdg-[\w-]+|dbus-[\w-]+|systemd[\w-]*|gnome-shell|gnome-session[\w-]*|gnome-keyring[\w-]*|gjs[\w-]*|plasma[\w-]*|kwin[\w-]*|ksmserver|kded\d|Xorg|Xwayland|pipewire[\w-]*|wireplumber|pulseaudio|ssh-agent|gpg-agent|ibus-[\w-]+|snapd?|flatpak[\w-]*|tail|cat|sleep)$/

function bundleOf(pid: number, path: string): string | undefined {
  const snap = path.match(/^\/snap\/([^/]+)\//)?.[1]
  if (snap) return `snap:${snap}`
  try {
    const app = readFileSync(`/proc/${pid}/root/.flatpak-info`, 'utf8').match(/^name=(.+)$/m)?.[1]
    return app && `flatpak:${app}`
  } catch {
    return undefined
  }
}

/** `own`: whether a path is one of Bridge's own programs. */
export function linuxApps(own: (path: string) => boolean): RunningProcess[] {
  const menu = menuEntries().map((e) => {
    const program = e.bundle || !e.exec ? undefined : programBehind(e.exec)
    const start = e.bundle || !e.exec ? undefined : onPath(e.exec)
    let folder: string | undefined
    try {
      folder = start && dirname(realpathSync(start))
    } catch {
      // A menu entry left behind by an app that is gone.
    }
    return { ...e, program, folder: folder && !COMMON.test(folder) ? folder : undefined }
  })
  const list = new Map<string, RunningProcess>()
  const add = (path: string, entry?: MenuEntry) => {
    if (!list.has(path) && !own(path)) list.set(path, { name: entry?.name ?? basename(path), path, icon: iconData(entry?.icon) })
  }
  for (const { pid, path } of userProcesses()) {
    if (list.has(path)) continue
    const bundle = bundleOf(pid, path)
    const entry = menu.find((e) => (bundle ? e.bundle === bundle : e.program === path || (!!e.folder && (e.folder === dirname(path) || dirname(e.folder) === dirname(path)))))
    if (entry || !SYSTEM.test(path)) add(path, entry)
  }
  for (const e of menu) if (e.program && !SYSTEM.test(e.program)) add(e.program, e)
  return [...list.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** What the user picked in the file window, as a rule can match it. */
export function pickedProgram(file: string): RunningProcess {
  const path = programBehind(file)
  if (!path) throw new Error('This file only starts another program. Open the app, then pick it from the list of running apps.')
  const entry = menuEntries().find((e) => !e.bundle && e.exec && programBehind(e.exec) === path)
  return { name: entry?.name ?? basename(path), path, icon: iconData(entry?.icon) }
}
