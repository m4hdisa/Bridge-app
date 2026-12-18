// Builds Bridge for Linux, on Linux: the deb with electron-builder, then an AppImage from the same
// files. Run "npm run fetch-core" first; it needs desktop-file-utils. Usage: npm run dist:linux
//
// The AppImage is put together here because electron-builder's own needs libfuse2, which Ubuntu
// has not installed since 22.04. The runtime used here carries what it needs.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { policy } from '../src/main/tunhelper'

const root = join(__dirname, '..')
const dist = join(root, 'dist')
const extra = join(dist, 'linux')
// Linux counts its own versions (package.json's linuxVersion), from 0.1.0; "version" stays Windows'. The deb, the
// AppImage and the package.json inside the app all get it, so Bridge on Linux reports it and updates by it.
const { linuxVersion: version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { linuxVersion: string }
const NAME = 'bridge-vpn'

// Pinned as first used. The runtime goes into what people run; its project replaces it in place, so a mismatch means: look at the new one, then change this.
const TOOL = { url: 'https://github.com/AppImage/appimagetool/releases/download/1.9.0/appimagetool-x86_64.AppImage', sha256: '46fdd785094c7f6e545b61afcfb0f3d98d8eab243f644b4b17698c01d06083d1' }
const RUNTIME = { url: 'https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64', sha256: '617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46' }

const run = (cmd: string, args: string[], env: NodeJS.ProcessEnv = {}) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

async function download({ url, sha256: want }: typeof TOOL, file: string): Promise<void> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  const got = sha256(file)
  if (got !== want) throw new Error(`${url}: checksum mismatch, got ${got}, expected ${want}`)
}

/** Chromium's sandbox needs user namespaces, which an AppImage can't get where the system limits them to known programs (Ubuntu 24.04). */
const APP_RUN = `#!/bin/sh
here=$(dirname "$(readlink -f "$0")")
limited=$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)
if [ "$limited" = 1 ] || ! unshare -Ur true 2>/dev/null; then set -- --no-sandbox "$@"; fi
exec "$here/app/${NAME}" "$@"
`

const DESKTOP = `[Desktop Entry]
Type=Application
Name=Bridge
Comment=Free VPN client with per-app routing
Exec=${NAME} %U
Icon=${NAME}
Terminal=false
StartupWMClass=Bridge
Categories=Network;
X-AppImage-Version=${version}
`

async function main() {
  if (process.platform !== 'linux') throw new Error('The Linux files are built on Linux')
  run('node', ['scripts/check-resources.mjs'])
  run('npm', ['run', 'build'])

  rmSync(extra, { recursive: true, force: true })
  mkdirSync(extra, { recursive: true })
  // The deb's files belong to root from the start, so its permission needs no setup (see tunhelper.ts).
  writeFileSync(join(extra, 'app.bridge.client.policy'), policy('app.bridge.client.tun', '/opt/Bridge/resources/tun/bridge-tun'))
  const template = readFileSync(join(root, 'node_modules/app-builder-lib/templates/linux/after-install.tpl'), 'utf8')
  // As Chrome's own package does: the sandbox then works also where user namespaces are off.
  writeFileSync(join(extra, 'after-install.tpl'), `${template}\nchmod 4755 '/opt/\${sanitizedProductName}/chrome-sandbox' || true\n`)
  run('npx', ['electron-builder', '--linux', 'deb', '--x64', '--publish', 'never', `-c.extraMetadata.version=${version}`])

  const appDir = join(extra, 'AppDir')
  mkdirSync(appDir)
  cpSync(join(dist, 'linux-unpacked'), join(appDir, 'app'), { recursive: true })
  rmSync(join(appDir, 'app', 'resources', 'apparmor-profile'), { force: true })
  writeFileSync(join(appDir, 'AppRun'), APP_RUN)
  chmodSync(join(appDir, 'AppRun'), 0o755)
  writeFileSync(join(appDir, `${NAME}.desktop`), DESKTOP)
  const icons = join(appDir, 'usr/share/icons/hicolor/256x256/apps')
  mkdirSync(icons, { recursive: true })
  for (const f of [join(appDir, `${NAME}.png`), join(icons, `${NAME}.png`)]) cpSync(join(root, 'resources/icon.png'), f)
  symlinkSync(`${NAME}.png`, join(appDir, '.DirIcon'))

  const tool = join(extra, 'appimagetool')
  const runtime = join(extra, 'runtime')
  await download(TOOL, tool)
  await download(RUNTIME, runtime)
  chmodSync(tool, 0o755)
  const appImage = join(dist, `Bridge-${version}-linux-x86_64.AppImage`)
  run(tool, ['--no-appstream', '--comp', 'zstd', '--runtime-file', runtime, appDir, `${appImage}.part`], { ARCH: 'x86_64', APPIMAGE_EXTRACT_AND_RUN: '1' })
  renameSync(`${appImage}.part`, appImage)
  chmodSync(appImage, 0o755)
  rmSync(appDir, { recursive: true, force: true })

  const files = [`Bridge-${version}-linux-x86_64.AppImage`, `Bridge-${version}-linux-amd64.deb`]
  for (const f of files) if (!existsSync(join(dist, f))) throw new Error(`${f} was not built`)
  const sums = files.map((f) => `${sha256(join(dist, f))}  ${f}\n`).join('')
  writeFileSync(join(dist, 'SHA256SUMS.txt'), sums)
  console.log(sums)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
