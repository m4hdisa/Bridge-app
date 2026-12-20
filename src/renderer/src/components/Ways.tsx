// The free ways in, drawn the same everywhere: an icon and a name per network, the path a connection
// takes, and the rows of the Servers page. The full test is in WayTest.tsx, the advanced connection in Advanced.tsx.
import { useEffect, useState, type ReactNode } from 'react'
import { Check, ChevronDown, FileCode2, Globe, HeartHandshake, LifeBuoy, LoaderCircle, Monitor, Network, Server } from 'lucide-react'
import { PSIPHON_REGIONS, WARP_FIREFOX, WARP_FULL_SPEED, WARP_FULL_SPEED_REGIONS, type HealthCheck, type ServerProfile, type TorBridges, type WayPlace } from '../../../shared/types'
import { WAY_NAMES, type FreeKind, type Hop, type WayKind, type WayTest, type WayTry } from '../../../shared/ways'
import { api, type PageProps } from '../App'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { byPing, CloudflareMark, countryName, FASTEST, FirefoxMark, FOX, LatencyPill, PsiphonMark, RoundFlag, LanternMark, ProtonMark, TorMark, VeepnMark } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import onevpnLogo from '@/assets/logos/onevpn.png'

// ---------- names and icons ----------

/** Of the box a network's icon stands in. */
export const COLOR: Record<WayKind, string> = {
  warp: '#F38020',
  firefox: '#9059FF',
  opera: '#FA3A4B',
  lantern: '#00BCD4',
  proton: '#6D4AFF',
  veepn: '#20DF9E',
  onevpn: '#2D7FF9',
  vpngate: '#2BB3C0',
  tor: '#A06BE0',
  psiphon: '#A3A9B5',
  server: '#4C8DFF',
  friend: '#E17AA6',
  google: '#4CB36B',
  dns: '#D98A5B'
}

/** The networks' logos; for Opera and VPN Gate, which have none to use here, simple marks of Bridge's own. */
export function WayIcon({ kind, small, className }: { kind: WayKind; small?: boolean; className?: string }) {
  const size = small ? 'size-4' : 'size-5'
  if (kind === 'warp') return <CloudflareMark className={cn(small ? 'h-2.5! w-4!' : 'h-4! w-6!', className)} />
  if (kind === 'firefox') return <FirefoxMark className={cn(small ? 'size-4' : 'size-6', className)} />
  if (kind === 'veepn') return <VeepnMark className={cn(small ? 'size-4' : 'size-6', className)} />
  // 1VPN's own logo, only to say which network is meant; it belongs to 1VPN.
  if (kind === 'onevpn') return <img src={onevpnLogo} alt="" aria-hidden draggable={false} className={cn('inline-block shrink-0 rounded-md select-none', small ? 'size-4' : 'size-6', className)} />
  if (kind === 'psiphon') return <PsiphonMark className={cn(small ? 'size-4' : 'size-5', className)} />
  if (kind === 'tor') return <TorMark className={cn(small ? 'size-4' : 'size-5', className)} />
  if (kind === 'lantern') return <LanternMark className={cn(small ? 'size-4' : 'size-5', className)} />
  if (kind === 'proton') return <ProtonMark className={cn(small ? 'size-4' : 'size-5', className)} />
  const props = { className: cn(size, 'shrink-0', className), style: { color: COLOR[kind] } }
  if (kind === 'opera')
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...props}>
        <ellipse cx="12" cy="12" rx="8" ry="9" fill="none" stroke="currentColor" strokeWidth="4" />
      </svg>
    )
  if (kind === 'vpngate')
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden {...props}>
        <path d="M3.5 5.5h17M6 9.5h12M8 5.5V20M16 5.5V20" />
      </svg>
    )
  const Icon = kind === 'friend' ? HeartHandshake : kind === 'google' ? FileCode2 : kind === 'dns' ? Network : Server
  return <Icon {...props} />
}

/** An icon in a box tinted with its network's colour: the same on the Servers page and in the Dashboard's list. */
export function IconTile({ color, className, children }: { color: string; className?: string; children: ReactNode }) {
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', className)} style={{ background: `color-mix(in oklab, ${color} 14%, transparent)` }}>
      {children}
    </span>
  )
}

export function hopName(hop: Hop, servers?: ServerProfile[]): string {
  if (hop.kind !== 'server') return t(WAY_NAMES[hop.kind])
  return servers?.find((s) => s.id === hop.serverId)?.name ?? t('Your server')
}

/** "WARP → Opera", left to right in both languages, like the order the traffic takes. */
export function HopsLabel({ hops, servers }: { hops: Hop[]; servers?: ServerProfile[] }) {
  return (
    <span dir="ltr" className="inline-flex min-w-0 items-center gap-1.5">
      {hops.map((h, i) => (
        <span key={i} className="inline-flex min-w-0 items-center gap-1.5">
          {i > 0 && <span className="text-muted-foreground">→</span>}
          <span className="truncate">{hopName(h, servers)}</span>
        </span>
      ))}
    </span>
  )
}

// ---------- the path, as a picture ----------

export type PathState = 'idle' | 'connecting' | 'on'

/** One stop on the way: its picture, its name (or a choice) and one line on what it is. */
export interface PathStop {
  icon: ReactNode
  name: ReactNode
  note?: ReactNode
  /** How many tunnels traffic is in on the stretch that leads here. */
  depth?: number
  /** Traffic enters or leaves a tunnel here. */
  tunnel?: boolean
  /** Not settled yet, or not there. */
  dashed?: boolean
}

/**
 * One stretch of the way. Grey before connecting, outside any tunnel dotted; while connecting a blue light
 * runs along it, away from this computer; connected, the whole way is Bridge's blue, the last stretch too,
 * and still (a light running for hours kept the window drawing all the time). Each stretch's light starts a
 * little after the one before, so it seems to travel the whole way.
 */
function Leg({ depth, state, index }: { depth: number; state: PathState; index: number }) {
  const on = state === 'on'
  if (!depth && !on) return <span className={cn('absolute inset-x-1 top-1/2 -mt-px h-0.5 bg-[radial-gradient(circle,currentColor_1px,transparent_1.2px)] bg-[length:7px_2px] bg-repeat-x', state === 'connecting' ? 'text-brand/50' : 'text-muted-foreground/50')} />
  return (
    <span className={cn('absolute inset-x-1 top-1/2 h-0.5 -translate-y-1/2 overflow-hidden rounded-full transition-colors duration-500', on ? 'bg-brand' : state === 'connecting' ? 'bg-brand/25' : 'bg-muted-foreground/25')}>
      {state === 'connecting' && (
        <span
          className="animate-path-flow absolute inset-y-0 w-1/2 bg-[linear-gradient(90deg,transparent,var(--brand),transparent)]"
          style={{ animationDelay: `${index * 0.45}s` }}
        />
      )}
    </span>
  )
}

/**
 * The way from this computer to the sites. Every picture of it is this one: with names on the Dashboard and
 * in the full test, with choices in the advanced connection. `direct` is what doesn't go through the tunnels,
 * written on the line over the top.
 */
export function Path({ stops, state, direct, className }: { stops: PathStop[]; state: PathState; direct?: { on: boolean; label: ReactNode }; className?: string }) {
  return (
    <div className={cn('@container', className)}>
      <div className="[--gap:0.5rem] @min-[34rem]:[--gap:1rem]">
        {direct && (
          // From over the first picture to over the last, with square shoulders like every box here.
          <div className="relative h-11" style={{ marginInline: `calc((100% - ${stops.length - 1} * var(--gap)) / ${stops.length * 2})` }}>
            <span className={cn('border-muted-foreground absolute inset-x-0 top-3.5 bottom-2 rounded-t-xl border border-b-0 border-dashed transition-opacity', direct.on ? 'opacity-35' : 'opacity-12')} aria-hidden />
            <span className="absolute inset-x-0 top-0 flex justify-center">{direct.label}</span>
          </div>
        )}
        <div className="grid items-start gap-x-(--gap)" style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}>
          {stops.map((s, i) => (
            <div key={i} className="relative flex min-w-0 flex-col items-center text-center">
              {/* From the edge of the picture before this one to the edge of this one. */}
              {i > 0 && (
                <span className="absolute start-[calc(-50%-var(--gap)+2rem)] end-[calc(50%+2rem)] top-0 h-12" aria-hidden>
                  <Leg depth={s.depth ?? 0} state={state} index={i - 1} />
                </span>
              )}
              <span className={cn('grid size-12 shrink-0 place-items-center rounded-xl transition-colors duration-300', s.tunnel && state === 'on' ? 'bg-brand/12' : s.dashed ? 'bg-muted/35' : 'bg-muted/70')}>{s.icon}</span>
              <span className="mt-3 flex h-9 w-full text-sm font-medium @max-[34rem]:text-xs">
                {/* A name that can't be chosen stands in the same box, fainter. */}
                {typeof s.name === 'string' ? <span className="bg-muted/30 flex w-full min-w-0 items-center justify-center rounded-lg px-2"><span className="truncate">{s.name}</span></span> : s.name}
              </span>
              {s.note && <span className="text-muted-foreground mt-2 text-xs leading-snug text-balance">{s.note}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** On the line over the top: what goes straight to the sites. Its background is the panel's, to break the line. */
export const directLabel = 'bg-card flex h-7 items-center gap-2 rounded-lg px-3 text-xs'

/** Under the last stop: what it is, and how long a request takes to get there and back, as it is now. */
export function ExitNote({ ping }: { ping?: HealthCheck }) {
  if (!ping) return <>{t('Exit location')}</>
  const ms = ping.latency ?? 0
  return (
    <>
      {t('Exit location')}
      <span className="@max-[34rem]:hidden"> · </span>
      <span className={cn('tabular font-medium @max-[34rem]:block', !ping.ok || ms >= 800 ? 'text-destructive' : ms >= 300 ? 'text-warning' : 'text-success')}>
        {ping.ok ? (
          <bdi dir="ltr">
            {ms} {t('ms')}
          </bdi>
        ) : (
          t('Not answering')
        )}
      </span>
    </>
  )
}

/**
 * Free WARP's places (Settings.warpPsiphon): the ones that pick for you on top, the countries under them.
 * Fastest and Iran are WARP alone; the other countries start it through Psiphon. Firefox VPN only for
 * someone signed in to it, or while it is the one chosen.
 */
export function warpPlaces(firefox: boolean, psiphon: string): Place[][] {
  return [
    [
      { value: '', code: FASTEST, name: t('Fastest'), note: t('Whatever works now') },
      ...(firefox || psiphon === WARP_FIREFOX ? [{ value: WARP_FIREFOX, code: FOX, name: t('Firefox VPN'), note: t('WARP through Firefox VPN') }] : [])
    ],
    [
      { value: 'IR', code: 'IR', name: countryName('IR'), note: t('WARP only') },
      ...WARP_FULL_SPEED_REGIONS.map((code) => ({ value: WARP_FULL_SPEED + code, code, name: countryName(code), note: t('full speed, HTTP/3') }))
    ]
  ]
}

/** The way through these tunnels, outer first, to look at; `place`, where it leaves from, may be a choice. */
export function PathDiagram({ hops, servers, state = 'idle', exit, ping, direct, place, className }: { hops: Hop[]; servers?: ServerProfile[]; state?: PathState; exit?: string; /** While connected: the last check through the VPN. */ ping?: HealthCheck; direct?: ReactNode; /** Instead of the exit's name: a choice of where to leave from. */ place?: ReactNode; className?: string }) {
  const stops: PathStop[] = [
    { icon: <Monitor className="size-5" />, name: t('You'), note: t('This computer') },
    ...hops.map((h, i) => ({
      icon: <WayIcon kind={h.kind} />,
      name: hopName(h, servers),
      note: i < hops.length - 1 ? t('Relay') : h.kind === 'server' ? t('Server') : t('Tunnel'),
      depth: hops.length - i,
      tunnel: true
    })),
    // Emergency mode before it found one.
    ...(hops.length ? [] : [{ icon: <LifeBuoy className="size-5" />, name: t('Whichever works'), note: t('Emergency mode'), dashed: true }]),
    { icon: exit ? <RoundFlag code={exit} className="size-5" /> : <Globe className="size-5" />, name: place ?? (exit ? countryName(exit) : t('Sites')), note: <ExitNote ping={ping} /> }
  ]
  return <Path stops={stops} state={state} direct={direct ? { on: true, label: <span className={directLabel}>{direct}</span> } : undefined} className={className} />
}

// ---------- one row per way ----------

/** Which free way shows its details on the Servers page; one at a time. */
export interface OpenWay {
  id?: string
  toggle: (id?: string) => void
}

/** What the last full test found for a way by itself. */
export function useTested(): (kind: WayKind) => WayTry | undefined {
  const [test, setTest] = useState<WayTest>()
  useEffect(() => {
    void api.getWayTest().then((x) => setTest((cur) => cur ?? x))
    return api.onWayTest(setTest)
  }, [])
  return (kind) => test?.tries.find((x) => x.hops.length === 1 && x.hops[0].kind === kind && (x.state === 'ok' || x.state === 'cut' || x.state === 'fail'))
}

/** The first few flags, overlapping, and how many more there are. */
function FlagRow({ codes }: { codes: string[] }) {
  const shown = codes.slice(0, 5)
  return (
    <span className="flex items-center">
      {shown.map((code) => (
        <RoundFlag key={code} code={code} className="ring-card -me-1 size-4.5 ring-2" />
      ))}
      {codes.length > shown.length && <span className="text-muted-foreground tabular ms-2.5 text-xs">+{codes.length - shown.length}</span>}
    </span>
  )
}

/**
 * A free way in the Servers page's list: what it is, how it did in the last full test, where it leaves from,
 * and whether it is in use. Pressing the row opens its locations and the rest under it.
 */
export function WayRow(props: {
  id: string
  icon: ReactNode
  /** Of the box its icon stands in. */
  color: string
  title: string
  description: ReactNode
  badge?: ReactNode
  /** The place chosen, or the places there are. */
  place?: { code?: string; name: string }
  flags?: string[]
  /** Instead of flags. */
  where?: string
  tested?: WayTry
  selected: boolean
  onUse?: () => void
  useLabel?: string
  open: OpenWay
  children: ReactNode
}) {
  const { id, icon, color, title, description, badge, place, flags, where, tested, selected, onUse, useLabel, open, children } = props
  const isOpen = open.id === id
  return (
    <div className={cn('relative', selected && 'bg-primary/6')}>
      {selected && <span className="bg-brand absolute inset-y-0 start-0 w-0.5" aria-hidden />}
      <div className={cn('relative flex items-center gap-4 px-5 py-3.5 transition-colors', !selected && 'hover:bg-muted/30')}>
        {/* The whole row opens the details; its button lies above this. */}
        <button type="button" aria-expanded={isOpen} aria-label={title} onClick={() => open.toggle(id)} className="absolute inset-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset" />
        <IconTile color={color}>{icon}</IconTile>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold tracking-[-0.01em]">{title}</span>
            {badge}
          </div>
          <div className="text-muted-foreground mt-1 truncate text-xs">{description}</div>
        </div>
        {tested && (
          <span className={cn('hidden w-32 shrink-0 text-end text-xs @min-[46rem]:block', tested.state === 'ok' ? 'text-success' : 'text-muted-foreground')}>
            {tested.state === 'ok' ? <bdi dir="ltr" className="tabular">{[tested.mbps !== undefined && `↓ ${tested.mbps}`, tested.pingMs !== undefined && `${tested.pingMs} ms`].filter(Boolean).join(' · ')}</bdi> : t("Didn't work in the last test")}
          </span>
        )}
        {/* As wide in every row, so the places and the buttons stand in columns. */}
        <span className="hidden w-36 shrink-0 items-center justify-end @min-[38rem]:flex">
          {place ? (
            <span className="flex min-w-0 items-center gap-2 text-xs font-medium">
              <RoundFlag code={place.code} className="size-4.5" />
              <span className="truncate">{place.name}</span>
            </span>
          ) : flags ? (
            <FlagRow codes={flags} />
          ) : (
            <span className="text-muted-foreground text-end text-xs">{where}</span>
          )}
        </span>
        <span className="flex w-24 shrink-0 justify-end">
          {selected ? (
            <Badge variant="primary">
              <Check />
              {t('In use')}
            </Badge>
          ) : (
            onUse && (
              <Button size="sm" variant="outline" className="relative w-full" onClick={onUse}>
                {useLabel ?? t('Use')}
              </Button>
            )
          )}
        </span>
        <ChevronDown className={cn('text-muted-foreground size-4 shrink-0 transition-transform', isOpen && 'rotate-180')} />
      </div>
      {isOpen && <div className="@container flex flex-col gap-4 border-t border-dashed px-5 pt-4 pb-5">{children}</div>}
    </div>
  )
}

/** Radix' Select takes no empty value. */
const ANY = 'any'

export interface Place {
  value: string
  name: string
  /** RoundFlag's code; missing shows a globe. */
  code?: string
  note?: string
  /** Its own mark instead of the note, such as a ping. */
  end?: ReactNode
}

/** The locations, each with its flag. The first group, what picks for you, is set apart from the countries under it. */
export function PlaceGrid({ groups, value, onPick }: { groups: Place[][]; /** Missing while another way is in use, so only one location on the page looks picked. */ value?: string; onPick: (value: string) => void }) {
  return (
    <div role="radiogroup" aria-label={t('Location')} className="flex flex-col">
      {groups
        .filter((g) => g.length)
        .map((group, i, all) => (
          <div key={i} className={cn('grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-1', i < all.length - 1 && 'mb-3 border-b pb-3')}>
            {group.map((p) => {
              const on = value === p.value
              return (
                <button
                  key={p.value || ANY}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => !on && onPick(p.value)}
                  className={cn(
                    'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                    on ? 'border-brand/50 bg-primary/8' : 'hover:bg-muted/40 border-transparent'
                  )}
                >
                  <RoundFlag code={p.code} className="size-5" />
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate text-sm font-medium">{p.name}</span>
                    {p.note && <span className="text-muted-foreground truncate text-xs">{p.note}</span>}
                  </span>
                  {p.end}
                  {on && <Check className="text-brand size-4 shrink-0" />}
                </button>
              )
            })}
          </div>
        ))}
    </div>
  )
}

export function PlaceSelect({ groups, value, onChange, className, plain, shown }: { groups: Place[][]; value: string; onChange: (value: string) => void; className?: string; /** Only the name, without its flag. */ plain?: boolean; shown?: string }) {
  const name = shown ?? groups.flat().find((p) => p.value === value)?.name ?? t('Fastest')
  return (
    <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
      <SelectTrigger aria-label={t('Location')} className={cn('h-8 w-44', className)}>
        {plain ? <span className="truncate">{name}</span> : <SelectValue />}
      </SelectTrigger>
      <SelectContent align="end">
        {groups.map((g, i) => (
          <SelectGroup key={i} className={cn(i > 0 && 'mt-1 border-t pt-1')}>
            {g.map((p) => (
              <SelectItem key={p.value || ANY} value={p.value || ANY}>
                <span className="flex min-w-0 items-center gap-2">
                  <RoundFlag code={p.code} className="size-4" />
                  <span className="truncate">{p.name}</span>
                  {p.note && <span className="text-muted-foreground text-xs">{p.note}</span>}
                  {p.end && <span className="ms-auto ps-3">{p.end}</span>}
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

// ---------- Psiphon, Opera, VeePN, VPN Gate and Tor ----------

/** Countries with many Tor exits. */
const TOR_COUNTRIES = ['DE', 'NL', 'US', 'FR', 'SE', 'CH', 'AT', 'GB', 'PL', 'RO', 'FI', 'CA']
const OPERA_PLACES: WayPlace[] = [
  { code: 'EU', name: 'Europe' },
  { code: 'AM', name: 'Americas' },
  { code: 'AS', name: 'Asia' }
]

export const FREE_TEXT: Record<FreeKind, { description: string; more: string }> = {
  psiphon: {
    description: 'Made to get around filtering, with the country of your choice. No account.',
    more: "On networks where Psiphon doesn't answer by itself, Bridge reaches it through WARP, Opera, VeePN or Tor. Your traffic passes through the Psiphon network. Not made or endorsed by Psiphon, which may stop it working at any time."
  },
  opera: {
    description: 'The VPN built into the Opera browser. No account, usually fast.',
    more: "Bridge signs in as a guest, as the Opera browser does, tries every server and keeps the fastest; if one fails, the next takes over. If Opera's sign-in is blocked on your network, Bridge signs in through Tor. Not made or endorsed by Opera, which may stop it working at any time."
  },
  veepn: {
    description: "VeePN's free locations. No account.",
    more: "The free locations of VeePN's browser extension. Bridge tries every server and keeps the fastest. If VeePN's sign-in is blocked on your network, Bridge signs in through Tor. Not made or endorsed by VeePN, which may stop it working at any time."
  },
  onevpn: {
    description: "1VPN's free locations. No account.",
    more: "The free locations of 1VPN's open-source browser extension, in many countries. Bridge tries their servers and keeps the fastest. Not made or endorsed by 1VPN, which may stop it working at any time."
  },
  lantern: {
    description: "Lantern's own free network, 512 MB a day. No account.",
    more: "Bridge runs Lantern's open-source client core (radiance, GPL-3.0) as it is; Lantern fetches its servers through its own ways past filtering. It works only on your own internet, not inside another tunnel. Lantern gives each device 512 MB a day for free; when it runs out, pick another way until it renews. Not made or endorsed by Lantern."
  },
  proton: {
    description: 'Proton VPN with your own Proton account; the free plan is enough.',
    more: "Proton VPN's WireGuard servers, with your own Proton account; the free plan has no data limit. Bridge keeps only the sign-in, never your password. WireGuard works only on your own internet, not inside another tunnel, and some networks block it. Not made or endorsed by Proton."
  },
  vpngate: {
    description: 'Servers that volunteers around the world lend for free, mostly in Japan and Korea. No account; calls and games work too.',
    more: "VPN Gate is a research project of the University of Tsukuba in Japan: volunteers run its servers on their own internet. Bridge tries many at once, keeps the fastest and moves to the next when one stops; inside another tunnel it uses the ones that work over TCP. Each server belongs to a volunteer, who may keep a record of who connected and when: don't use it for anything private. Not made or endorsed by the VPN Gate project."
  },
  tor: {
    description: 'Private and hard to block, but slower.',
    more: 'Traffic passes three relays, so no single one knows both you and the site. Bridge tries Tor directly, through tested bridges and through snowflake side by side, and keeps the first that carries traffic; next time it starts with that one. Some sites refuse Tor users or ask them extra questions. Not endorsed by the Tor Project.'
  }
}

export const hasPlaces = (kind: WayKind) => kind === 'opera' || kind === 'veepn' || kind === 'onevpn' || kind === 'vpngate' || kind === 'lantern' || kind === 'proton' || kind === 'tor' || kind === 'psiphon' || kind === 'firefox'

/** A place's ping, where its network measures one (Firefox VPN). */
const pingOf = (p: WayPlace & { pingMs?: number }) => p.pingMs

/** Networks whose places are asked for: VeePN and VPN Gate from their servers, Firefox VPN from its core. */
const asked = (kind: WayKind) => kind === 'veepn' || kind === 'onevpn' || kind === 'vpngate' || kind === 'lantern' || kind === 'proton' || kind === 'firefox'

/** Where a network can leave from: what it picks by itself, then its places. `loading` while VeePN, VPN Gate or Firefox VPN is asked for its list. */
function usePlaces(hop: Hop): { groups: Place[][]; loading: boolean } {
  const [found, setFound] = useState<(WayPlace & { pingMs?: number })[]>()
  useEffect(() => {
    if (hop.kind === 'veepn' || hop.kind === 'onevpn' || hop.kind === 'vpngate' || hop.kind === 'lantern' || hop.kind === 'proton') void api.freePlaces(hop.kind).then(setFound, () => setFound([]))
    // Firefox VPN's countries come from its core, as on its card; the code is the country's.
    if (hop.kind === 'firefox')
      void api.firefoxInfo().then(
        // Lowest ping first, as on its card.
        (i) => setFound(byPing(i.locations).map((l) => ({ code: l.code, country: l.code.slice(0, 2).toUpperCase(), name: l.name, pingMs: l.pingMs }))),
        () => setFound([])
      )
  }, [hop.kind])
  const byCountry = hop.kind === 'tor' || hop.kind === 'psiphon'
  const any: Place = byCountry ? { value: '', name: t('Any country') } : hop.kind === 'firefox' ? { value: '', name: t('Recommended'), code: FASTEST } : { value: '', name: t('Fastest'), code: FASTEST }
  const places: Place[] = byCountry
    ? (hop.kind === 'tor' ? TOR_COUNTRIES : PSIPHON_REGIONS).map((code) => ({ value: code, code, name: countryName(code) }))
    : (hop.kind === 'opera' ? OPERA_PLACES : (found ?? [])).map((p) => ({ value: p.code, code: p.country, name: p.country ? countryName(p.country) : t(p.name), note: (hop.kind === 'veepn' && p.country && p.country !== 'SG') || hop.kind === 'onevpn' ? t(p.name) : undefined, end: pingOf(p) !== undefined ? <LatencyPill ms={pingOf(p)} className="shrink-0" /> : undefined }))
  const value = hop.location ?? ''
  // The chosen one stays visible while the network's own list isn't here yet.
  if (value && !places.some((p) => p.value === value)) places.push({ value, name: value })
  return { groups: [[any], places], loading: asked(hop.kind) && !found }
}

export function HopPlace({ hop, onChange, className, shown }: { hop: Hop; onChange: (location: string) => void; className?: string; /** Instead of the place chosen: where it really leaves. */ shown?: string }) {
  return <PlaceSelect className={className} plain shown={shown} groups={usePlaces(hop).groups} value={hop.location ?? ''} onChange={onChange} />
}

/** A network's locations as the grid. Mounted only while its row is open, so VeePN and VPN Gate are asked for their lists only then. */
export function FreePlaces({ hop, selected, run }: { hop: Hop; selected: boolean; run: PageProps['run'] }) {
  const { groups, loading } = usePlaces(hop)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-sm font-medium">{t('Location')}</div>
      <PlaceGrid groups={groups} value={selected ? (hop.location ?? '') : undefined} onPick={(location) => void run(() => api.useFreeWay(hop.kind as FreeKind, location))} />
      {loading && (
        <div className="text-muted-foreground flex items-center gap-2 px-3 text-xs">
          <LoaderCircle className="size-3.5 animate-spin" />
          {t('Getting the locations…')}
        </div>
      )}
    </div>
  )
}

/** VeePN's free locations, as a hint on its row; opened, it asks for the real list. */
const VEEPN_COUNTRIES = ['NL', 'FR', 'GB', 'US', 'SG']
/** A few of 1VPN's free locations, as a hint on its row; opened, it asks for the real list. */
const ONEVPN_COUNTRIES = ['DE', 'NL', 'FR', 'GB', 'US', 'CA']
/** What Lantern's free servers offered from Iran on 2026-12-18, as a hint on its row; opened, it shows its real list. */
const LANTERN_COUNTRIES = ['DE', 'NL', 'SE']

export function FreeRow({ kind, server, selected, tested, open, run }: { kind: FreeKind; server?: ServerProfile; selected: boolean; tested?: WayTry; open: OpenWay; run: PageProps['run'] }) {
  const hop: Hop = server?.way?.hops[0] ?? { kind }
  // VeePN's codes start with the country's; Opera's are regions, without a flag.
  const region = kind === 'opera' ? OPERA_PLACES.find((p) => p.code === hop.location)?.name : undefined
  // 1VPN's codes are its own, not a country's: its row shows the flags until its list is open.
  const country = kind !== 'opera' && kind !== 'onevpn' ? hop.location?.slice(0, 2).toUpperCase() : undefined
  return (
    <WayRow
      id={kind}
      icon={<WayIcon kind={kind} />}
      color={COLOR[kind]}
      title={WAY_NAMES[kind]}
      description={t(FREE_TEXT[kind].description)}
      place={country ? { code: country, name: countryName(country) } : region ? { name: t(region) } : undefined}
      flags={kind === 'psiphon' ? PSIPHON_REGIONS : kind === 'tor' ? TOR_COUNTRIES : kind === 'veepn' ? VEEPN_COUNTRIES : kind === 'onevpn' ? ONEVPN_COUNTRIES : kind === 'lantern' ? LANTERN_COUNTRIES : undefined}
      where={OPERA_PLACES.map((p) => t(p.name)).join(t(', '))}
      tested={tested}
      selected={selected}
      onUse={() => run(() => api.useFreeWay(kind, hop.location))}
      open={open}
    >
      <FreePlaces hop={hop} selected={selected} run={run} />
      <p className="text-muted-foreground max-w-[85ch] text-xs leading-relaxed">
        {t(FREE_TEXT[kind].more)} {kind !== 'psiphon' && kind !== 'vpngate' && t("Calls and games that need UDP don't work.")}
      </p>
      {kind === 'tor' && <BridgesPanel run={run} />}
    </WayRow>
  )
}

/** The user's own Tor bridges, and a test of each with its real handshake. */
function BridgesPanel({ run }: { run: PageProps['run'] }) {
  const [bridges, setBridges] = useState<TorBridges>()
  const [text, setText] = useState('')
  const [testing, setTesting] = useState(false)
  const take = (b: TorBridges) => {
    setBridges(b)
    setText(b.own.join('\n'))
    return b
  }
  useEffect(() => {
    void api.getTorBridges().then(take)
  }, [])
  const changed = text.trim() !== (bridges?.own.join('\n') ?? '')
  const save = () =>
    run(
      async () => take(await api.setTorBridges(text)),
      (b) => (b.own.length ? t('{n} bridge(s) saved', { n: b.own.length }) : t('Bridge uses the suggested bridges'))
    )
  const test = async () => {
    setTesting(true)
    await run(async () => setBridges(await api.testTorBridges()))
    setTesting(false)
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-medium">{t('Tor bridges')}</div>
          <div className="text-muted-foreground text-xs">{t('Leave this empty to use the ones the Tor Project suggests for Iran. Your own go one per line.')}</div>
        </div>
        {changed ? (
          <Button size="sm" onClick={save}>
            {t('Save')}
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={testing} onClick={test}>
            {testing && <LoaderCircle className="animate-spin" />}
            {testing ? t('Testing…') : t('Test bridges')}
          </Button>
        )}
      </div>
      <Textarea
        dir="ltr"
        rows={3}
        spellCheck={false}
        aria-label={t('Tor bridges')}
        className="font-mono text-xs"
        placeholder="obfs4 1.2.3.4:443 FINGERPRINT cert=… iat-mode=0"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {bridges?.answered && !testing && (
        <div className="flex flex-col gap-1">
          {bridges.answered.length === 0 && <p className="text-warning text-xs">{t('No bridge answered on this network. Tor still tries its other ways.')}</p>}
          {bridges.answered.map((b) => (
            <div key={b.line} dir="ltr" className="flex items-center gap-3 text-xs">
              <Check className="text-success size-3.5 shrink-0" />
              <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono">{b.line.split(' ').slice(0, 2).join(' ')}</span>
              <span className="tabular">{b.ms} ms</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
