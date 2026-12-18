/** True when version `a` is newer than `b` (plain x.y.z, an optional leading "v"). */
export function isNewer(a: string, b: string): boolean {
  const parse = (v: string) => v.replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0)
  const [x, y] = [parse(a), parse(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

/** Linux has versions of its own (from 0.1.0), in its files' names, while a release's tag is Windows' version. */
export function linuxVersionOf(assets: { name: string }[]): string | undefined {
  for (const a of assets) {
    const m = /^Bridge-(\d+\.\d+\.\d+)-linux-/i.exec(a.name)
    if (m) return m[1]
  }
  return undefined
}

/**
 * What an update downloads on this system. On Linux only an AppImage can replace itself (`appImage`);
 * whoever installed the deb is sent to the release page. `none`: the release has nothing for Linux.
 */
export function pickAsset<T extends { name: string }>(assets: T[], linux: boolean, appImage: boolean): { asset?: T; none?: boolean } {
  if (linux) {
    const forLinux = assets.filter((a) => /\.(appimage|deb)$/i.test(a.name))
    return { asset: appImage ? forLinux.find((a) => /\.appimage$/i.test(a.name)) : undefined, none: !forLinux.length }
  }
  // Bridge Setup installs silently too (/S); releases before 0.6.11 also had Bridge-Update-<version>.exe.
  return { asset: assets.find((a) => /^Bridge[ .]Setup.*\.exe$/i.test(a.name)) ?? assets.find((a) => /\.exe$/i.test(a.name)) }
}
