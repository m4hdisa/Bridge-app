// The Google relay's certificate on Linux (see ownways.ts). The system keeps trusted certificates in
// a folder that only root may change, by distribution family, and Chrome and its kin keep their own
// list per user (NSS, in ~/.pki/nssdb). Bridge puts it in both; Firefox has a list of its own again.
// The names are the ones the relay's own --install-cert uses, so either can take it away again.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const NAME = 'MasterHttpRelayVPN'

/** Where the relay keeps its certificate: its config folder, as the `directories` crate has it. */
export function linuxRelayCa(): string {
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'mhrv-rs', 'ca', 'ca.crt')
}

/** The system's own folders and the ones it builds from them, as the relay checks them. */
const TRUST_DIRS = ['/usr/local/share/ca-certificates', '/etc/pki/ca-trust/source/anchors', '/etc/ca-certificates/trust-source/anchors', '/etc/ssl/certs', '/etc/pki/ca-trust/extracted/pem/directory-hash', '/etc/ca-certificates/extracted/cadir']

export function linuxCaTrusted(): boolean {
  return TRUST_DIRS.some((d) => {
    try {
      return readdirSync(d).some((f) => /masterhttprelayvpn|mhrv/i.test(f))
    } catch {
      return false
    }
  })
}

/** Run as root: $1 install or remove, $2 the certificate. */
export const CA_SCRIPT = `set -e
if [ -d /usr/local/share/ca-certificates ] || [ -f /etc/debian_version ]; then dir=/usr/local/share/ca-certificates; refresh=update-ca-certificates
elif [ -d /etc/pki/ca-trust/source/anchors ]; then dir=/etc/pki/ca-trust/source/anchors; refresh="update-ca-trust extract"
elif [ -d /etc/ca-certificates/trust-source/anchors ]; then dir=/etc/ca-certificates/trust-source/anchors; refresh="trust extract-compat"
else echo "This system keeps its certificates somewhere Bridge doesn't know" >&2; exit 3; fi
if [ "$1" = install ]; then
  grep -q 'BEGIN CERTIFICATE' "$2"
  mkdir -p "$dir"
  install -m 644 "$2" "$dir/${NAME}.crt"
else
  rm -f "$dir/${NAME}.crt"
fi
$refresh >/dev/null
`

const run = (cmd: string, args: string[]) => new Promise<{ code: number | string; err: string }>((resolve) => execFile(cmd, args, { timeout: 120_000 }, (e, _o, err) => resolve({ code: e ? (e.code ?? 1) : 0, err: String(err).trim() })))

/** Asks for the password (pkexec) and changes the system's list; then the browsers' own, where certutil is there. */
export async function linuxSetCa(install: boolean): Promise<void> {
  const { code, err } = await run('pkexec', ['/bin/sh', '-c', CA_SCRIPT, 'bridge-cert', install ? 'install' : 'remove', linuxRelayCa()])
  if (code === 'ENOENT') throw new Error('This system has no pkexec, which asks for your password. Install the "pkexec" (or "polkit") package, then try again.')
  if (code === 126) throw new Error('Permission was not given, so nothing was changed')
  if (code === 127) throw new Error('No password window could be opened. Sign in to the desktop itself (not over SSH), then try again.')
  if (code !== 0) throw new Error(err.split('\n').pop() || `code ${code}`)
  const nss = join(homedir(), '.pki', 'nssdb')
  if (install) mkdirSync(nss, { recursive: true })
  if (!existsSync(nss)) return
  const db = `sql:${nss}`
  // Not having certutil (libnss3-tools) only leaves Chrome without it; the system has it.
  if (install) await run('certutil', ['-d', db, '-A', '-t', 'C,,', '-n', NAME, '-i', linuxRelayCa()])
  else while ((await run('certutil', ['-d', db, '-D', '-n', NAME])).code === 0);
}
