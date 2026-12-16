// The free ways in, drawn the same everywhere: an icon and a name per network, the path a connection
// takes, the rows of the Servers page, and the combined tunnel. The full test is in WayTest.tsx.
import { useEffect, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Globe, LoaderCircle, Monitor, Server, ShieldCheck, Waypoints } from 'lucide-react'
import { PSIPHON_REGIONS, type ServerProfile, type TorBridges, type WayPlace } from '../../../shared/types'
import { canNest, INNER_KINDS, OUTER_KINDS, WAY_NAMES, WAY_PRESETS, type FreeKind, type Hop, type WayKind } from '../../../shared/ways'
import { api, type PageProps } from '../App'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { CloudflareMark, countryName, FASTEST, RoundFlag } from '@/components/common'
import { Emoji } from '@/components/Emoji'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

// ---------- names and icons ----------

/** A colour per network, so a tunnel keeps its colour from one end to the other. */
const COLOR: Record<WayKind, string> = {
  warp: '#F38020',
  firefox: '#E8509B',
  opera: '#FA3A4B',
  veepn: '#22B8CF',
  tor: '#A06BE0',
  psiphon: '#4C8DFF',
  server: '#3FB97F'
}

/** Simple marks of Bridge's own, not the networks' logos (except Cloudflare's, from Simple Icons). */
export function WayIcon({ kind, small, className }: { kind: WayKind; small?: boolean; className?: string }) {
  const size = small ? 'size-4' : 'size-5'
  if (kind === 'warp') return <CloudflareMark className={cn(small ? 'h-2.5 w-4' : 'h-4 w-6', className)} />
  if (kind === 'firefox') return <Emoji name="fox" className={cn(small ? 'size-4' : 'size-6', className)} />
  const props = { className: cn(size, 'shrink-0', className), style: { color: COLOR[kind] } }
  if (kind === 'opera')
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...props}>
        <ellipse cx="12" cy="12" rx="8" ry="9" fill="none" stroke="currentColor" strokeWidth="4" />
      </svg>
    )
  if (kind === 'tor')
    return (
      // An onion's layers.
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden {...props}>
        <circle cx="12" cy="12" r="9.5" />
        <path d="M12 6a6 6 0 0 1 0 12M12 9.6a2.4 2.4 0 0 1 0 4.8" strokeLinecap="round" />
      </svg>
    )
  const Icon = kind === 'veepn' ? ShieldCheck : kind === 'psiphon' ? Waypoints : Server
  return <Icon {...props} />
}

export function hopName(hop: Hop, servers?: ServerProfile[], fallback?: string): string {
  if (hop.kind !== 'server') return WAY_NAMES[hop.kind]
  return servers?.find((s) => s.id === hop.serverId)?.name ?? fallback ?? t('Your server')
}

/** "WARP → Opera", left to right in both languages, like the order the traffic takes. */
export function HopsLabel({ hops, servers, name }: { hops: Hop[]; servers?: ServerProfile[]; name?: string }) {
  return (
    <span dir="ltr" className="inline-flex min-w-0 items-center gap-1.5">
      {hops.map((h, i) => (
        <span key={i} className="inline-flex min-w-0 items-center gap-1.5">
          {i > 0 && <span className="text-muted-foreground">→</span>}
          <span className="truncate">{hopName(h, servers, name)}</span>
        </span>
      ))}
    </span>
  )
}

// ---------- the path, as a picture ----------

export type PathState = 'idle' | 'connecting' | 'on'

/** One stretch of the path. Every tunnel still around the traffic there is a layer of the tube, the outer one outermost. */
function Tube({ colors, state, compact }: { colors: string[]; state: PathState; compact?: boolean }) {
  return (
    // Reaches into the space beside the icons, so it runs from one icon to the next.
    <div className={cn('relative flex h-11 min-w-3 flex-1', compact ? '-mx-1' : '-mx-3 @min-[34rem]:-mx-[1.875rem]')} aria-hidden>
      {colors.length ? (
        colors.map((color, i) => {
          const thick = 8 + (colors.length - 1 - i) * 12
          return (
            <span
              key={i}
              className={cn('absolute inset-x-0.5 rounded-full transition-opacity duration-300', state === 'idle' && 'opacity-70')}
              style={{
                height: thick,
                top: `calc(50% - ${thick / 2}px)`,
                background: `color-mix(in oklab, ${color} ${i === colors.length - 1 ? 45 : 18}%, transparent)`,
                boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 55%, transparent)`
              }}
            />
          )
        })
      ) : (
        <span className="border-muted-foreground/40 absolute inset-x-1 top-1/2 border-t border-dashed" />
      )}
      {state !== 'idle' && (
        <span className="absolute inset-x-0.5 top-1/2 -mt-px h-0.5 overflow-hidden rounded-full">
          <span className={cn('animate-path-flow bg-foreground absolute inset-y-0 w-4 rounded-full', state === 'connecting' && 'opacity-50')} />
        </span>
      )}
    </div>
  )
}

function PathNode({ icon, name, note, on, compact }: { icon: ReactNode; name: ReactNode; note?: string; on?: boolean; compact?: boolean }) {
  return (
    <div className={cn('flex shrink-0 flex-col items-center gap-1.5 text-center', compact ? 'w-14' : 'w-[4.5rem] @min-[34rem]:w-28')}>
      <span className={cn('grid size-11 place-items-center rounded-xl border transition-colors', on ? 'border-brand/50 bg-primary/10' : 'bg-muted/60')}>{icon}</span>
      <span className="flex w-full flex-col leading-tight">
        <span className="truncate text-xs font-medium">{name}</span>
        {note && !compact && <span className="text-muted-foreground mt-0.5 text-[0.6875rem] text-balance">{note}</span>}
      </span>
    </div>
  )
}

/** This computer, each tunnel's far end and the internet, with the tunnels between them drawn one inside the other. */
export function PathDiagram({ hops, servers, state = 'idle', exit, compact, className }: { hops: Hop[]; servers?: ServerProfile[]; state?: PathState; exit?: string; compact?: boolean; className?: string }) {
  const colors = hops.map((h) => COLOR[h.kind])
  const on = state === 'on'
  return (
    <div className={cn('@container', className)}>
      <div className="flex items-start" role="img" aria-label={[t('You'), ...hops.map((h) => hopName(h, servers)), t('Internet')].join(' → ')}>
        <PathNode compact={compact} icon={<Monitor className="size-5" />} name={t('You')} />
        {hops.map((h, i) => (
          <div key={i} className="contents">
            <Tube compact={compact} colors={colors.slice(i)} state={state} />
            <PathNode
              compact={compact}
              on={on}
              icon={<WayIcon kind={h.kind} />}
              name={hopName(h, servers)}
              note={hops.length > 1 && i > 0 ? t('Sites see this') : t('Your provider sees only this')}
            />
          </div>
        ))}
        <Tube compact={compact} colors={[]} state={state} />
        <PathNode compact={compact} icon={exit ? <RoundFlag code={exit} className="size-5" /> : <Globe className="size-5" />} name={exit ? countryName(exit) : t('Internet')} />
      </div>
    </div>
  )
}

// ---------- one row per way ----------

/** Whether a row shows its details, remembered between visits. */
export function useOpen(id: string): [boolean, (open: boolean) => void] {
  const key = `bridge.open.${id}`
  const [open, set] = useState(() => localStorage.getItem(key) === '1')
  return [
    open,
    (v) => {
      localStorage.setItem(key, v ? '1' : '0')
      set(v)
    }
  ]
}

/** A way on the Servers page: what it is, where it leaves from, whether it is in use, and its details on demand. */
export function WayRow(props: {
  icon: ReactNode
  title: string
  description: ReactNode
  badge?: ReactNode
  location?: ReactNode
  selected: boolean
  onUse?: () => void
  useLabel?: string
  open: boolean
  onOpen: (open: boolean) => void
  children?: ReactNode
}) {
  const { icon, title, description, badge, location, selected, onUse, useLabel, open, onOpen, children } = props
  return (
    <div className={cn('transition-colors', selected && 'bg-primary/6')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
        <button type="button" className="flex min-w-56 flex-1 cursor-pointer items-center gap-3 text-start outline-none focus-visible:underline" aria-expanded={open} onClick={() => onOpen(!open)}>
          <span className="bg-muted/60 grid size-10 shrink-0 place-items-center rounded-lg border">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-sm font-medium">
              {title}
              {badge}
            </span>
            <span className="text-muted-foreground mt-0.5 block text-xs leading-relaxed">{description}</span>
          </span>
        </button>
        <div className="ms-auto flex items-center gap-2">
          {location}
          <div className="flex w-20 justify-end">
            {selected ? (
              <Badge variant="primary">
                <Check />
                {t('In use')}
              </Badge>
            ) : (
              onUse && (
                <Button size="sm" variant="outline" className="w-full" onClick={onUse}>
                  {useLabel ?? t('Use')}
                </Button>
              )
            )}
          </div>
          <Button variant="ghost" size="icon-sm" aria-expanded={open} aria-label={`${title}: ${open ? t('Collapse') : t('Expand')}`} onClick={() => onOpen(!open)}>
            <ChevronDown className={cn('transition-transform', !open && '-rotate-90 rtl:rotate-90')} />
          </Button>
        </div>
      </div>
      {open && <div className="@container flex flex-col gap-4 px-5 pt-1 pb-5 sm:ps-[4.5rem]">{children}</div>}
    </div>
  )
}

export interface Place {
  value: string
  name: string
  /** RoundFlag's code; missing shows a globe. */
  code?: string
  note?: string
}

/** Radix' Select takes no empty value. */
const ANY = 'any'

export function PlaceSelect({ groups, value, onChange, className }: { groups: Place[][]; value: string; onChange: (value: string) => void; className?: string }) {
  return (
    <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
      <SelectTrigger aria-label={t('Location')} className={cn('h-8 w-44', className)}>
        <SelectValue />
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
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

// ---------- Opera, VeePN and Tor ----------

/** Countries with many Tor exits. */
const TOR_COUNTRIES = ['DE', 'NL', 'US', 'FR', 'SE', 'CH', 'AT', 'GB', 'PL', 'RO', 'FI', 'CA']
const OPERA_PLACES: WayPlace[] = [
  { code: 'EU', name: 'Europe' },
  { code: 'AM', name: 'Americas' },
  { code: 'AS', name: 'Asia' }
]

const FREE_TEXT: Record<FreeKind, { description: string; more: string }> = {
  opera: {
    description: 'The VPN built into the Opera browser. No account, usually fast.',
    more: "Bridge signs in as a guest, as the Opera browser does, tries every server and keeps the fastest; if one fails, the next takes over. If Opera's sign-in is blocked on your network, Bridge signs in through Tor. Not made or endorsed by Opera, which may stop it working at any time."
  },
  veepn: {
    description: "VeePN's free locations. No account.",
    more: "The free locations of VeePN's browser extension. Bridge tries every server and keeps the fastest. If VeePN's sign-in is blocked on your network, Bridge signs in through Tor. Not made or endorsed by VeePN, which may stop it working at any time."
  },
  tor: {
    description: 'Private and hard to block, but slower.',
    more: 'Traffic passes three relays, so no single one knows both you and the site. Bridge tries Tor directly, through tested bridges and through snowflake side by side, and keeps the first that carries traffic; next time it starts with that one. Some sites refuse Tor users or ask them extra questions. Not endorsed by the Tor Project.'
  }
}

const hasPlaces = (kind: WayKind) => kind === 'opera' || kind === 'veepn' || kind === 'tor' || kind === 'psiphon'

/** Where a hop leaves from: what the network picks by itself, then its places. */
function HopPlace({ hop, onChange, className }: { hop: Hop; onChange: (location: string) => void; className?: string }) {
  const [found, setFound] = useState<WayPlace[]>([])
  useEffect(() => {
    if (hop.kind === 'veepn') void api.freePlaces('veepn').then(setFound, () => undefined)
  }, [hop.kind])
  const byCountry = hop.kind === 'tor' || hop.kind === 'psiphon'
  const any: Place = byCountry ? { value: '', name: t('Any country') } : { value: '', name: t('Fastest'), code: FASTEST }
  const places: Place[] = byCountry
    ? (hop.kind === 'tor' ? TOR_COUNTRIES : PSIPHON_REGIONS).map((code) => ({ value: code, code, name: countryName(code) }))
    : (hop.kind === 'opera' ? OPERA_PLACES : found).map((p) => ({ value: p.code, code: p.country, name: p.country ? countryName(p.country) : t(p.name), note: p.country && p.country !== 'SG' ? p.name : undefined }))
  const value = hop.location ?? ''
  // The chosen one stays visible while the network's own list isn't here yet.
  if (value && !places.some((p) => p.value === value)) places.push({ value, name: value })
  return <PlaceSelect className={className} groups={places.length ? [[any], places] : [[any]]} value={value} onChange={onChange} />
}

export function FreeRow({ kind, server, selected, run }: { kind: FreeKind; server?: ServerProfile; selected: boolean; run: PageProps['run'] }) {
  const [open, setOpen] = useOpen(kind)
  const hop: Hop = server?.way?.hops[0] ?? { kind }
  return (
    <WayRow
      icon={<WayIcon kind={kind} />}
      title={WAY_NAMES[kind]}
      description={t(FREE_TEXT[kind].description)}
      location={<HopPlace hop={hop} onChange={(location) => run(() => api.useFreeWay(kind, location))} />}
      selected={selected}
      onUse={() => run(() => api.useFreeWay(kind, hop.location))}
      open={open}
      onOpen={setOpen}
    >
      <p className="text-muted-foreground max-w-[75ch] text-xs leading-relaxed">
        {t(FREE_TEXT[kind].more)} {t('Calls and games that need UDP may not work.')}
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

// ---------- the combined tunnel ----------

const hopValue = (h: Hop) => (h.kind === 'server' ? `server:${h.serverId}` : h.kind)
const hopOf = (value: string): Hop => (value.startsWith('server:') ? { kind: 'server', serverId: value.slice(7) } : { kind: value as WayKind })

function HopSelect({ hop, kinds, own, allowed, label, onChange }: { hop: Hop; kinds: WayKind[]; own: ServerProfile[]; allowed: (h: Hop) => boolean; label: string; onChange: (h: Hop) => void }) {
  return (
    <Select value={hopValue(hop)} onValueChange={(v) => onChange(hopOf(v))}>
      <SelectTrigger className="min-w-0 flex-1" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {kinds
            .filter((k) => k !== 'server')
            .map((k) => (
              <SelectItem key={k} value={k} disabled={!allowed({ kind: k })}>
                <span className="flex items-center gap-2">
                  <span className="grid w-5 place-items-center">
                    <WayIcon kind={k} small />
                  </span>
                  {hopName({ kind: k })}
                </span>
              </SelectItem>
            ))}
        </SelectGroup>
        {own.length > 0 && (
          <SelectGroup className="mt-1 border-t pt-1">
            {own.map((s) => (
              <SelectItem key={s.id} value={`server:${s.id}`} disabled={!allowed({ kind: 'server', serverId: s.id })}>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="grid w-5 place-items-center">
                    <WayIcon kind="server" small />
                  </span>
                  <span className="truncate">{s.name}</span>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  )
}

export function CombinedCard({ server, servers, selected, state, exit, run }: { server?: ServerProfile; servers: ServerProfile[]; selected: boolean; state: PathState; exit?: string; run: PageProps['run'] }) {
  const saved = server?.way?.hops
  const [draft, setDraft] = useState<Hop[]>()
  const hops: Hop[] = draft ?? saved ?? [{ kind: 'warp' }, { kind: 'opera' }]
  const [outer, inner] = hops
  const own = servers.filter((s) => !s.way && !s.firefox && s.engine !== 'aether' && !s.publicConfig)
  const inUse = selected && (!draft || JSON.stringify(draft) === JSON.stringify(saved))
  const setOuter = (h: Hop) => setDraft([h, canNest(h, inner) ? inner : { kind: INNER_KINDS.find((k) => k !== 'server' && canNest(h, { kind: k }))! }])
  const use = () =>
    run(
      () => api.useCombined(hops),
      () => {
        setDraft(undefined)
        return t('Combined tunnel selected')
      }
    )
  return (
    <Card className={cn(inUse && 'border-brand/50')}>
      <CardHeader>
        <CardTitle>{t('Combined tunnel')}</CardTitle>
        <CardDescription className="max-w-[65ch]">{t("One tunnel inside another. Filtering sees only the outer one; sites see only the inner one's exit.")}</CardDescription>
        <CardAction>
          {inUse ? (
            <Badge variant="primary">
              <Check />
              {t('In use')}
            </Badge>
          ) : (
            <Button size="sm" disabled={!canNest(outer, inner)} onClick={use}>
              {t('Use')}
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="@container flex flex-col gap-5">
        <PathDiagram hops={hops} servers={servers} state={inUse ? state : 'idle'} exit={inUse ? exit : undefined} className="mx-auto w-full max-w-2xl" />
        <div className="grid gap-4 @min-[34rem]:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <div className="text-xs font-medium">{t('Outer: what your provider sees')}</div>
            <div className="flex gap-2">
              <HopSelect hop={outer} kinds={OUTER_KINDS} own={own} allowed={() => true} label={t('Outer: what your provider sees')} onChange={setOuter} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="text-xs font-medium">{t('Inner: what sites see')}</div>
            <div className="flex gap-2">
              {/* Only sing-box can run a server inside another tunnel; Hysteria2 and TUIC need UDP, which most outer ones don't carry. */}
              <HopSelect
                hop={inner}
                kinds={INNER_KINDS}
                own={own.filter((s) => s.engine !== 'xray' && s.protocol !== 'hysteria2' && s.protocol !== 'tuic')}
                allowed={(h) => canNest(outer, h)}
                label={t('Inner: what sites see')}
                onChange={(h) => setDraft([outer, h])}
              />
              {hasPlaces(inner.kind) && <HopPlace className="h-9 w-36" hop={inner} onChange={(location) => setDraft([outer, { ...inner, location: location || undefined }])} />}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <div className="text-xs font-medium">{t('Good combinations')}</div>
          <div className="grid gap-2 @min-[30rem]:grid-cols-2 @min-[46rem]:grid-cols-3">
            {WAY_PRESETS.map((p) => {
              const on = outer.kind === p.outer && inner.kind === p.inner
              return (
                <button
                  key={`${p.outer}-${p.inner}`}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setDraft([{ kind: p.outer }, { kind: p.inner }])}
                  className={cn(
                    'flex cursor-pointer flex-col items-start gap-1 rounded-lg border px-3 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                    on ? 'border-brand/50 bg-primary/8' : 'hover:bg-muted/40'
                  )}
                >
                  <span className="text-sm font-medium">
                    <HopsLabel hops={[{ kind: p.outer }, { kind: p.inner }]} />
                  </span>
                  <span className="text-muted-foreground text-xs leading-relaxed">{t(p.why)}</span>
                </button>
              )
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
