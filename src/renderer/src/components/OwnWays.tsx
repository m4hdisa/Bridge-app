// For days when the internet is cut off: emergency mode, and the ways the user sets up once, beforehand
// (src/main/emergency.ts and ownways.ts).
import { useEffect, useState, type ReactNode } from 'react'
import { Check, ClipboardCopy, Cloud, Copy, FolderOpen, LifeBuoy, LoaderCircle, Luggage, ShieldAlert, Trash2, TriangleAlert, X } from 'lucide-react'
import type { AppState, CoreStatus, DnsFound, KitResult, OwnWaysInfo, PrepareInfo, PrepareStep, ServerProfile } from '../../../shared/types'
import { WAY_NAMES, type OwnKind } from '../../../shared/ways'
import { api, type PageProps } from '../App'
import { ago } from '../format'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { COLOR, WayIcon, WayRow, type OpenWay } from '@/components/Ways'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/misc'
import { Progress } from '@/components/ui/progress'

export const EMERGENCY_COLOR = '#F0B429'

/** What each way did in emergency mode, in the order Bridge tried them. */
export function EmergencyTries({ status, className }: { status: CoreStatus; className?: string }) {
  if (!status.emergency?.length || status.state === 'stopped') return null
  return (
    <ul aria-label={t('What Bridge tried')} className={cn('flex flex-wrap gap-x-5 gap-y-2 text-xs', className)}>
      {status.emergency.map((x, i) => (
        <li key={i} className={cn('flex items-center gap-1.5', x.state === 'failed' ? 'text-muted-foreground' : 'font-medium')}>
          {x.state === 'trying' ? <LoaderCircle className="text-brand size-3.5 animate-spin" /> : x.state === 'on' ? <Check className="text-success size-3.5" /> : <X className="size-3.5" />}
          {x.hops.map((h) => (h.kind === 'server' ? t('Your server') : t(WAY_NAMES[h.kind]))).join(' + ')}
          <span className="sr-only">{x.state === 'trying' ? t('Connecting…') : x.state === 'on' ? t('In use') : t("Couldn't connect")}</span>
        </li>
      ))}
    </ul>
  )
}

/** Puts emergency mode in use and connects. */
export const startEmergency = async (): Promise<void> => {
  await api.useEmergency()
  await api.connect()
}

export function Steps({ children }: { children: ReactNode[] }) {
  return (
    <ol className="flex max-w-[80ch] flex-col gap-4">
      {children.map((c, i) => (
        <li key={i} className="flex gap-3 text-sm leading-relaxed">
          <span className="bg-muted text-muted-foreground tabular mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs">{i + 1}</span>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">{c}</div>
        </li>
      ))}
    </ol>
  )
}

/** A field to paste something in, with its button. */
function Paste({ label, placeholder, button, onSave }: { label: string; placeholder: string; button: string; onSave: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="flex w-full max-w-xl gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        if (await onSave(text.trim())) setText('')
        setBusy(false)
      }}
    >
      <Input dir="ltr" aria-label={label} placeholder={placeholder} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-xs" />
      <Button type="submit" variant="outline" disabled={!text.trim() || busy}>
        {busy && <LoaderCircle className="animate-spin" />}
        {button}
      </Button>
    </form>
  )
}

export const Note = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground max-w-[85ch] text-xs leading-relaxed">{children}</p>

export function EmergencyRow({ server, selected, status, open, run }: { server?: ServerProfile; selected: boolean; status: CoreStatus; open: OpenWay; run: PageProps['run'] }) {
  return (
    <WayRow
      id="emergency"
      color={EMERGENCY_COLOR}
      icon={<LifeBuoy className="size-5" style={{ color: EMERGENCY_COLOR }} />}
      title={t('Emergency mode')}
      description={t('Tries every way until one works, and moves to another when it is blocked.')}
      where={t('Wherever it can')}
      selected={selected}
      onUse={() => run(() => api.useEmergency())}
      open={open}
    >
      {!!server && status.serverId === server.id && <EmergencyTries status={status} className="text-sm" />}
      <Note>
        {t(
          'Bridge starts with what worked on this network before, then tries the free ways, your own servers, the best public configs and the ways you set up below. When the one in use stops carrying traffic, Bridge looks for another while your apps stay connected. On a slow way it checks every few minutes whether a faster one opens again. The exit, and with it your IP address, can change at any moment: some sites may ask you to sign in again.'
        )}
      </Note>
    </WayRow>
  )
}

const STEPS: Record<PrepareStep, string> = {
  servers: 'Updating your subscriptions…',
  public: 'Looking for new public configs…',
  bridges: 'Testing Tor bridges…',
  dns: 'Looking for DNS servers that reach yours…',
  ping: 'Testing your servers…',
  installer: 'Downloading the Bridge installer…'
}

function kitText(r: KitResult): string {
  const parts = [r.servers && t('{n} server(s)', { n: r.servers }), r.publicConfigs && t('{n} public config(s)', { n: r.publicConfigs }), r.bridges && t('{n} Tor bridge(s)', { n: r.bridges }), ...r.ways.map((k) => t(WAY_NAMES[k]))].filter(Boolean)
  return parts.length ? t('Taken from the kit: {list}', { list: parts.join(t(', ')) }) : t('There was nothing new in this kit')
}

/** Every way in brought up to date while the internet is open, and a folder to take along. */
export function PrepareRow({ state, open, run, onOwnWays }: { state: AppState; open: OpenWay; run: PageProps['run']; onOwnWays: (i: OwnWaysInfo) => void }) {
  const [info, setInfo] = useState<PrepareInfo>()
  const { preparing, preparedAt } = state
  useEffect(() => {
    void api.getPrepareInfo().then(setInfo, () => undefined)
  }, [preparing, preparedAt, state.servers])
  const prepare = () => run(() => api.prepare(), () => t('Bridge is ready for a shutdown'))
  const line = (ok: boolean, text: string) => (
    <li key={text} className={cn('flex items-center gap-2', !ok && 'text-muted-foreground')}>
      {ok ? <Check className="text-success size-4 shrink-0" /> : <X className="size-4 shrink-0" />}
      {text}
    </li>
  )
  return (
    <WayRow
      id="prepare"
      color="var(--muted-foreground)"
      icon={<Luggage className="size-5" />}
      title={t('Get ready')}
      description={
        preparing ? (
          <span className="flex items-center gap-1.5" role="status">
            <LoaderCircle className="size-3.5 animate-spin" />
            {t(STEPS[preparing])}
          </span>
        ) : preparedAt ? (
          t('Last done {when}', { when: ago(preparedAt) })
        ) : (
          t('Brings every way in up to date, and saves a kit to take along.')
        )
      }
      selected={false}
      onUse={preparing ? undefined : prepare}
      useLabel={t('Prepare')}
      open={open}
    >
      {info && (
        <ul className="grid gap-x-6 gap-y-2 text-sm @min-[38rem]:grid-cols-2">
          {line(info.servers.ok > 0, info.servers.of ? t('{ok} of your {of} servers answer', { ok: info.servers.ok, of: info.servers.of }) : t('No servers of your own'))}
          {line(info.publicConfigs.ok > 0, info.publicConfigs.of ? t('{ok} of {of} public configs answer', { ok: info.publicConfigs.ok, of: info.publicConfigs.of }) : t('No public configs'))}
          {line(info.bridges > 0, info.bridges ? t('{n} Tor bridge(s) answer', { n: info.bridges }) : t('No tested Tor bridges yet'))}
          {line(info.ways.length > 0, info.ways.length ? t('Set up: {list}', { list: info.ways.map((k) => t(WAY_NAMES[k])).join(t(', ')) }) : t('None of the ways below is set up'))}
        </ul>
      )}
      <div className="flex flex-col gap-2 border-t pt-4">
        <div className="text-sm font-medium">{t('A kit to take along')}</div>
        <p className="text-muted-foreground max-w-[75ch] text-sm">
          {t('Bridge writes two files and its installer to a folder you choose, such as a USB stick: one file for yourself with your servers and the ways you set up, and one for friends with nothing of yours in it. On another computer, open the file here.')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={!!preparing} onClick={() => run(() => api.saveKit(), (r) => (r ? (r.installer ? t('The kit is saved') : t("The kit is saved, but Bridge's installer couldn't be downloaded")) : undefined))}>
            <Luggage />
            {t('Save the kit…')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!!preparing}
            onClick={() =>
              run(
                async () => {
                  const r = await api.openKit()
                  onOwnWays(await api.getOwnWays())
                  return r
                },
                (r) => (r ? kitText(r) : undefined)
              )
            }
          >
            <FolderOpen />
            {t('Open a kit…')}
          </Button>
        </div>
        <p className="text-warning text-xs">{t('Whoever has your own file can use your servers. Give others only the one for friends.')}</p>
      </div>
    </WayRow>
  )
}

/** Makes a server on the user's Cloudflare account. It then sits among their own servers, so this row has no state. */
export function CloudRow({ open, run }: { open: OpenWay; run: PageProps['run'] }) {
  const [token, setToken] = useState('')
  const [domain, setDomain] = useState('')
  const [busy, setBusy] = useState(false)
  const isOpen = open.id === 'cloud'
  const make = async () => {
    setBusy(true)
    await run(
      async () => {
        const made = await api.makeCloudServer(token.trim(), domain.trim())
        setToken('')
        return made
      },
      (r) => t('{host} is now among your own servers. It may take a few minutes to answer.', { host: r.host })
    )
    setBusy(false)
  }
  return (
    <WayRow
      id="cloud"
      color="#F6821F"
      icon={<Cloud className="size-5" />}
      title={t('Your own server on Cloudflare')}
      description={t('Free, made by Bridge in a few clicks. Works as long as Cloudflare opens.')}
      selected={false}
      onUse={isOpen ? undefined : () => open.toggle('cloud')}
      useLabel={t('Make one')}
      open={open}
    >
      <Steps>
        {[
          <span key="1">{t("Make a free account on cloudflare.com. One you use for nothing else is wiser: Cloudflare's terms don't allow VPNs on it, and it may close the account.")}</span>,
          <span key="2">{t('Under My Profile, API Tokens, press Create Token and take the template “Edit Cloudflare Workers”. Choose your account, and all its domains if you have any.')}</span>,
          <form
            key="3"
            className="flex w-full max-w-xl flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              void make()
            }}
          >
            <span>{t('Paste the token. Bridge uses it once and does not keep it; afterwards you can delete it on that page.')}</span>
            <Input dir="ltr" type="password" autoComplete="off" aria-label={t('Cloudflare token')} placeholder={t('Cloudflare token')} value={token} onChange={(e) => setToken(e.target.value)} className="font-mono text-xs" />
            <Input dir="ltr" aria-label={t('Your own domain (optional)')} placeholder="vpn.example.com" spellCheck={false} value={domain} onChange={(e) => setDomain(e.target.value)} className="font-mono text-xs" />
            <span className="text-muted-foreground text-xs">
              {t('Optional: a name under a domain that is already on this Cloudflare account. Without one the server gets a workers.dev address, which many providers in Iran block.')}
            </span>
            <Button type="submit" variant="outline" className="self-start" disabled={!token.trim() || busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {busy ? t('Making your server…') : t('Make my server')}
            </Button>
          </form>
        ]}
      </Steps>
      <Note>
        {t(
          "Web pages, downloads and Telegram, but no voice calls or games: Cloudflare passes no UDP. The free plan allows 100,000 connections a day. Sites that are on Cloudflare themselves go through nat64.net, a public gateway run by others: it sees which sites, not what you do there, and may keep logs. Not made or endorsed by Cloudflare."
        )}
      </Note>
    </WayRow>
  )
}

const TEXT: Record<OwnKind, { description: string; set: string }> = {
  friend: { description: 'Through the phone or computer of someone you know abroad, who runs the Conduit app.', set: 'Through the Conduit of someone you know abroad.' },
  google: { description: 'Your own small script on Google fetches web pages for you. Only Google has to open.', set: 'Web pages only, fetched by your script on Google.' },
  dns: { description: 'Hidden in DNS questions, to your own server abroad. Slow, but often the last thing still open.', set: 'Slow; for messages and light pages.' }
}

interface RowProps {
  kind: OwnKind
  server?: ServerProfile
  selected: boolean
  open: OpenWay
  run: PageProps['run']
  info?: OwnWaysInfo
  onInfo: (i: OwnWaysInfo) => void
}

/** A way the user sets up: its row, and under it the steps, or once set up what can be done with it. */
export function OwnWayRow({ kind, info, onInfo, server, selected, open, run }: RowProps) {
  const set = !!info?.[kind]
  const isOpen = open.id === kind
  const save = async (fn: () => Promise<OwnWaysInfo>, done?: string) => {
    let ok = false
    await run(
      async () => {
        onInfo(await fn())
        ok = true
      },
      () => done
    )
    return ok
  }
  const props = { info, save, run, inUse: selected }
  return (
    <WayRow
      id={kind}
      color={COLOR[kind]}
      icon={<WayIcon kind={kind} />}
      title={t(WAY_NAMES[kind])}
      badge={!set && <Badge variant="outline">{t('Needs setting up')}</Badge>}
      description={kind === 'friend' && info?.friend?.name ? t('Through the Conduit of {name}.', { name: info.friend.name }) : t(set ? TEXT[kind].set : TEXT[kind].description)}
      where={kind === 'dns' ? info?.dns?.domain : undefined}
      selected={selected && !!server}
      onUse={set ? () => run(() => api.useOwnWay(kind)) : isOpen ? undefined : () => open.toggle(kind)}
      useLabel={set ? undefined : t('Set up')}
      open={open}
    >
      {kind === 'friend' ? <Friend {...props} /> : kind === 'google' ? <Google {...props} /> : <Dns {...props} />}
      {set && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => void save(() => api.removeOwnWay(kind), t('Removed'))}>
            <Trash2 />
            {t('Remove')}
          </Button>
        </div>
      )}
    </WayRow>
  )
}

interface SetupProps {
  info?: OwnWaysInfo
  run: PageProps['run']
  save: (fn: () => Promise<OwnWaysInfo>, done?: string) => Promise<boolean>
  inUse: boolean
}

function Friend({ save }: SetupProps) {
  return (
    <>
      <Steps>
        {[
          <span key="1">{t('Someone you trust outside Iran installs Conduit, made by Psiphon, on a phone or computer that stays on (conduit.psiphon.ca).')}</span>,
          <span key="2">{t('In Conduit they share their personal pairing link and send it to you.')}</span>,
          <div key="3" className="flex w-full flex-col gap-2">
            <span>{t('Paste the link here. Bridge then goes only through that person, not through strangers.')}</span>
            <Paste label={t('Pairing link')} placeholder="psiphon://pair/…" button={t('Save')} onSave={(text) => save(() => api.setFriend(text), t('Saved'))} />
          </div>
        ]}
      </Steps>
      <Note>{t("Your friend's connection carries your traffic but can't read it; sites see Psiphon's servers. Set this up while the internet is open: the link may not reach you later. Not made or endorsed by Psiphon.")}</Note>
    </>
  )
}

function Google({ info, run, save }: SetupProps) {
  const trusted = !!info?.google?.trusted
  return (
    <>
      <Steps>
        {[
          <div key="1" className="flex flex-col items-start gap-2">
            <span>{t('Copy the script. It holds a key made for this computer, so nobody else can use it.')}</span>
            <Button size="sm" variant="outline" onClick={() => void run(() => api.copyGoogleScript(), () => t('Script copied'))}>
              <ClipboardCopy />
              {t('Copy the script')}
            </Button>
          </div>,
          <span key="2">{t('Open script.google.com, start a new project, delete what is in it and paste the script. A Google account you use for nothing else is wiser.')}</span>,
          <span key="3">{t('Press Deploy, then New deployment, and choose Web app. Set “Execute as” to Me and “Who has access” to Anyone. Google asks you to allow it.')}</span>,
          <div key="4" className="flex w-full flex-col gap-2">
            <span>{t('Paste the address Google shows. With several deployments, paste them all: Bridge shares the work between them.')}</span>
            <Paste label={t('Address from Google')} placeholder="https://script.google.com/macros/s/…/exec" button={t('Save')} onSave={(text) => save(() => api.setGoogle(text), t('Saved'))} />
            {info?.google && (
              <span className="text-success flex items-center gap-1.5 text-xs">
                <Check className="size-3.5" />
                {t('{n} deployment(s) saved', { n: info.google.scripts })}
              </span>
            )}
          </div>,
          <div key="5" className="flex w-full flex-col items-start gap-2">
            <span>{t(window.bridge.platform === 'linux' ? "Let Linux trust the certificate that Bridge makes on this computer; it asks for your password. Without it, browsers refuse the pages. Firefox keeps a list of its own: add the certificate there in its settings." : 'Let Windows trust the certificate that Bridge makes on this computer. Without it, browsers refuse the pages.')}</span>
            <Alert variant="warning">
              <ShieldAlert />
              <AlertDescription>
                {t(
                  "With this certificate, Bridge's relay opens the encryption of every page on this computer, and Google sees the pages too. Its key never leaves this computer, but a program that steals it could read your traffic. Use this only when nothing else works, not for banking or important passwords, and remove the certificate afterwards."
                )}
              </AlertDescription>
            </Alert>
            {trusted ? (
              <Button size="sm" variant="outline" onClick={() => void save(() => api.setGoogleCert(false), t('Certificate removed'))}>
                <X />
                {t('Remove the certificate')}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={!info?.google} onClick={() => void save(() => api.setGoogleCert(true), t(window.bridge.platform === 'linux' ? 'Linux trusts the certificate now' : 'Windows trusts the certificate now'))}>
                {t('Install the certificate')}
              </Button>
            )}
          </div>
        ]}
      </Steps>
      <Note>
        {t(
          "Web pages in browsers only: no calls, games or Telegram's app. Google allows about 20,000 requests a day per account, which is a few hours of browsing. Google's terms don't allow using scripts to get around limits, and Google may close the script or the account."
        )}
      </Note>
    </>
  )
}

function Dns({ info, run, save, inUse }: SetupProps) {
  const [domain, setDomain] = useState('')
  const [found, setFound] = useState<DnsFound>()
  const [busy, setBusy] = useState(false)
  useEffect(() => api.onDnsFound(setFound), [])
  const find = async (near: boolean) => {
    setBusy(true)
    setFound(undefined)
    await run(async () => setFound(await api.findDns(near)))
    // Their number is in the info.
    await save(() => api.getOwnWays())
    setBusy(false)
  }
  const dns = info?.dns
  if (dns)
    return (
      <>
        <div className="flex flex-col gap-2">
          <div className="text-sm font-medium">{t('DNS servers that reach yours')}</div>
          <p className="text-muted-foreground max-w-[75ch] text-sm">
            {t('Bridge asks the DNS servers of Iranian providers which of them still pass questions on to your server. Do this on the network you use, and again when the tunnel stops.')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={busy || inUse} onClick={() => void find(false)}>
              {busy && <LoaderCircle className="animate-spin" />}
              {busy ? t('Asking…') : t('Find them')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy || inUse} onClick={() => void find(true)}>
              {t('Look further (a few minutes)')}
            </Button>
            {!busy && dns.resolvers !== undefined && <span className="text-success text-xs">{t('{n} found', { n: dns.resolvers })}</span>}
            {!busy && found?.found === 0 && <span className="text-warning text-xs">{t('None of {n} answered.', { n: found.tried })}</span>}
          </div>
          {busy && found && (
            <div className="flex max-w-sm flex-col gap-1.5" role="status">
              <Progress value={(found.tried / found.total) * 100} />
              <span className="text-muted-foreground tabular text-xs">{t('{tried} of {total} asked, {found} found', { tried: found.tried, total: found.total, found: found.found })}</span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outline" onClick={() => void run(() => navigator.clipboard.writeText(dns.link), () => t('Link copied'))}>
            <Copy />
            {t('Copy the link')}
          </Button>
          <span className="text-muted-foreground text-xs">{t('For your other computers, or someone you trust: whoever has it can use your server.')}</span>
        </div>
      </>
    )
  return (
    <>
      <Steps>
        {[
          <span key="1">{t('You need a Linux server outside Iran (the smallest one will do) and a domain.')}</span>,
          <div key="2" className="flex w-full flex-col gap-2">
            <span>{t('Where the domain is managed, add two records. Here for example.com:')}</span>
            <div dir="ltr" className="bg-muted/40 grid w-fit grid-cols-[auto_auto_auto] gap-x-6 gap-y-1 rounded-lg px-4 py-3 font-mono text-xs">
              <span>A</span>
              <span>ns.example.com</span>
              <bdi className="font-sans">{t("your server's IP")}</bdi>
              <span>NS</span>
              <span>t.example.com</span>
              <span>ns.example.com</span>
            </div>
          </div>,
          <div key="3" className="flex w-full flex-col gap-2">
            <span>{t('Write the tunnel’s name (t.example.com above), copy the command and run it on the server as root. It installs MasterDnsVPN and shows a link at the end.')}</span>
            <form
              className="flex w-full max-w-xl gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void run(() => api.copyDnsScript(domain.trim()), () => t('Command copied'))
              }}
            >
              <Input dir="ltr" aria-label={t('Name of the tunnel')} placeholder="t.example.com" spellCheck={false} value={domain} onChange={(e) => setDomain(e.target.value)} className="font-mono text-xs" />
              <Button type="submit" variant="outline" disabled={!domain.trim()}>
                <ClipboardCopy />
                {t('Copy the command')}
              </Button>
            </form>
          </div>,
          <div key="4" className="flex w-full flex-col gap-2">
            <span>{t('Paste the link the server showed.')}</span>
            <Paste label={t('DNS tunnel link')} placeholder="bridge://dns/…" button={t('Save')} onSave={(text) => save(() => api.setDns(text), t('Saved'))} />
          </div>
        ]}
      </Steps>
      <Alert>
        <TriangleAlert />
        <AlertDescription>{t('Set this up while the internet is open: a server and a domain can hardly be bought during a shutdown.')}</AlertDescription>
      </Alert>
    </>
  )
}

/** What is set up, asked once and after every change. */
export function useOwnWays(): [OwnWaysInfo | undefined, (i: OwnWaysInfo) => void] {
  const [info, setInfo] = useState<OwnWaysInfo>()
  useEffect(() => {
    void api.getOwnWays().then(setInfo, () => undefined)
  }, [])
  return [info, setInfo]
}
