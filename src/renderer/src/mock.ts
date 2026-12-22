// Fake backend so the UI can run in a normal browser (npm run dev:ui).
// Nothing here touches the network or the system.
import type { AppState, BridgeApi, DnsFound, EmergencyTry, FirefoxInfo, CoreStatus, LogLine, OwnWaysInfo, PrepareInfo, ProtonInfo, SpeedTestStatus, TrafficStats, UpdateStatus, WarpDiagnosis, WarpFastWay, WarpNameResult, WarpSpeedFind } from '../../shared/types'
import { bestWay, OWN_KINDS, WAY_NAMES, waysToTest, type FreeKind, type Hop, type OwnKind, type Relay, type WayTest, type WayTry } from '../../shared/ways'

type Listener<T> = (v: T) => void

export function createMockBridge(): BridgeApi {
  const state: AppState = {
    servers: [
      { id: 's1', name: 'Germany Reality', protocol: 'vless', server: '1.2.3.4', port: 443, link: '', outbound: { type: 'vless' }, latency: 182 },
      { id: 's2', name: 'Netherlands WS', protocol: 'vmess', server: 'nl.example.com', port: 443, link: '', outbound: { type: 'vmess' }, subscriptionId: 'sub1', latency: 640, engine: 'xray', xray: {} },
      { id: 's3', name: 'Finland Hysteria2', protocol: 'hysteria2', server: 'fi.example.com', port: 8443, link: '', outbound: { type: 'hysteria2' }, subscriptionId: 'sub1', latency: -1, engine: 'xray', xray: {}, xrayOnly: true }
    ],
    subscriptions: [
      {
        id: 'sub1',
        name: 'My provider',
        url: 'https://panel.example.com/sub/abc',
        updatedAt: Date.now() - 3600_000,
        // Like panels that only write "173.83GB Left-expiredAt 26Days" into a config name.
        usage: { upload: 0, download: 0, total: 0, remaining: 173.83 * 1024 ** 3, expire: Math.floor(Date.now() / 1000) + 26 * 86400 },
        total: 5,
        updateHours: 12,
        skipped: [
          { name: 'VLESS-REALITY-XHTTP', kind: 'vless / xhttp / reality', reason: 'Transport "xhttp" is not supported by the sing-box core' },
          { name: '16423-IP', kind: 'vless / xhttp / reality', reason: 'Transport "xhttp" is not supported by the sing-box core' }
        ]
      }
    ],
    selectedServerId: 's1',
    appRules: [
      { id: 'r1', name: 'chrome.exe', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', action: 'proxy', enabled: true },
      { id: 'r2', name: 'Telegram.exe', path: 'C:\\Users\\me\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe', action: 'proxy', enabled: true },
      { id: 'r3', name: 'steam.exe', path: 'C:\\Program Files (x86)\\Steam\\steam.exe', action: 'direct', enabled: false }
    ],
    settings: { mode: 'per-app', bypassIran: true, mixedPort: 2080, lanShare: false, lanPassword: '', strictRoute: true, dnsMode: 'fakeip', tunStack: 'mixed', tunMtu: 0, testUrl: 'https://www.gstatic.com/generate_204', logLevel: 'info', autoPing: true, cutoffWays: localStorage.getItem('bridge.mockCutoff') === '1', autoServer: false, showInDiscord: true, language: localStorage.getItem('bridge.mockLang') === 'fa' ? 'fa' : 'en', buttonStyle: 'dashboard', warpPsiphon: '', through: '' }
  }
  let status: CoreStatus = { state: 'stopped' }
  const logs: LogLine[] = [{ time: Date.now(), level: 'info', text: 'Mock backend: running in the browser, nothing is real.' }]
  const listeners = { state: new Set<Listener<AppState>>(), status: new Set<Listener<CoreStatus>>(), stats: new Set<Listener<TrafficStats>>(), log: new Set<Listener<LogLine>>(), update: new Set<Listener<UpdateStatus>>() }
  // Starts on the latest version; Check for updates then pretends a newer one is out.
  let update: UpdateStatus = {
    state: 'latest',
    current: '0.7.9',
    checkedAt: Date.now(),
    update: { version: '0.8.0', title: 'Bridge 0.8.0', notes: '', pageUrl: 'https://github.com/m4hdisa/Bridge-app/releases', installerUrl: 'https://example.com/Bridge.Setup.0.8.0.exe' }
  }
  const setUpdate = (u: UpdateStatus) => {
    update = u
    listeners.update.forEach((l) => l(u))
  }
  let timer: ReturnType<typeof setInterval> | undefined
  let total = { up: 0, down: 0 }
  let speedTest: SpeedTestStatus = { running: false }
  let speedAborted = false
  let perAppDriver = false
  const linux = new URLSearchParams(location.search).has('linux')
  let admin = !linux
  const speedListeners = new Set<Listener<SpeedTestStatus>>()
  const diagListeners = new Set<Listener<WarpDiagnosis>>()
  let diagStopped = false
  let lastDiag: WarpDiagnosis | undefined
  let warpName = 'chatgpt.com'
  let warpChosen = false
  let warpWorking: string[] = ['chatgpt.com', 'openai.com']
  const warpSpeedListeners = new Set<Listener<WarpSpeedFind>>()
  let lastSpeed: WarpSpeedFind | undefined
  let warpFast: WarpFastWay | undefined
  const wayListeners = new Set<Listener<WayTest>>()
  let wayTest: WayTest | undefined
  let wayStopped = false
  let torBridges: string[] = []
  const firefox: FirefoxInfo = {
    installed: true,
    accounts: [],
    // The 33 countries Mozilla offers (as of 0.7.8). Mozilla gives the country again as the city, so no city shows.
    locations: [
      { code: 'AR', name: 'Argentina', city: 'Argentina', recommended: false },
      { code: 'AU', name: 'Australia', city: 'Australia', recommended: false },
      { code: 'AT', name: 'Austria', city: 'Austria', recommended: false },
      { code: 'BE', name: 'Belgium', city: 'Belgium', recommended: false },
      { code: 'BR', name: 'Brazil', city: 'Brazil', recommended: false },
      { code: 'BG', name: 'Bulgaria', city: 'Bulgaria', recommended: false },
      { code: 'CA', name: 'Canada', city: 'Canada', recommended: false },
      { code: 'CL', name: 'Chile', city: 'Chile', recommended: false },
      { code: 'CO', name: 'Colombia', city: 'Colombia', recommended: false },
      { code: 'DK', name: 'Denmark', city: 'Denmark', recommended: false },
      { code: 'FI', name: 'Finland', city: 'Finland', recommended: false },
      { code: 'FR', name: 'France', city: 'France', recommended: false },
      { code: 'DE', name: 'Germany', city: 'Germany', recommended: true },
      { code: 'GH', name: 'Ghana', city: 'Ghana', recommended: false },
      { code: 'IE', name: 'Ireland', city: 'Ireland', recommended: false },
      { code: 'IT', name: 'Italy', city: 'Italy', recommended: false },
      { code: 'JP', name: 'Japan', city: 'Japan', recommended: false },
      { code: 'KR', name: 'South Korea', city: 'South Korea', recommended: false },
      { code: 'MY', name: 'Malaysia', city: 'Malaysia', recommended: false },
      { code: 'MX', name: 'Mexico', city: 'Mexico', recommended: false },
      { code: 'NL', name: 'Netherlands', city: 'Netherlands', recommended: false },
      { code: 'NZ', name: 'New Zealand', city: 'New Zealand', recommended: false },
      { code: 'NO', name: 'Norway', city: 'Norway', recommended: false },
      { code: 'PE', name: 'Peru', city: 'Peru', recommended: false },
      { code: 'PH', name: 'Philippines', city: 'Philippines', recommended: false },
      { code: 'PT', name: 'Portugal', city: 'Portugal', recommended: false },
      { code: 'SG', name: 'Singapore', city: 'Singapore', recommended: false },
      { code: 'ZA', name: 'South Africa', city: 'South Africa', recommended: false },
      { code: 'ES', name: 'Spain', city: 'Spain', recommended: false },
      { code: 'SE', name: 'Sweden', city: 'Sweden', recommended: false },
      { code: 'TH', name: 'Thailand', city: 'Thailand', recommended: false },
      { code: 'GB', name: 'United Kingdom', city: 'United Kingdom', recommended: false },
      { code: 'US', name: 'United States', city: 'United States', recommended: false }
    ]
  }
  let firefoxPending = ''
  // An email starting with "robot" first gets Mozilla's "not a robot" picture, as small as Mozilla's.
  let firefoxCaptcha = false
  const MOCK_CAPTCHA =
    'data:image/svg+xml,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="150" height="50"><rect width="150" height="50" fill="#e8e8e8"/><text x="18" y="34" font-family="monospace" font-size="26" fill="#333" transform="rotate(-4 75 25)">aX7kQ</text></svg>')

  const emitState = () => listeners.state.forEach((l) => l(structuredClone(state)))
  const setStatus = (s: CoreStatus) => {
    status = s
    listeners.status.forEach((l) => l(s))
  }
  const log = (text: string) => {
    const line: LogLine = { time: Date.now(), level: 'info', text }
    logs.push(line)
    listeners.log.forEach((l) => l(line))
  }
  const sub = <T>(set: Set<Listener<T>>) => (cb: Listener<T>) => {
    set.add(cb)
    return () => set.delete(cb)
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  let proton: ProtonInfo = { installed: true, step: { state: 'idle' } }
  const protonListeners = new Set<Listener<ProtonInfo>>()
  const setProton = (p: ProtonInfo) => {
    proton = p
    protonListeners.forEach((l) => l(structuredClone(p)))
  }
  /** One entry per network, and one for the combined tunnel, like the real app. */
  const follow = () => {
    if (status.state !== 'running') return
    const s = state.servers.find((x) => x.id === state.selectedServerId)
    setStatus({ ...status, serverId: s?.id, hops: s?.way && (!s.way.hops.length ? [{ kind: 'opera' }] : s.way.hops.length === 1 && s.way.relay !== 'none' && localStorage.getItem('bridge.mockRelay') ? [{ kind: s.way.hops[0].kind === 'warp' ? 'opera' : 'warp' }, ...s.way.hops] : s.way.hops), warp: s?.engine === 'aether' || undefined, exit: undefined })
    setTimeout(() => status.state === 'running' && setStatus({ ...status, exit: { ip: '203.0.113.24', countryCode: 'DE', country: 'Germany', city: 'Frankfurt am Main' } }), 1200)
  }
  const ownWays: OwnWaysInfo = {}
  const dnsListeners = new Set<Listener<DnsFound>>()
  const prepareInfo = (): PrepareInfo => ({ servers: { ok: 4, of: 6 }, publicConfigs: { ok: 0, of: 0 }, bridges: state.preparedAt ? 5 : 0, ways: OWN_KINDS.filter((k) => ownWays[k]) })
  const selectWay = (hops: Hop[], relay?: Relay, chain = hops.length > 1) => {
    const kind = chain ? 'chain' : !hops.length ? 'emergency' : (hops[0].kind as FreeKind | OwnKind)
    const name = kind === 'chain' ? 'Advanced connection' : kind === 'emergency' ? 'Emergency mode' : WAY_NAMES[kind]
    let s = state.servers.find((x) => x.protocol === kind)
    if (!s) state.servers.unshift((s = { id: kind, name, protocol: kind, server: name, port: 0, link: `bridge://${kind}`, outbound: { type: kind } }))
    s.way = { hops, relay }
    state.selectedServerId = s.id
    state.settings.autoServer = false
    emitState()
    follow()
  }

  return {
    getState: async () => structuredClone(state),
    getStatus: async () => status,
    getLogs: async () => logs,
    importText: async () => ({ added: 0, errors: ['Mock backend cannot import'] }),
    importClipboard: async () => ({ added: 0, errors: ['Mock backend cannot import'] }),
    removeServer: async (id) => {
      state.servers = state.servers.filter((s) => s.id !== id)
      emitState()
    },
    setServerEngine: async (id, engine) => {
      const s = state.servers.find((x) => x.id === id)
      if (s) s.engine = engine
      emitState()
    },
    setServerThrough: async (id, through) => {
      const s = state.servers.find((x) => x.id === id)
      if (s) s.through = through
      emitState()
    },
    addWarpServer: async () => {
      let warp = state.servers.find((s) => s.engine === 'aether')
      if (!warp) {
        warp = { id: 'warp', name: 'Free WARP (Cloudflare)', protocol: 'warp', server: 'Cloudflare WARP', port: 0, link: 'warp://free', outbound: { type: 'warp' }, engine: 'aether', warp: { method: 'auto' } }
        state.servers.unshift(warp)
      }
      state.selectedServerId = warp.id
      state.settings.autoServer = false
      emitState()
      follow()
    },
    setWarpMethod: async (id, method) => {
      const s = state.servers.find((x) => x.id === id)
      if (s) s.warp = { method }
      emitState()
    },
    findWarpConfigs: async () => {
      await new Promise((r) => setTimeout(r, 2500))
      const base = { protocol: 'warp' as const, port: 443, outbound: { type: 'warp' as const }, engine: 'aether' as const }
      state.servers = state.servers.filter((s) => !s.warp?.peer)
      const at = state.servers.findIndex((s) => s.engine === 'aether') + 1
      state.servers.splice(
        at,
        0,
        { ...base, id: 'warp-h3', name: 'Free WARP · MASQUE over HTTP/3 · IR', server: '162.159.199.1', link: 'warp://h3@162.159.199.1:443', warp: { method: 'h3', peer: '162.159.199.1:443', exit: 'IR', readyMs: 3900, downMbps: 192, upMbps: 166 } },
        { ...base, id: 'warp-h2', name: 'Free WARP · MASQUE over HTTP/2 · IR', server: '162.159.198.183', link: 'warp://h2@162.159.198.183:443', warp: { method: 'h2', peer: '162.159.198.183:443', exit: 'IR', readyMs: 6800, downMbps: 96, upMbps: 135 } },
        { ...base, id: 'warp-gool', name: 'Free WARP · Gool (WARP in WARP) · DE', server: '162.159.198.131', link: 'warp://gool@162.159.198.131:443', warp: { method: 'gool', peer: '162.159.198.131:443', exit: 'DE', readyMs: 9400, downMbps: 62, upMbps: 22 } },
        { ...base, id: 'warp-got', name: 'From a friend', server: '162.159.198.65', link: 'bridge://warp?m=h2&p=162.159.198.65:443', warp: { method: 'h2', peer: '162.159.198.65:443', exit: 'DE', shared: true } }
      )
      emitState()
      return 4
    },
    diagnoseWarp: async (only) => {
      diagStopped = false
      const list = only?.length ? only : ['www.cloudflare.com', 'chatgpt.com', 'openai.com', 'stackoverflow.com', 'claude.ai', 'www.perplexity.ai', 'medium.com', 'www.coursera.org', 'www.indeed.com', 'hcaptcha.com', 'www.zendesk.com', 'www.fiverr.com', 'unpkg.com']
      // How each name fares on the pretend network: a few are cut the way Iran's firewall does.
      const fate = (n: string): WarpNameResult['state'] => (n === 'www.cloudflare.com' || n === 'claude.ai' || n === 'medium.com' ? 'cut' : n === 'unpkg.com' ? 'no-tunnel' : 'works')
      const d: WarpDiagnosis = {
        running: true,
        startedAt: Date.now(),
        checks: only?.length ? [] : (['internet', 'address', 'udp', 'hidden'] as const).map((id) => ({ id, state: 'waiting' })),
        names: list.map((name) => ({ name, state: 'waiting' })),
        current: warpName
      }
      const emit = () => {
        lastDiag = structuredClone(d)
        diagListeners.forEach((l) => l(structuredClone(d)))
      }
      emit()
      for (const c of d.checks) {
        c.state = 'running'
        emit()
        await wait(500)
        Object.assign(c, c.id === 'udp' ? { state: 'fail' } : { state: 'ok', ms: c.id === 'internet' ? 120 : c.id === 'hidden' ? 2100 : 95 })
        emit()
      }
      for (let i = 0; i < d.names.length && !diagStopped; i += 4) {
        const batch = d.names.slice(i, i + 4)
        for (const n of batch) n.state = 'running'
        emit()
        for (let p = 1; p <= 6 && !diagStopped; p++) {
          await wait(300)
          for (const n of batch) {
            const f = fate(n.name)
            if (f === 'no-tunnel') continue
            n.readyMs = 2400 + n.name.length * 120
            n.probes = p
            n.okProbes = f === 'cut' ? Math.min(p, 2) : p
          }
          emit()
        }
        for (const n of batch) {
          n.state = diagStopped ? 'waiting' : fate(n.name)
          if (n.state === 'cut') n.cutAfterS = 10
        }
        emit()
      }
      const works = d.names.filter((n) => n.state === 'works').map((n) => n.name)
      if (works.length) warpWorking = [...works, ...warpWorking.filter((n) => !d.names.some((x) => x.name === n))]
      if (!warpChosen && works.length && !only?.length) warpName = works[0]
      d.current = warpName
      d.running = false
      d.finishedAt = Date.now()
      if (diagStopped) d.error = 'Stopped'
      emit()
      return structuredClone(d)
    },
    stopWarpDiagnosis: async () => {
      diagStopped = true
    },
    getWarpNames: async () => ({ current: warpName, chosen: warpChosen, last: lastDiag, working: warpWorking, fast: warpFast?.name === warpName ? warpFast : undefined }),
    setWarpName: async (name) => {
      warpChosen = !!name
      warpName = name || warpWorking[0] || 'chatgpt.com'
      return { current: warpName, chosen: warpChosen, last: lastDiag, working: warpWorking, fast: warpFast?.name === warpName ? warpFast : undefined }
    },
    findWarpNames: async (extra) => {
      diagStopped = false
      const pool = [...(extra ?? []), 'www.chess.com', 'chatgpt.com', 'stackoverflow.com', 'www.riotgames.com', 'openai.com', 'claude.ai', 'www.perplexity.ai', 'medium.com', 'superuser.com', 'serverfault.com', 'askubuntu.com', 'www.shopify.com', 'discord.com', 'www.quora.com', 'sora.com', 'poe.com']
      // The pretend firewall: resets some names at the TLS check, cuts others in the tunnel.
      const reset = ['www.shopify.com', 'discord.com', 'www.quora.com']
      const cut = ['claude.ai', 'medium.com', 'poe.com']
      const d: WarpDiagnosis = { running: true, startedAt: Date.now(), checks: [{ id: 'internet', state: 'ok', ms: 120 }, { id: 'udp', state: 'fail' }, { id: 'hidden', state: 'ok', ms: 2100 }], names: [], current: warpName, finder: { total: pool.length, checked: 0, passed: 0 } }
      const emit = () => {
        lastDiag = structuredClone(d)
        diagListeners.forEach((l) => l(structuredClone(d)))
      }
      for (const name of pool) {
        if (diagStopped) break
        await wait(120)
        d.finder!.checked++
        if (!reset.includes(name)) {
          d.finder!.passed++
          d.names.push({ name, state: 'waiting' })
        }
        emit()
      }
      for (let i = 0; i < d.names.length && !diagStopped; i += 4) {
        const batch = d.names.slice(i, i + 4)
        for (const n of batch) n.state = 'running'
        for (let p = 1; p <= 4 && !diagStopped; p++) {
          await wait(300)
          for (const n of batch) Object.assign(n, { ipv6: n.name === 'www.chess.com' || undefined, readyMs: 2000 + n.name.length * 100, probes: p, okProbes: cut.includes(n.name) ? Math.min(p, 1) : p })
          emit()
        }
        for (const n of batch) {
          n.state = diagStopped ? 'waiting' : cut.includes(n.name) ? 'cut' : 'works'
          if (n.state === 'cut') n.cutAfterS = 5
        }
        emit()
      }
      const works = d.names.filter((n) => n.state === 'works').map((n) => n.name)
      const tested = d.names.filter((n) => n.state !== 'waiting').map((n) => n.name)
      warpWorking = [...works, ...warpWorking.filter((n) => !tested.includes(n))]
      if (!warpChosen && works.length) warpName = works[0]
      Object.assign(d, { current: warpName, running: false, finishedAt: Date.now(), error: diagStopped ? 'Stopped' : undefined })
      emit()
      return structuredClone(d)
    },
    // Firefox VPN: a pretend sign-in that asks for an emailed code, then one account with a monthly cap.
    firefoxInfo: async () => structuredClone(firefox),
    firefoxSignIn: async (email) => {
      await wait(1200)
      firefoxPending = email
      firefoxCaptcha = /^robot/i.test(email)
      if (firefoxCaptcha) return { id: 'f1', step: 'need_captcha', captcha: MOCK_CAPTCHA }
      return { id: 'f1', step: 'need_email_code', message: `Mozilla sent a code to ${email}` }
    },
    firefoxSignInStep: async (id) => (firefoxCaptcha ? { id, step: 'need_captcha', captcha: MOCK_CAPTCHA } : { id, step: firefoxPending ? 'need_email_code' : 'done' }),
    firefoxSignInAnswer: async (id, value) => {
      await wait(1500)
      if (firefoxCaptcha) {
        firefoxCaptcha = false
        return { id, step: 'need_email_code', message: `Mozilla sent a code to ${firefoxPending}` }
      }
      if (!/^\d{6}$/.test(value.trim())) return { id, step: 'need_email_code', error: 'That code is not right' }
      firefox.accounts.push({ id: `a${firefox.accounts.length + 1}`, email: firefoxPending, status: 'ready', active: !firefox.accounts.length, unlimited: false, limitBytes: 50 * 1024 ** 3, remainingBytes: (firefox.accounts.length ? 0.3 : 0.82) * 50 * 1024 ** 3, resetAt: new Date(Date.now() + 23 * 86400_000).toISOString() })
      firefoxPending = ''
      return { id, step: 'done' }
    },
    firefoxSignInCancel: async () => {
      firefoxPending = ''
    },
    firefoxPingLocations: async () => {
      await wait(2500)
      firefox.locations.forEach((l) => (l.pingMs = Math.random() < 0.05 ? -1 : Math.round(80 + Math.random() * 280)))
      return structuredClone(firefox)
    },
    firefoxRemoveAccount: async (id) => {
      firefox.accounts = firefox.accounts.filter((a) => a.id !== id)
    },
    addFirefoxServer: async () => {
      let ff = state.servers.find((s) => s.firefox)
      if (!ff) {
        ff = { id: 'firefox', name: 'Firefox VPN', protocol: 'firefox', server: 'Firefox VPN', port: 0, link: 'firefox://vpn', outbound: { type: 'firefox' }, firefox: {} }
        state.servers.unshift(ff)
      }
      state.selectedServerId = ff.id
      state.settings.autoServer = false
      emitState()
      follow()
    },
    setFirefoxLocation: async (code) => {
      const ff = state.servers.find((s) => s.firefox)
      if (ff) ff.firefox = { ...ff.firefox, location: code.toUpperCase() || undefined }
      emitState()
    },
    setFirefoxPsiphon: async (choice) => {
      const ff = state.servers.find((s) => s.firefox)
      if (ff) ff.firefox = { ...ff.firefox, psiphon: choice || undefined }
      emitState()
    },
    forgetWarpName: async (name) => {
      warpWorking = warpWorking.filter((n) => n !== name)
      if (warpName === name) [warpName, warpChosen] = [warpWorking[0] ?? 'chatgpt.com', false]
      return { current: warpName, chosen: warpChosen, last: lastDiag, working: warpWorking, fast: warpFast?.name === warpName ? warpFast : undefined }
    },
    onWarpDiagnosis: sub(diagListeners),
    onFirefoxInfo: () => () => undefined,
    useFreeWay: async (kind, location) => selectWay([{ kind, location: location || undefined }]),
    useEmergency: async () => selectWay([], undefined, false),
    useAutoFree: async () => {
      let s = state.servers.find((x) => x.protocol === 'autofree')
      if (!s) state.servers.unshift((s = { id: 'autofree', name: 'Auto connection', protocol: 'autofree', server: 'Auto connection', port: 0, link: 'bridge://free-auto', outbound: { type: 'autofree' }, way: { hops: [] } }))
      state.selectedServerId = s.id
      state.settings.autoServer = false
      emitState()
    },
    useOwnWay: async (kind) => selectWay([{ kind }], 'none'),
    getOwnWays: async () => structuredClone(ownWays),
    setFriend: async (link) => {
      if (!link.startsWith('psiphon://pair/')) throw new Error("This isn't a pairing link from Conduit")
      ownWays.friend = { name: 'Sara' }
      return structuredClone(ownWays)
    },
    setGoogle: async () => {
      ownWays.google = { scripts: 1, trusted: ownWays.google?.trusted ?? false }
      return structuredClone(ownWays)
    },
    setGoogleCert: async (install) => {
      if (ownWays.google) ownWays.google.trusted = install
      return structuredClone(ownWays)
    },
    setDns: async () => {
      ownWays.dns = { domain: 't.example.com', link: 'bridge://dns/mock' }
      return structuredClone(ownWays)
    },
    removeOwnWay: async (kind) => {
      delete ownWays[kind]
      state.servers = state.servers.filter((s) => s.protocol !== kind)
      emitState()
      return structuredClone(ownWays)
    },
    copyGoogleScript: async () => undefined,
    makeCloudServer: async (_token, domain) => {
      await wait(1500)
      return { host: domain || 'site-1a2b3c4d5e.example.workers.dev', shared: !domain }
    },
    copyDnsScript: async () => undefined,
    findDns: async (near) => {
      const total = near ? 4000 : 60
      for (let tried = 0; tried < total; tried += total / 10) {
        dnsListeners.forEach((l) => l({ tried: Math.round(tried), total, found: Math.floor((tried / total) * 4) }))
        await wait(300)
      }
      if (ownWays.dns) ownWays.dns.resolvers = 4
      return { tried: total, total, found: 4 }
    },
    onDnsFound: sub(dnsListeners),
    getPrepareInfo: async () => prepareInfo(),
    prepare: async () => {
      for (const step of ['servers', 'bridges', 'ping'] as const) {
        state.preparing = step
        emitState()
        await wait(1200)
      }
      delete state.preparing
      state.preparedAt = Date.now()
      emitState()
      return prepareInfo()
    },
    saveKit: async () => ({ folder: 'E:\\', installer: true }),
    openKit: async () => ({ servers: 3, publicConfigs: 8, bridges: 12, ways: ['dns'] }),
    useAdvanced: async (hops, relay) => selectWay(hops, relay, true),
    protonInfo: async () => structuredClone(proton),
    protonSignIn: async (user, _password, _via) => {
      setProton({ ...proton, step: { state: 'routing', via: 'WARP' } })
      await wait(1200)
      setProton({ ...proton, step: { state: 'working' } })
      await wait(800)
      setProton({ installed: true, user, step: { state: 'idle' } })
    },
    protonCode: async () => setProton({ ...proton, step: { state: 'working' } }),
    protonCancel: async () => setProton({ ...proton, step: { state: 'idle' } }),
    protonSignOut: async () => setProton({ installed: true, step: { state: 'idle' } }),
    onProtonInfo: sub(protonListeners),
    freePlaces: async (kind) => {
      await wait(400)
      if (kind === 'proton') return proton.user ? ['NL', 'US', 'JP', 'RO', 'PL'].map((c) => ({ code: c, country: c, name: c })) : []
      if (kind === 'vpngate') return ['JP', 'KR', 'US', 'RU', 'TH', 'VN', 'DE', 'LT'].map((c) => ({ code: c, country: c, name: c }))
      return kind === 'opera'
        ? [{ code: 'EU', name: 'Europe' }, { code: 'AM', name: 'Americas' }, { code: 'AS', name: 'Asia' }]
        : [
            { code: 'fr-prs', country: 'FR', name: 'Paris' },
            { code: 'nl', country: 'NL', name: 'Amsterdam' },
            { code: 'sg', country: 'SG', name: 'Singapore' },
            { code: 'gb-lnd', country: 'GB', name: 'London' },
            { code: 'us-va', country: 'US', name: 'Virginia' },
            { code: 'us-or', country: 'US', name: 'Oregon' }
          ]
    },
    getTorBridges: async () => ({ own: torBridges }),
    setTorBridges: async (text) => ({ own: (torBridges = text.split('\n').map((l) => l.trim()).filter(Boolean)) }),
    testTorBridges: async () => {
      await wait(1500)
      return { own: torBridges, answered: [{ line: 'obfs4 192.0.2.4:443 AAAA', ms: 180 }, { line: 'webtunnel 192.0.2.9:443 BBBB', ms: 420 }] }
    },
    // The pretend network: VeePN is blocked, Tor gets cut, WARP inside Opera is best.
    testWays: async () => {
      wayStopped = false
      const tries: WayTry[] = waysToTest(false).map((hops) => ({ hops, state: 'waiting' }))
      const test: WayTest = { running: true, startedAt: Date.now(), tries }
      const emit = () => ((wayTest = structuredClone(test)), wayListeners.forEach((l) => l(structuredClone(test))))
      const sites = (bad: number): WayTry['sites'] => ['YouTube', 'Telegram', 'Instagram', 'ChatGPT', 'Discord'].map((name, i) => ({ name, state: i === 3 && bad ? 'refused' : 'ok' }))
      emit()
      for (const [i, x] of tries.entries()) {
        if (wayStopped) break
        if (x.state !== 'waiting') continue
        x.state = 'connecting'
        emit()
        await wait(150)
        const kind = x.hops[x.hops.length - 1].kind
        if (kind === 'veepn') Object.assign(x, { state: 'fail', error: 'no server answered' })
        else {
          Object.assign(x, { state: 'measuring', readyMs: 1500, pingMs: 60 + i * 34, sites: sites(+(i === 0)), udp: kind !== 'opera' && kind !== 'tor', exit: i === 0 ? 'IR' : 'NL' })
          emit()
          await wait(120)
          Object.assign(x, { mbps: Math.round(900 / (1 + i)) / 10 + (i === 13 ? 85 : 0), upMbps: Math.round(300 / (1 + i)) / 10, state: 'holding' })
          emit()
          await wait(120)
          Object.assign(x, { probes: 22, lost: i === 2 ? 2 : 0, jitterMs: 12, state: kind === 'tor' ? 'cut' : 'ok' })
        }
        emit()
      }
      if (!wayStopped) {
        test.best = bestWay(tries)
        test.step = 'confirm'
        emit()
        await wait(1200)
        test.confirmed = true
      }
      Object.assign(test, { running: false, step: undefined, finishedAt: Date.now() })
      emit()
      const best = test.best === undefined ? undefined : tries[test.best]
      if (best && best.hops.length > 1) selectWay(best.hops)
      return structuredClone(test)
    },
    stopWayTest: async () => void (wayStopped = true),
    getWayTest: async () => wayTest,
    onWayTest: sub(wayListeners),
    // The pretend network: UDP is blocked, the split ClientHello is a little faster, openai.com gets cut.
    findWarpSpeed: async () => {
      diagStopped = false
      const names = warpWorking.slice(0, 3)
      const f: WarpSpeedFind = {
        running: true,
        startedAt: Date.now(),
        tries: names.flatMap((name, i) => [
          { method: 'h2' as const, name, state: 'waiting' as const },
          { method: 'h2-fragment' as const, name, state: 'waiting' as const },
          ...(i === 0 ? (['h2-hidden', 'h3', 'wireguard'] as const).map((method) => ({ method, name, state: 'waiting' as const })) : [])
        ])
      }
      const emit = () => {
        lastSpeed = structuredClone(f)
        warpSpeedListeners.forEach((l) => l(structuredClone(f)))
      }
      const runAll = async () => {
        for (const x of f.tries) {
          if (diagStopped) break
          if (x.state !== 'waiting') continue
          x.state = 'running'
          emit()
          await wait(600)
          if (x.method === 'h3') {
            x.state = 'no-tunnel'
            emit()
            continue
          }
          x.peer = `162.159.198.${1 + Math.floor(Math.random() * 3)}:443`
          x.pingMs = 180 + Math.round(Math.random() * 120)
          const top = (x.method === 'h2-fragment' ? 14 : 9) + Math.random() * 6
          for (let k = 1; k <= 4 && !diagStopped; k++) {
            await wait(250)
            x.mbps = Math.round(top * (k / 4) * 10) / 10
            emit()
          }
          x.state = diagStopped ? 'waiting' : x.name === 'openai.com' ? 'cut' : 'ok'
          emit()
        }
      }
      emit()
      await runAll()
      const fastest = () => f.tries.filter((x) => x.state === 'ok').sort((a, b) => (b.mbps ?? 0) - (a.mbps ?? 0))[0]
      const first = fastest()
      if (first && !diagStopped) {
        f.tries.push({ method: first.method, name: first.name, state: 'waiting', again: true }, { method: first.method, name: first.name, state: 'waiting', again: true })
        await runAll()
      }
      const best = fastest()
      if (diagStopped) f.error = 'Stopped'
      else if (best) {
        f.best = { method: best.method, name: best.name, peer: best.peer!, mbps: best.mbps!, at: Date.now() }
        warpFast = f.best
        warpName = best.name
        warpChosen = false
      }
      Object.assign(f, { running: false, finishedAt: Date.now() })
      emit()
      return structuredClone(f)
    },
    getWarpSpeed: async () => lastSpeed,
    onWarpSpeed: sub(warpSpeedListeners),
    forgetWarpSpeed: async () => {
      warpFast = undefined
      return { current: warpName, chosen: warpChosen, last: lastDiag, working: warpWorking }
    },
    shareWarp: async (id) => {
      await new Promise((r) => setTimeout(r, 1500))
      const link = `bridge://warp?m=${state.servers.find((s) => s.id === id)?.warp?.method}&a=preview`
      await navigator.clipboard?.writeText(link).catch(() => undefined)
      return link
    },
    selectServer: async (id) => {
      state.settings.autoServer = id === 'auto'
      if (id === 'auto') {
        const best = state.servers.filter((s) => (s.latency ?? -1) >= 0).sort((a, b) => a.latency! - b.latency!)[0]
        if (best) state.selectedServerId = best.id
      } else state.selectedServerId = id
      emitState()
      follow()
    },
    testLatency: async (ids) => {
      const targets = state.servers.filter((s) => s.engine !== 'aether' && (!ids || ids.includes(s.id)))
      state.pinging = targets.map((s) => s.id)
      emitState()
      await wait(2200)
      targets.forEach((s) => (s.latency = Math.random() < 0.2 ? -1 : Math.round(100 + Math.random() * 900)))
      state.pinging = []
      emitState()
    },
    setWarpKey: async (key) => {
      await new Promise((r) => setTimeout(r, 1200))
      if (!/^[A-Za-z0-9]{8}(-[A-Za-z0-9]{8}){2}$/.test(key.trim())) throw new Error("That doesn't look like a WARP+ key. It has three groups of eight letters and digits, like AAAAAAAA-BBBBBBBB-CCCCCCCC")
      state.warpPlus = { accountType: 'unlimited', at: Date.now() }
      emitState()
    },
    clearWarpKey: async () => {
      delete state.warpPlus
      emitState()
    },
    addPublicConfigs: async () => {
      const id = 'public'
      if (!state.subscriptions.some((s) => s.id === id)) state.subscriptions.push({ id, name: 'Public configs', url: '', public: true })
      for (const publicStatus of [{ step: 'download' as const }, { step: 'test' as const, n: 387 }, { step: 'measure' as const, n: 36 }, { step: 'speed' as const, n: 16 }]) {
        state.publicStatus = publicStatus
        emitState()
        await new Promise((r) => setTimeout(r, 1200))
      }
      state.publicStatus = undefined
      state.servers = state.servers.filter((s) => s.subscriptionId !== id)
      const base = { port: 443, link: '', outbound: { type: 'vless' as const }, protocol: 'vless' as const, subscriptionId: id, engine: 'sing-box' as const }
      state.servers.push(
        { ...base, id: 'pub1', name: 'Public 1', server: '203.0.113.21', latency: 240, publicConfig: { downMbps: 38, upMbps: 12, exit: 'DE', jitterMs: 30, probes: 12, lost: 0, sites: { ok: 5, of: 5 } } },
        { ...base, id: 'pub2', name: 'Public 2', server: '203.0.113.22', latency: 310, publicConfig: { downMbps: 21, upMbps: 0, exit: 'NL', jitterMs: 80, probes: 12, lost: 1, sites: { ok: 4, of: 5 } } },
        { ...base, id: 'pub3', name: 'Public 3', server: '198.51.100.7', latency: 402, publicConfig: { exit: 'US' } }
      )
      Object.assign(state.subscriptions.find((s) => s.id === id)!, { updatedAt: Date.now() })
      emitState()
      return { added: 3, errors: [] }
    },
    addSubscription: async () => ({ added: 0, errors: ['Mock backend cannot fetch'] }),
    updateSubscription: async () => ({ added: 0, errors: [] }),
    removeSubscription: async (id) => {
      state.subscriptions = state.subscriptions.filter((s) => s.id !== id)
      emitState()
    },
    updateSettings: async (patch) => {
      Object.assign(state.settings, patch)
      emitState()
    },
    saveAppRule: async (rule) => {
      const i = state.appRules.findIndex((r) => r.id === rule.id)
      if (i >= 0) state.appRules[i] = rule
      else state.appRules.push(rule)
      emitState()
    },
    removeAppRule: async (id) => {
      state.appRules = state.appRules.filter((r) => r.id !== id)
      emitState()
    },
    setVpnSites: async (sites) => {
      state.vpnSites = sites
      emitState()
    },
    listProcesses: async () => [
      { name: 'Discord.exe', path: 'C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0\\Discord.exe' },
      { name: 'Code.exe', path: 'C:\\Program Files\\Microsoft VS Code\\Code.exe' },
      { name: 'firefox.exe', path: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' }
    ],
    pickExe: async () => ({ name: 'example.exe', path: 'C:\\Apps\\example.exe' }),
    connect: async () => {
      // Like the real app: a few steps the Dashboard shows while connecting.
      const connectingAt = Date.now()
      const single = state.servers.find((s) => s.id === state.selectedServerId)?.way
      const anyWay = single && !single.hops.length
      const emergency: EmergencyTry[] = []
      for (const kind of anyWay ? (['warp', 'psiphon', 'opera'] as const) : []) {
        const x: EmergencyTry = { hops: [{ kind }], state: 'trying' }
        emergency.push(x)
        setStatus({ state: 'starting', mode: state.settings.mode, serverId: state.selectedServerId, connectingAt, emergency: structuredClone(emergency), progress: `Trying every way: ${WAY_NAMES[kind]}`, hops: x.hops })
        await wait(1500)
        if (status.state !== 'starting') return
        x.state = kind === 'opera' ? 'on' : 'failed'
      }
      // A single way tries its relays one after the other (localStorage "bridge.mockRelay").
      const tried: [string, Hop[] | undefined][] = single?.hops.length === 1 && single.relay !== 'none' && localStorage.getItem('bridge.mockRelay')
        ? [[`Connecting to ${WAY_NAMES[single.hops[0].kind as 'tor']}`, single.hops], ...(['warp', 'opera'] as const).filter((k) => k !== single.hops[0].kind).map((kind): [string, Hop[]] => [`Switching the relay: connecting ${WAY_NAMES[single.hops[0].kind as 'tor']} through ${WAY_NAMES[kind]}`, [{ kind }, ...single.hops]])]
        : anyWay ? [['Starting the VPN adapter', [{ kind: 'opera' }]]] : [single?.hops.length === 1 ? `Connecting to ${WAY_NAMES[single.hops[0].kind as 'tor']}` : 'Checking your network', 'Starting the VPN adapter'].map((p) => [p, single?.hops])
      for (const [progress, hops] of tried) {
        setStatus({ state: 'starting', mode: state.settings.mode, serverId: state.selectedServerId, connectingAt, progress, hops, emergency: anyWay ? emergency : undefined })
        await wait(1200)
        // Cancelled (Disconnect while connecting), like the real app.
        if (status.state !== 'starting') return
      }
      // A server whose name says "Fail" (or localStorage "bridge.mockFail") shows the failed-connect state.
      if (state.servers.find((s) => s.id === state.selectedServerId)?.name.includes('Fail') || localStorage.getItem('bridge.mockFail')) {
        setStatus({ state: 'stopped', error: 'Free WARP could not connect on this network. Gool: no working gateway within 75 s; MASQUE over HTTP/2: stopped (exit code 1)' })
        throw new Error('Free WARP could not connect on this network')
      }
      const now = Date.now()
      setStatus({
        state: 'running',
        mode: state.settings.mode,
        serverId: state.selectedServerId,
        startedAt: now,
        proxyPort: 2080,
        lan: state.settings.lanShare ? { addresses: ['192.168.1.20'], port: 2081 } : undefined,
        warp: state.servers.find((s) => s.id === state.selectedServerId)?.engine === 'aether' || undefined,
        // Through Firefox VPN: localStorage "bridge.mockFirefox" = all shows it with all the traffic inside.
        warpFirefox: state.servers.find((s) => s.id === state.selectedServerId)?.engine === 'aether' && state.settings.warpPsiphon === 'firefox' ? (localStorage.getItem('bridge.mockFirefox') === 'all' ? 'all' : 'start') : undefined,
        firefoxPsiphon: state.servers.find((s) => s.id === state.selectedServerId)?.firefox?.psiphon ? (localStorage.getItem('bridge.mockFirefox') === 'failed' ? 'failed' : 'on') : undefined,
        hops: tried[tried.length - 1][1],
        emergency: anyWay ? emergency : undefined,
        otherTunnels: ['EZConnect (Wintun Userspace Tunnel)'],
        health: { server: { ok: true, latency: 412, checkedAt: now }, internet: { ok: true, latency: 96, checkedAt: now } }
      })
      log('Mock: connected')
      // Like the real app: the exit location arrives a moment after connecting.
      setTimeout(() => setStatus({ ...status, exit: { ip: '203.0.113.24', countryCode: 'DE', country: 'Germany', city: 'Frankfurt am Main' } }), 1500)
      total = { up: 0, down: 0 }
      timer = setInterval(() => {
        const up = Math.random() * 60_000
        const down = Math.random() * 900_000
        total.up += up
        total.down += down
        const stats: TrafficStats = {
          upSpeed: up,
          downSpeed: down,
          upTotal: total.up,
          downTotal: total.down,
          apps: [
            { path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', name: 'chrome.exe', upload: total.up * 0.6, download: total.down * 0.7, connections: 12, route: 'vpn' },
            { path: 'C:\\Users\\me\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe', name: 'Telegram.exe', upload: total.up * 0.3, download: total.down * 0.2, connections: 3, route: 'vpn' },
            { path: 'C:\\Program Files (x86)\\Steam\\steam.exe', name: 'steam.exe', upload: total.up * 0.1, download: total.down * 0.1, connections: 0, route: 'direct' }
          ]
        }
        listeners.stats.forEach((l) => l(stats))
      }, 1000)
    },
    disconnect: async () => {
      clearInterval(timer)
      setStatus({ state: 'stopped' })
      log('Mock: disconnected')
    },
    // Alternates between healthy and "server down" so both states can be seen in the UI.
    checkHealth: async () => {
      await wait(600)
      const now = Date.now()
      // localStorage "bridge.mockHealthy" keeps the server healthy (for screenshots).
      const down = status.health?.server?.ok && !localStorage.getItem('bridge.mockHealthy')
      setStatus({
        ...status,
        health: {
          server: down ? { ok: false, error: 'No response (timeout)', checkedAt: now } : { ok: true, latency: 380 + Math.round(Math.random() * 90), checkedAt: now },
          internet: { ok: true, latency: 80 + Math.round(Math.random() * 25), checkedAt: now }
        }
      })
    },
    getSpeedTest: async () => speedTest,
    runSpeedTest: async () => {
      speedAborted = false
      const setSpeed = (s: SpeedTestStatus) => {
        speedTest = s
        speedListeners.forEach((l) => l(s))
      }
      const steps = [['adapter', 'download', 41], ['adapter', 'upload', 12], ['core', 'download', 86], ['core', 'upload', 14]] as const
      for (const [path, phase, value] of steps) {
        for (let i = 0; i < 4 && !speedAborted; i++) {
          setSpeed({ running: true, path, phase, mbps: value * (0.8 + Math.random() * 0.3) })
          await wait(350)
        }
      }
      if (speedAborted) return setSpeed({ running: false, result: speedTest.result })
      setSpeed({
        running: false,
        result: {
          adapter: { downMbps: 41.2, upMbps: 11.8, usedBytes: 41_000_000 },
          core: { downMbps: 86.4, upMbps: 13.9, usedBytes: 72_000_000 },
          serverName: state.servers.find((s) => s.id === state.selectedServerId)?.name ?? '',
          mode: state.settings.mode,
          tunStack: state.settings.tunStack,
          tunMtu: state.settings.tunMtu,
          at: Date.now()
        }
      })
    },
    stopSpeedTest: async () => {
      speedAborted = true
    },
    onSpeedTest: sub(speedListeners),
    findMtu: async () => {
      await wait(1500)
      return { pathMtu: 1492, target: '1.1.1.1', recommended: 1412 }
    },
    // ?linux shows the window as it is on Linux, before the permission is given.
    platform: linux ? 'linux' : 'win32',
    systemProxySupported: async () => true,
    isAdmin: async () => admin,
    relaunchAsAdmin: async () => {
      admin = true
    },
    perAppDriver: async () => perAppDriver,
    installPerAppDriver: async () => {
      await wait(2500)
      return (perAppDriver = true)
    },
    onState: sub(listeners.state),
    onStatus: sub(listeners.status),
    onStats: sub(listeners.stats),
    onLogs: (cb) => sub(listeners.log)((l) => cb([l])),
    onResync: () => () => undefined,
    getUpdate: async () => update,
    checkUpdate: async () => {
      setUpdate({ ...update, state: 'checking' })
      await wait(800)
      setUpdate({ ...update, state: 'available', checkedAt: Date.now() })
    },
    installUpdate: async () => {
      for (let p = 0; p <= 1; p += 0.1) {
        setUpdate({ ...update, state: 'downloading', progress: p })
        await wait(250)
      }
      setUpdate({ ...update, state: 'installing', progress: 1 })
    },
    openUpdatePage: async () => undefined,
    onUpdate: sub(listeners.update)
  }
}
