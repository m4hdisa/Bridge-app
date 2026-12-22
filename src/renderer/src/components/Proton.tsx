// Proton VPN with the user's own Proton account (see src/main/proton.ts): its tile on the Free page, with
// the sign-in in its window. The password goes to Proton's sign-in once and is never kept; only the session stays.
// Proton's check that a person is signing in opens in a window of its own (src/main/protoncheck.ts).
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Eye, EyeOff, LoaderCircle, TriangleAlert } from 'lucide-react'
import type { ProtonInfo, ProtonStep, ServerProfile } from '../../../shared/types'
import { WAY_NAMES, type Hop, type WayTry } from '../../../shared/ways'
import { api, type PageProps } from '../App'
import { t } from '@/i18n'
import { countryName } from '@/components/common'
import { COLOR, FREE_TEXT, FreePlaces, relayConfigs, WayAdvanced, WayIcon, WayRow, type OpenWay } from '@/components/Ways'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/misc'

/** Making a free account happens on Proton's site. */
const PROTON_SIGNUP = 'https://account.proton.me/signup?plan=free&product=vpn'

/** What the sign-in goes through, kept for next time. */
const SIGN_IN_VIA = 'bridge.protonSignInVia'

/** Who is signed in to Proton VPN, and where a sign-in stands, kept up to date. */
export function useProtonInfo(): ProtonInfo | undefined {
  const [info, setInfo] = useState<ProtonInfo>()
  useEffect(() => {
    void api.protonInfo().then((i) => setInfo((cur) => cur ?? i), () => undefined)
    return api.onProtonInfo(setInfo)
  }, [])
  return info
}

/** Proton locked the account itself ("unusual activity"): waiting, an appeal or another account helps, not another try. */
function protonLocked(step: Extract<ProtonStep, { state: 'failed' }>): boolean {
  return step.code === 2028 && /unusual activity|limited access/i.test(step.why)
}

/** Why signing in didn't work, in the user's language where Proton gave a known number; else Proton's own words. */
function protonWhy(step: Extract<ProtonStep, { state: 'failed' }>): string {
  switch (step.code) {
    case 8002:
      return t('Wrong e-mail or password.')
    case 2028:
      if (protonLocked(step)) return t('Proton has temporarily locked this account because it saw unusual activity. Wait a day and try again, ask Proton to unlock it, or sign in with a new free account.')
      return t('Too many tries. Wait a while, then try again.')
    case 12087:
      return t("Proton's check didn't pass. Try again.")
    case 5003:
    case 5005:
      return t("Proton didn't accept this app right now. Try again later.")
    case -1:
      return t("None of Bridge's ways reached Proton from this network.")
    case -2:
      return t('Signing in took too long. Try again.')
    default:
      return step.why
  }
}

export function ProtonRow({ server, servers = [], selected, tested, open, run }: { server?: ServerProfile; /** All servers: WARP, Firefox VPN and the user's own configs can be its relay. */ servers?: ServerProfile[]; selected: boolean; tested?: WayTry; open: OpenWay; run: PageProps['run'] }) {
  const info = useProtonInfo()
  const user = info?.user
  const hop: Hop = server?.way?.hops[0] ?? { kind: 'proton' }
  const country = user && hop.location && /^[a-z]{2}$/i.test(hop.location) ? hop.location.toUpperCase() : undefined
  // Signed in just now: Proton VPN is what the user came for, as with Firefox VPN.
  const signingIn = useRef(false)
  useEffect(() => {
    const step = info?.step.state
    if (step && step !== 'idle' && step !== 'failed') signingIn.current = true
    if (signingIn.current && user && step === 'idle') {
      signingIn.current = false
      toast.success(t('Signed in to Proton VPN'))
      void run(() => api.useFreeWay('proton', hop.location))
    }
    if (step === 'failed' || (step === 'idle' && !user)) signingIn.current = false
  }, [info?.step.state, user])
  return (
    <WayRow
      id="proton"
      icon={<WayIcon kind="proton" />}
      color={COLOR.proton}
      title={WAY_NAMES.proton}
      description={t(FREE_TEXT.proton.description)}
      badge={info && !user ? <Badge variant="outline">{t('Needs a Proton account')}</Badge> : undefined}
      place={country ? { code: country, name: countryName(country) } : undefined}
      where={user ? t('Fastest') : undefined}
      tested={user ? tested : undefined}
      selected={selected && !!user}
      // Signed out, its window is where to sign in: the button opens it, and inside the window the form has its own.
      onUse={user ? () => run(() => api.useFreeWay('proton', hop.location)) : open.id !== 'proton' ? () => open.toggle('proton') : undefined}
      useLabel={user ? undefined : t('Sign in')}
      open={open}
    >
      <ProtonAccount info={info} run={run} servers={servers} />
      {/* The countries come with the sign-in; mounted again for another account. */}
      {user && <FreePlaces key={user} hop={hop} selected={selected} run={run} />}
      <p className="text-muted-foreground max-w-[85ch] text-xs leading-relaxed">{t(FREE_TEXT.proton.more)}</p>
      {user && <WayAdvanced kind="proton" hop={hop} relay={server?.way?.relay} servers={servers} leaves={country ? { code: country, name: countryName(country) } : undefined} onRelay={(relay) => run(() => api.useFreeWay('proton', hop.location, relay))} />}
    </WayRow>
  )
}

/** Signing in to Proton VPN with the user's own account, or who is signed in and signing out. */
function ProtonAccount({ info, run, servers }: { info?: ProtonInfo; run: PageProps['run']; servers: ServerProfile[] }) {
  const [email, setEmail] = useState('')
  const own = relayConfigs(servers)
  const [via, setVia] = useState(() => localStorage.getItem(SIGN_IN_VIA) || 'auto')
  // A config picked last time and deleted since: back to Automatic.
  const shownVia = via.startsWith('server:') && !own.some((s) => `server:${s.id}` === via) ? 'auto' : via
  const pickVia = (v: string) => {
    setVia(v)
    localStorage.setItem(SIGN_IN_VIA, v)
  }
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const step = info?.step ?? { state: 'idle' }
  // The password stays in this box only until Proton has it.
  useEffect(() => {
    if (step.state === 'code' || (step.state === 'idle' && info?.user)) setPassword('')
    if (step.state !== 'code') setCode('')
  }, [step.state, info?.user])

  if (info && !info.installed) return <p className="text-warning text-xs">{t('Proton VPN (bridge-proton.exe) is missing; reinstall Bridge')}</p>

  if (info?.user) {
    // The account's name reads left to right inside the sentence in either language.
    const [before, after = ''] = t('Signed in as {user}').split('{user}')
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0 truncate text-sm">
          {before}
          <bdi dir="ltr" className="font-medium">
            {info.user}
          </bdi>
          {after}
        </span>
        <Button size="sm" variant="outline" onClick={() => run(() => api.protonSignOut())}>
          {t('Sign out')}
        </Button>
      </div>
    )
  }

  const working = step.state === 'working' || step.state === 'routing' || step.state === 'check'
  const cancel = (
    <Button type="button" variant="ghost" onClick={() => run(() => api.protonCancel())}>
      {t('Cancel')}
    </Button>
  )

  if (step.state === 'code') {
    // A code from an authenticator app is digits; a recovery code letters and digits. Nothing else is sent.
    const clean = code.replace(/\s/g, '')
    const ok = /^[\x21-\x7e]{6,40}$/.test(clean)
    return (
      <form
        className="flex max-w-md flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) void run(() => api.protonCode(clean))
        }}
      >
        {step.again && <p className="text-warning text-xs">{t("That code didn't work. Try again with a new one.")}</p>}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="proton-code">{t('Code from your authenticator app, or a recovery code')}</Label>
          <Input id="proton-code" dir="ltr" autoFocus autoComplete="one-time-code" spellCheck={false} autoCorrect="off" autoCapitalize="off" maxLength={40} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\x21-\x7e]/g, '').slice(0, 40))} className="h-11 text-center font-mono text-lg tracking-[0.25em]" />
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={!ok}>
            {t('Send the code')}
          </Button>
          {cancel}
        </div>
      </form>
    )
  }

  return (
    <form
      className="bg-muted/15 flex flex-col gap-4 rounded-xl border p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!working && email.trim() && password) void run(() => api.protonSignIn(email.trim(), password, shownVia))
      }}
    >
      <div className="grid gap-3 @min-[34rem]:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="proton-email">{t('E-mail or user name')}</Label>
        <Input id="proton-email" dir="ltr" autoComplete="username" spellCheck={false} disabled={working} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="proton-password">{t('Password')}</Label>
        <div className="relative">
          <Input id="proton-password" dir="ltr" type={showPassword ? 'text' : 'password'} autoComplete="current-password" spellCheck={false} autoCorrect="off" autoCapitalize="off" disabled={working} value={password} onChange={(e) => setPassword(e.target.value)} className="pe-10" />
          <Button type="button" variant="ghost" size="icon-sm" className="absolute end-1 top-1/2 -translate-y-1/2" aria-label={showPassword ? t('Hide password') : t('Show password')} aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
            {showPassword ? <EyeOff /> : <Eye />}
          </Button>
        </div>
      </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="proton-via">{t('Sign in through')}</Label>
        <Select value={shownVia} onValueChange={pickVia} disabled={working}>
          <SelectTrigger id="proton-via" className="@min-[34rem]:w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">{t('Automatic (recommended)')}</SelectItem>
            <SelectItem value="direct">{t('Your own internet')}</SelectItem>
            {(['warp', 'psiphon', 'lantern', 'tor'] as const).map((k) => (
              <SelectItem key={k} value={k}>
                {WAY_NAMES[k]}
              </SelectItem>
            ))}
            {own.map((s) => (
              <SelectItem key={s.id} value={`server:${s.id}`}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs">{t("Only for reaching Proton's site to sign in. Automatic tries the connection in use, then WARP, your configs and the other free ways.")}</p>
      </div>
      {step.state === 'failed' && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>
            {t("Didn't sign in: {why}", { why: protonWhy(step) })}
            {protonLocked(step) && (
              <span className="mt-1 flex flex-wrap gap-3">
                <button type="button" className="font-medium underline" onClick={() => window.open(PROTON_SIGNUP, '_blank')}>
                  {t('Make a new free account')}
                </button>
                <button type="button" className="font-medium underline" onClick={() => window.open('https://proton.me/support/appeal-abuse', '_blank')}>
                  {t('Ask Proton to unlock it')}
                </button>
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}
      {step.state === 'routing' && (
        <div className="text-muted-foreground flex flex-col gap-1 text-xs">
          {step.via && <span>{t('Trying {name}…', { name: step.via })}</span>}
          <span>{t('This can take a few minutes.')}</span>
        </div>
      )}
      {step.state === 'check' && (
        <p className="text-muted-foreground text-xs">
          {t('Proton wants to make sure you are a person. Finish its check in the window that opened.')} {t('If the window stays empty, connect with any way first (Free WARP, for one) and sign in again.')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={working || !email.trim() || !password}>
          {working && <LoaderCircle className="animate-spin" />}
          {step.state === 'routing' ? t("Proton's site is blocked here; reaching it through another way…") : working ? t('Signing in…') : t('Sign in to Proton')}
        </Button>
        {working && cancel}
        <button type="button" title={t('(if Proton’s site doesn’t open, connect with Free WARP first).')} className="text-brand ms-auto text-xs font-medium hover:underline" onClick={() => window.open(PROTON_SIGNUP, '_blank')}>
          {t('No account? Make a free one on proton.me')}
        </button>
      </div>
    </form>
  )
}
