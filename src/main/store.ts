// Persists app state (servers, subscriptions, app rules, settings) as JSON in the user data folder.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AppState, Settings } from '../shared/types'
import { LINUX } from './platform'
import { isWarp, isWarpConfig } from './warp'
import { newWayServer } from './ways'

export const DEFAULT_SETTINGS: Settings = {
  mode: 'per-app',
  bypassIran: true,
  bypassRussia: false,
  bypassChina: false,
  mixedPort: 2080,
  lanShare: false,
  lanPassword: '',
  testUrl: 'https://www.gstatic.com/generate_204',
  strictRoute: true,
  dnsMode: 'fakeip',
  // Linux firewalls (ufw, firewalld) block what the other two stacks send to the computer itself.
  tunStack: LINUX ? 'gvisor' : 'mixed',
  tunMtu: 0,
  logLevel: 'info',
  autoPing: true,
  cutoffWays: false,
  autoServer: false,
  showInDiscord: true,
  language: 'en',
  buttonStyle: 'dashboard',
  warpPsiphon: '',
  through: '',
  settingsVersion: 4
}

export class Store {
  state: AppState

  constructor(private file: string) {
    this.state = this.load()
  }

  private load(): AppState {
    const empty: AppState = { servers: [], subscriptions: [], appRules: [], settings: { ...DEFAULT_SETTINGS } }
    if (!existsSync(this.file)) return empty
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<AppState>
      // Only keep known settings, so options removed in newer versions disappear.
      const settings = { ...DEFAULT_SETTINGS }
      for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
        if (saved.settings?.[key] !== undefined) Object.assign(settings, { [key]: saved.settings[key] })
      }
      // Until 0.4.14 the defaults suited a PC with another VPN or game tool open. Settings saved
      // then mostly hold those old defaults, so they move once to the new ones. Home offers the
      // way back when such a tool is active.
      const version = saved.settings?.settingsVersion ?? 1
      if (version < 2) {
        settings.dnsMode = DEFAULT_SETTINGS.dnsMode
        settings.strictRoute = DEFAULT_SETTINGS.strictRoute
      }
      // 0.7.6 turns the Discord activity on once for everyone, also where it was turned off.
      if (version < 3) settings.showInDiscord = true
      settings.settingsVersion = DEFAULT_SETTINGS.settingsVersion
      // The "Via EZConnect" server of the 0.4.7 test builds was removed again.
      const servers = (saved.servers || []).filter((s) => !(s as { otherVpn?: boolean }).otherVpn)
      let selectedServerId = servers.some((s) => s.id === saved.selectedServerId) ? saved.selectedServerId : undefined
      if (version < 4) {
        // Until 0.9.0 Psiphon was a location of Free WARP; now it is a network of its own, carried by
        // WARP or whatever else gets it there. Whoever used it keeps it, with the same country.
        const choice = settings.warpPsiphon
        if (choice === 'auto' || (choice && choice !== 'IR' && /^[A-Z]{2}$/.test(choice))) {
          const psiphon = servers.find((s) => s.protocol === 'psiphon') ?? newWayServer(randomUUID(), [{ kind: 'psiphon', location: choice === 'auto' ? undefined : choice }], 'auto')
          if (!servers.includes(psiphon)) servers.unshift(psiphon)
          if (servers.some((s) => s.id === selectedServerId && isWarp(s) && !isWarpConfig(s))) selectedServerId = psiphon.id
          settings.warpPsiphon = ''
        }
        for (const s of servers) if (s.protocol === 'chain') s.name = s.server = 'Advanced connection'
      }
      // "Free, auto" was renamed "Auto connection" after 0.9.16.
      for (const s of servers) if (s.protocol === 'autofree' && s.name === 'Free, auto') s.name = s.server = 'Auto connection'
      return { ...empty, ...saved, servers, selectedServerId, settings }
    } catch {
      // Keep the broken file for inspection and start fresh.
      renameSync(this.file, this.file + '.broken')
      return empty
    }
  }

  save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp'
    writeFileSync(tmp, JSON.stringify(this.state, null, 2))
    renameSync(tmp, this.file)
  }

  update(fn: (s: AppState) => void): void {
    fn(this.state)
    this.save()
  }
}
