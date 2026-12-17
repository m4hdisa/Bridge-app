// Full VPN and Per-App on Linux need a network adapter, which a normal program may not make. Bridge
// has a small program for that (bridge-tun, native/tun), and asks for permission once:
//
//  - the deb puts it in place while it is installed, so nothing is asked at all;
//  - the AppImage can't carry rights, so the first time Bridge copies bridge-tun and sing-box to
//    /usr/local/lib/bridge, owned by root, with one password prompt (pkexec), and with them a
//    polkit rule that lets whoever is signed in at this computer run bridge-tun without a prompt.
//
// bridge-tun itself runs as root only to hand sing-box the one right it needs and to point
// systemd-resolved at Bridge's DNS. sing-box runs as the user, so its config can't reach anything
// the user can't.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const INSTALLED = '/usr/local/lib/bridge'
const ACTIONS = '/usr/share/polkit-1/actions'

/** Owned by root and writable by nobody else, or running it as root would hand root to whoever can write it. */
function rootOwned(file: string): boolean {
  try {
    const s = statSync(file)
    return s.uid === 0 && (s.mode & 0o022) === 0
  } catch {
    return false
  }
}

const text = (file: string) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

const sha256 = async (file: string) => createHash('sha256').update(await readFile(file)).digest('hex')

/** The polkit action: someone signed in at this computer runs it without a prompt, anyone else needs an administrator. */
export function policy(id: string, helper: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE policyconfig PUBLIC "-//freedesktop//DTD PolicyKit Policy Configuration 1.0//EN" "http://www.freedesktop.org/standards/PolicyKit/1/policyconfig.dtd">
<policyconfig>
  <vendor>Bridge</vendor>
  <vendor_url>https://github.com/m4hdisa/Bridge-app</vendor_url>
  <action id="${id}">
    <description>Run Bridge's VPN adapter</description>
    <message>Bridge needs permission to start its VPN adapter</message>
    <defaults>
      <allow_any>auth_admin</allow_any>
      <allow_inactive>auth_admin</allow_inactive>
      <allow_active>yes</allow_active>
    </defaults>
    <annotate key="org.freedesktop.policykit.exec.path">${helper}</annotate>
  </action>
</policyconfig>
`
}

/**
 * Run once as root. The files are checked after they are copied to a folder only root can write,
 * so nothing can swap them in between. Where /usr can't be written (Fedora Silverblue and its
 * like) the same permission goes in /etc as a polkit rule. The id file comes last: it says all of
 * it is in place.
 */
export const SETUP_SCRIPT = `set -e
umask 022
src=$1
lib=${INSTALLED}
mkdir -p /usr/local/lib
tmp=$(mktemp -d /usr/local/lib/.bridge.XXXXXX)
trap 'rm -rf "$tmp"' EXIT
cp "$src/bridge-tun" "$src/sing-box" "$src/policy" "$tmp/"
printf '%s  %s\\n' "$2" "$tmp/bridge-tun" "$3" "$tmp/sing-box" "$4" "$tmp/policy" | sha256sum -c - >/dev/null
chown -R 0:0 "$tmp"
chmod 755 "$tmp" "$tmp/bridge-tun" "$tmp/sing-box"
chmod 644 "$tmp/policy"
if ! { mkdir -p ${ACTIONS} && cp "$tmp/policy" ${ACTIONS}/app.bridge.client.appimage.policy; } 2>/dev/null; then
  mkdir -p /etc/polkit-1/rules.d
  cat > /etc/polkit-1/rules.d/49-bridge.rules <<'RULE'
polkit.addRule(function (action, subject) {
  if (action.id == "org.freedesktop.policykit.exec" && action.lookup("program") == "${INSTALLED}/bridge-tun" && subject.local && subject.active) return polkit.Result.YES;
});
RULE
  chmod 644 /etc/polkit-1/rules.d/49-bridge.rules
fi
printf '%s' "$2-$3" > "$tmp/id"
chmod 644 "$tmp/id"
rm -rf "$lib"
mv "$tmp" "$lib"
trap - EXIT
if command -v restorecon >/dev/null 2>&1; then restorecon -R "$lib" || true; fi
`

export class TunHelper {
  /** `helper` and `singBox`: the ones that came with this Bridge. `dataDir`: where they wait for the copy. */
  constructor(
    private readonly helper: string,
    private readonly singBox: string,
    private readonly dataDir: string
  ) {}

  private bundled?: Promise<string>
  private bundleId(): Promise<string> {
    this.bundled ??= Promise.all([sha256(this.helper), sha256(this.singBox)]).then((h) => h.join('-'))
    return this.bundled
  }

  /** The bridge-tun to run, or undefined while permission is still needed. An update with another sing-box asks once more. */
  async ready(): Promise<string | undefined> {
    if (rootOwned(this.helper) && rootOwned(this.singBox) && text(join(ACTIONS, 'app.bridge.client.policy')).includes(`>${this.helper}<`)) return this.helper
    const installed = join(INSTALLED, 'bridge-tun')
    if (!rootOwned(INSTALLED) || !rootOwned(installed) || !rootOwned(join(INSTALLED, 'sing-box'))) return undefined
    return text(join(INSTALLED, 'id')) === (await this.bundleId().catch(() => '-')) ? installed : undefined
  }

  private running?: Promise<void>
  /** Asks for the password and puts the files in place. Asked twice at once, it is one question. */
  setup(): Promise<void> {
    this.running ??= this.install().finally(() => (this.running = undefined))
    return this.running
  }

  private async install(): Promise<void> {
    if (await this.ready()) return
    if (!existsSync(this.helper)) throw new Error('Bridge\'s VPN adapter helper is missing; download Bridge again')
    const dir = join(this.dataDir, 'tun-setup')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    try {
      // Root can't read inside a running AppImage, so they go to a normal folder first.
      const files = { helper: join(dir, 'bridge-tun'), singBox: join(dir, 'sing-box'), policy: join(dir, 'policy') }
      copyFileSync(this.helper, files.helper)
      copyFileSync(this.singBox, files.singBox)
      writeFileSync(files.policy, policy('app.bridge.client.appimage.tun', join(INSTALLED, 'bridge-tun')))
      for (const f of Object.values(files)) chmodSync(f, 0o644)
      const sums = await Promise.all([files.helper, files.singBox, files.policy].map(sha256))
      const { code, stderr } = await new Promise<{ code: number | string; stderr: string }>((resolve) =>
        execFile('pkexec', ['/bin/sh', '-c', SETUP_SCRIPT, 'bridge-setup', dir, ...sums], (e, _out, err) => resolve({ code: e ? (e.code ?? 1) : 0, stderr: err.trim() }))
      )
      if (code === 'ENOENT') throw new Error('This system has no pkexec, which asks for your password. Install the "pkexec" (or "polkit") package, then try again.')
      if (code === 126) throw new Error('Permission was not given, so nothing was changed')
      if (code === 127) throw new Error('No password window could be opened. Sign in to the desktop itself (not over SSH), then try again.')
      if (code !== 0) throw new Error(`Setting up the VPN adapter failed: ${stderr.split('\n').pop() || `code ${code}`}`)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    if (!(await this.ready())) throw new Error('Setting up the VPN adapter failed: the files are not in place')
  }
}

/**
 * Runs sing-box with the adapter's rights. It ends when its input closes, so also when Bridge
 * crashes, and puts the routes and DNS back by itself. It belongs to root, so Bridge can't signal
 * it: kill() closes the input.
 */
export function spawnTun(helper: string, configFile: string, workDir: string): ChildProcess {
  const child = process.getuid?.() === 0 ? spawn(helper, ['run', configFile, workDir], { detached: true }) : spawn('pkexec', ['--disable-internal-agent', helper, 'run', configFile, workDir], { detached: true })
  child.stdin.on('error', () => undefined)
  child.kill = () => {
    child.stdin.end()
    return true
  }
  return child
}
